import React from "react";
import { act, create, type ReactTestRenderer } from "react-test-renderer";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { MoodEntry } from "@db/types";

const mocks = vi.hoisted(() => ({ getInRange: vi.fn(), getHistorySummary: vi.fn() }));

vi.mock("react-native", () => ({
  View: "View", Text: "Text", Pressable: "Pressable",
  AppState: { currentState: "active", addEventListener: () => ({ remove: () => undefined }) },
  StyleSheet: { create: (styles: unknown) => styles, absoluteFill: {} },
  Platform: { OS: "android", select: (values: Record<string, unknown>) => values.android ?? values.default },
}));
vi.mock("react-native-svg", () => ({ default: "Svg", Path: "Path" }));
vi.mock("react-native-reanimated", async () => {
  const ReactModule = await import("react");
  const ScrollView = ReactModule.forwardRef((props: object, ref) => {
    ReactModule.useImperativeHandle(ref, () => ({ scrollTo: () => undefined }));
    return ReactModule.createElement("ScrollView", props);
  });
  ScrollView.displayName = "ScrollView";
  return {
    default: { View: "View", Text: "Text", ScrollView, createAnimatedComponent: (component: unknown) => component },
    Easing: { inOut: () => undefined, out: () => undefined },
    FadeInDown: { duration: () => undefined },
    interpolateColor: () => "#000", useAnimatedProps: (props: () => unknown) => props(), useAnimatedStyle: (style: () => unknown) => style(),
    useAnimatedScrollHandler: (handler: unknown) => handler,
    useSharedValue: (value: unknown) => ReactModule.useRef({ value }).current,
    withDelay: (_: number, value: unknown) => value, withSpring: (value: unknown) => value, withTiming: (value: unknown) => value,
  };
});
vi.mock("expo-router", () => ({
  // As in the real hook, a new callback runs again and the same one does not.
  useFocusEffect: (effect: () => void) => React.useEffect(effect, [effect]),
}));
vi.mock("@expo/vector-icons", () => ({ Ionicons: "Ionicons" }));
vi.mock("@expo/vector-icons/Ionicons", () => ({ default: "Ionicons" }));
vi.mock("@/hooks/useColorScheme", () => ({ useColorScheme: () => "light" }));
vi.mock("@/hooks/useReducedMotion", () => ({ useReducedMotion: () => true }));
vi.mock("@/hooks/useScreenReaderEnabled", () => ({ useScreenReaderEnabled: () => false }));
vi.mock("@/lib/haptics", () => ({ haptics: { tick: vi.fn() } }));
vi.mock("@/features/week/LandscapeSky", () => ({ LandscapeSky: "LandscapeSky" }));
vi.mock("@/services/moodService", () => ({ moodService: mocks }));

import { EntryRow } from "@/components/home/TodayOverview";
import { DayEntries } from "@/features/week/DayEntries";
import { useWeekLandscape } from "@/features/week/useWeekLandscape";
import { WeekLandscape } from "@/features/week/WeekLandscape";
import { invalidateMoodQueries } from "@/services/moodQueryCache";

const DAY = 24 * 60 * 60 * 1000;
const NOW = new Date(2026, 11, 17, 18);
let id = 0;
const entry = (daysAgo: number): MoodEntry => ({
  id: ++id, mood: 4, timestamp: NOW.getTime() - daysAgo * DAY, utcOffsetMinutes: null,
  emotions: [], contextTags: [], energy: null, note: null, basedOnEntryId: null,
  moodScale: { version: 1, min: 0, max: 10, lowerIsBetter: true },
});
let entries: MoodEntry[];
let state: ReturnType<typeof useWeekLandscape>;
let renderer: ReactTestRenderer;
const showAll = vi.fn();

function Week() {
  state = useWeekLandscape();
  return (
    <>
      <WeekLandscape state={state} draftMood={null} />
      <DayEntries day={state.selected} isToday={state.selected === state.today} status={state.weekStatus}
        onRetry={state.reload} onOpen={() => undefined} onShowAll={showAll} onShowToday={state.showToday} />
    </>
  );
}
const settle = (action?: () => void) => act(async () => {
  action?.();
  await vi.advanceTimersByTimeAsync(0);
});
const byLabel = (label: string) => renderer.root.findAll((node) =>
  (node.type as unknown) === "Pressable" && node.props.accessibilityLabel === label)[0];
/** Days covered by the latest read of entries. */
const lastSpan = () => {
  const { startDate, endDate } = mocks.getInRange.mock.lastCall![0] as { startDate: number; endDate: number };
  return (endDate - startDate) / DAY;
};
async function render() {
  await settle(() => { renderer = create(<Week />); });
  await settle(() => renderer.root.findAll((node) => (node.type as unknown) === "View" && node.props.onLayout)[0]!
    .props.onLayout({ nativeEvent: { layout: { width: 350 } } }));
}

beforeEach(() => {
  Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });
  vi.useFakeTimers();
  vi.setSystemTime(NOW);
  entries = [entry(0), entry(60)];
  mocks.getInRange.mockImplementation(async ({ startDate, endDate }: { startDate: number; endDate: number }) =>
    entries.filter(({ timestamp }) => timestamp >= startDate && timestamp <= endDate));
  mocks.getHistorySummary.mockImplementation(async () => ({ days: entries }));
});
afterEach(async () => {
  await act(async () => renderer.unmount());
  vi.useRealTimers();
});

it("says that older weeks could not load, and brings them back on retry", async () => {
  mocks.getHistorySummary.mockRejectedValueOnce(new Error("database busy"));
  await render();
  expect(state.weekCount).toBe(1);
  expect(byLabel("Earlier week")!.props.disabled).toBe(true);
  expect(byLabel("Older weeks could not load. Try again")).toBeDefined();

  let answer!: () => void;
  mocks.getHistorySummary.mockReturnValueOnce(new Promise((resolve) => { answer = () => resolve({ days: entries }); }));
  await settle(() => byLabel("Older weeks could not load. Try again")!.props.onPress());
  // This week stays on screen while the retry runs.
  expect(state.ready).toBe(true);
  await settle(answer);
  expect(byLabel("Older weeks could not load. Try again")).toBeUndefined();
  expect(state.weekCount).toBe(9);
  expect(byLabel("Earlier week")!.props.disabled).toBe(false);
});

it("also retries the older weeks on pull to refresh", async () => {
  mocks.getHistorySummary.mockRejectedValueOnce(new Error("database busy"));
  await render();
  await settle(() => state.reload());
  expect(state.weekCount).toBe(9);
});

it("shows no warning while the history is known", async () => {
  await render();
  mocks.getHistorySummary.mockRejectedValueOnce(new Error("database busy"));
  await settle(invalidateMoodQueries);
  expect(state.weekCount).toBe(9);
  expect(byLabel("Older weeks could not load. Try again")).toBeUndefined();
});

it.each([
  ["Back to today", () => state.showToday()],
  ["the arrows", () => { state.showWeek(0); }],
])("reads only recent weeks again after returning by %s", async (_name, goBack) => {
  entries = [entry(0), entry(3 * 365)];
  await render();
  const first = lastSpan();
  await settle(() => state.showWeek(150));
  expect(lastSpan()).toBeGreaterThan(3 * 365);
  await settle(goBack);
  await settle(invalidateMoodQueries); // As every save does.
  expect(lastSpan()).toBe(first);
  expect(state.today.entries).toHaveLength(1);
});

const flatten = (node: unknown): string => typeof node === "string" ? node : Array.isArray(node) ? node.map(flatten).join(" ")
  : node && typeof node === "object" && "children" in node ? flatten((node as { children: unknown }).children ?? "") : "";
const text = () => flatten(renderer.toJSON());
/** The signs of the days in the week on screen. Neighbouring weeks are hidden from screen readers. */
const daySigns = () => renderer.root.findAll((node) => typeof node.type === "string"
  && String(node.props.testID).startsWith("week-day-")
  && !hiddenAbove(node));
function hiddenAbove(node: ReturnType<typeof byLabel>): boolean {
  for (let up = node?.parent; up; up = up.parent) if (up.props.accessibilityElementsHidden) return true;
  return false;
}
const saysEmpty = () => /no check-ins/i.test(text().replace(/\s+/g, " "))
  || daySigns().some((node) => String(node.props.accessibilityLabel).includes("no entries"));

const rows = () => renderer.root.findAllByType(EntryRow);

/** Holds the next read of entries until it is answered or fails. */
function holdNextRead() {
  let finish!: (works: boolean) => void;
  const answered = new Promise<boolean>((resolve) => { finish = resolve; });
  const read = mocks.getInRange.getMockImplementation()!;
  mocks.getInRange.mockImplementationOnce(async (range: unknown) => {
    if (!(await answered)) throw new Error("database busy");
    return read(range);
  });
  return (works: boolean) => settle(() => finish(works));
}

describe("a week that is not read yet", () => {
  beforeEach(() => { entries = Array.from({ length: 200 }, (_, day) => entry(day)); });
  const returnAndPageBack = async () => {
    await settle(() => state.showWeek(10));
    await settle(() => state.showToday());
    const answer = holdNextRead();
    for (let week = 1; week <= 4; week++) await settle(() => byLabel("Earlier week")!.props.onPress());
    return answer;
  };

  it.each([
    ["after returning to today", returnAndPageBack],
    ["on the first trip back", async () => {
      const answer = holdNextRead();
      await settle(() => state.showWeek(20));
      return answer;
    }],
  ])("is shown as loading and not as empty %s", async (_name, go) => {
    await render();
    const answer = await go();
    expect(saysEmpty()).toBe(false);
    expect(state.weekStatus).toBe("loading");
    expect(text()).toContain("Loading");
    // The shorter read already brings in the newest day of week 4.
    expect(rows()).toHaveLength(0);
    await answer(true);
    expect(rows()).toHaveLength(1);
    expect(state.weekStatus).toBe("loaded");
    expect(text()).not.toContain("Loading");
    expect(state.selected.entries).toHaveLength(1);
    expect(daySigns()).toHaveLength(7);
    expect(saysEmpty()).toBe(false);
  });

  it("offers a retry when the read fails, and shows the days after it", async () => {
    await render();
    const answer = await returnAndPageBack();
    await answer(false);
    expect(saysEmpty()).toBe(false);
    expect(state.weekStatus).toBe("failed");
    expect(rows()).toHaveLength(0);
    await settle(() => byLabel("These check-ins could not load. Try again")!.props.onPress());
    expect(state.weekStatus).toBe("loaded");
    expect(state.selected.entries).toHaveLength(1);
  });

  it("keeps today's question while the first read runs and when it fails", async () => {
    const answer = holdNextRead();
    await render();
    for (const status of ["loading", "failed"]) {
      expect(state.weekStatus).toBe(status);
      expect(text()).toContain("How are you\nfeeling?");
      expect(text()).not.toMatch(/Loading|Could not/);
      if (status === "loading") await answer(false);
    }
  });

  it("does not touch the weeks that are already read, while more load or fail", async () => {
    await render();
    const answer = holdNextRead();
    const seen: number[] = [];
    for (const week of [1, 2, 3]) {
      await settle(() => state.showWeek(week));
      seen.push(state.selected.entries.length, daySigns().length);
      expect(state.weekStatus).toBe("loaded");
    }
    await answer(false);
    expect([state.weekStatus, state.selected.entries.length, daySigns().length]).toEqual(["loaded", 1, 7]);
    expect(seen).toEqual([1, 7, 1, 7, 1, 7]);
    await settle(() => state.showToday());
    expect(state.today.entries).toHaveLength(1);
  });

  it("still says so when a week that was read has no check-ins", async () => {
    entries = [entry(0), entry(60)];
    await render();
    await settle(() => state.showWeek(5));
    expect(state.weekStatus).toBe("loaded");
    expect(saysEmpty()).toBe(true);
  });
});

describe("a very long day", () => {
  const more = () => renderer.root.findAll((node) => (node.type as unknown) === "Pressable"
    && String(node.props.accessibilityLabel).includes("more on this day"));

  it.each([["today", 0, 0], ["an older day", 9, 1]])("shows its newest 20 entries and links to the rest: %s", async (_name, daysAgo, week) => {
    entries = Array.from({ length: 1000 }, (_, index) => ({ ...entry(daysAgo), timestamp: NOW.getTime() - daysAgo * DAY - index * 1000 }));
    if (daysAgo) entries.push(entry(0));
    await render();
    await settle(() => state.showWeek(week));
    await settle(() => state.selectDay(state.days[daysAgo]!));
    expect(rows().map((row) => row.props.entry.id)).toEqual(entries.slice(0, 20).map(({ id }) => id));
    expect(rows().at(-1)!.props.last).toBe(false);
    expect(more().map((link) => link.props.accessibilityLabel)).toEqual(["980 more on this day. Opens History"]);
    await settle(() => more()[0]!.props.onPress());
    expect(showAll).toHaveBeenCalledExactlyOnceWith(state.days[daysAgo]);
    showAll.mockClear();
  });

  it("matches History's descending ID order when 21 entries share a timestamp", async () => {
    entries = Array.from({ length: 21 }, () => entry(0)).reverse();
    await render();
    expect(rows().map((row) => row.props.entry.id)).toEqual(entries.slice(0, 20).map(({ id }) => id));
  });

  it("leaves a day of 20 entries as it was", async () => {
    entries = Array.from({ length: 20 }, () => entry(0));
    await render();
    expect(rows()).toHaveLength(20);
    expect(rows().at(-1)!.props.last).toBe(true);
    expect(more()).toHaveLength(0);
  });
});
