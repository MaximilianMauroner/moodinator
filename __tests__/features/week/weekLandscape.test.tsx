import React from "react";
import { act, create, type ReactTestRenderer } from "react-test-renderer";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import type { MoodEntry } from "@db/types";

const mocks = vi.hoisted(() => ({
  entries: [] as MoodEntry[],
  days: [] as { timestamp: number; utcOffsetMinutes: number | null }[] | undefined,
  requested: [] as number[],
  loaded: true, screenReader: false,
  scrollTo: vi.fn(),
}));
const TODAY = new Date(2026, 11, 17, 18);

vi.mock("react-native", () => ({
  View: "View", Text: "Text", Pressable: "Pressable", Modal: "Modal",
  AppState: { currentState: "active", addEventListener: () => ({ remove: () => undefined }) },
  StyleSheet: { create: (styles: unknown) => styles, absoluteFill: {} },
  Platform: { OS: "android", select: (values: Record<string, unknown>) => values.android ?? values.default },
}));
vi.mock("react-native-svg", () => ({ default: "Svg", Path: "Path" }));
vi.mock("react-native-reanimated", async () => {
  const ReactModule = await import("react");
  const ScrollView = ReactModule.forwardRef((props: object, ref) => {
    ReactModule.useImperativeHandle(ref, () => ({ scrollTo: mocks.scrollTo }));
    return ReactModule.createElement("ScrollView", props);
  });
  ScrollView.displayName = "ScrollView";
  return {
    default: { View: "View", Text: "Text", ScrollView, createAnimatedComponent: (component: unknown) => component },
    Easing: { in: () => undefined, inOut: () => undefined, out: () => undefined, quad: undefined, cubic: undefined, sin: undefined, linear: undefined },
    FadeIn: { duration: () => undefined }, FadeInDown: { duration: () => undefined }, FadeOut: { duration: () => undefined },
    cancelAnimation: vi.fn(), runOnJS: (fn: unknown) => fn, interpolateColor: () => "#000",
    useAnimatedProps: (props: () => unknown) => props(), useAnimatedStyle: (style: () => unknown) => style(),
    useAnimatedScrollHandler: (handler: unknown) => handler,
    useSharedValue: (value: unknown) => ReactModule.useRef({ value }).current,
    withDelay: (_: number, value: unknown) => value, withRepeat: (value: unknown) => value,
    withSequence: (...values: unknown[]) => values.at(-1), withSpring: (value: unknown) => value, withTiming: (value: unknown) => value,
  };
});
vi.mock("expo-router", () => ({ useFocusEffect: React.useEffect }));
vi.mock("@expo/vector-icons/Ionicons", () => ({ default: "Ionicons" }));
vi.mock("@/hooks/useColorScheme", () => ({ useColorScheme: () => "light" }));
vi.mock("@/hooks/useReducedMotion", () => ({ useReducedMotion: () => true }));
vi.mock("@/hooks/useScreenReaderEnabled", () => ({ useScreenReaderEnabled: () => mocks.screenReader }));
vi.mock("@/lib/haptics", () => ({ haptics: { tick: vi.fn() } }));
vi.mock("@/services/moodQueries", () => ({ moodQueries: { summary: () => ({}) } }));
vi.mock("@/hooks/useMoodQuery", () => ({
  useMoodQuery: () => ({ data: mocks.days && { days: mocks.days }, error: null }),
}));
vi.mock("@/features/history/useRecentMoodEntries", () => ({
  useRecentMoodEntries: (days: number) => {
    mocks.requested.push(days);
    return { entries: mocks.entries, asOf: TODAY, loaded: mocks.loaded, error: null, reload: vi.fn() };
  },
}));

import { DayEntries } from "@/features/week/DayEntries";
import { useWeekLandscape } from "@/features/week/useWeekLandscape";
import { WeekLandscape } from "@/features/week/WeekLandscape";

const WIDTH = 350;
let id = 0;
function entry(daysAgo: number, mood: number): MoodEntry {
  return {
    id: ++id, mood, timestamp: new Date(2026, 11, 17 - daysAgo, 12, id % 60).getTime(), utcOffsetMinutes: null,
    emotions: [], contextTags: [], energy: null, note: null, basedOnEntryId: null,
    moodScale: { version: 1, min: 0, max: 10, lowerIsBetter: true },
  };
}

function Today({ mood = null }: { mood?: number | null }) {
  const state = useWeekLandscape();
  return (
    <>
      <WeekLandscape state={state} draftMood={mood} />
      <DayEntries day={state.selected} isToday={state.selected === state.today}
        status={state.weekStatus} onRetry={state.reload} onOpen={vi.fn()} onShowAll={vi.fn()} onShowToday={state.showToday} />
    </>
  );
}

let renderer: ReactTestRenderer;
const byLabel = (label: string) => renderer.root.findAll((node) =>
  node.type === "Pressable" && node.props.accessibilityLabel === label)[0]!;
const flatten = (node: unknown): string => typeof node === "string" ? node : Array.isArray(node) ? node.map(flatten).join("")
  : node && typeof node === "object" && "children" in node ? flatten((node as { children: unknown }).children ?? "") : "";
const text = () => flatten(renderer.toJSON());
const heading = () => renderer.root.findAll((node) => node.type === "Text" && node.props.maxFontSizeMultiplier === 1.3)[0]!.props.children;
const day = (key: string) => renderer.root.findAll((node) => node.props.testID === `week-day-${key}`)[0]!;
const selectedDay = () => renderer.root.findAll((node) =>
  node.type === "Pressable" && node.props.accessibilityState?.selected)[0]?.props.testID;
const pager = () => renderer.root.findAll((node) => (node.type as unknown) === "ScrollView")[0]!;
const swipeTo = async (page: number) => {
  await act(async () => pager().props.onMomentumScrollEnd({ nativeEvent: { contentOffset: { x: page * WIDTH } } }));
};
async function render(mood?: number | null) {
  await act(async () => { renderer = create(<Today mood={mood} />); });
  await act(async () => renderer.root.findAll((node) => node.type === "View" && node.props.onLayout)[0]!
    .props.onLayout({ nativeEvent: { layout: { width: WIDTH } } }));
}

beforeEach(() => {
  Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });
  mocks.entries = [entry(0, 2), entry(2, 6), entry(9, 8), entry(16, 1)];
  mocks.days = mocks.entries;
  mocks.requested = [];
  mocks.loaded = true;
  mocks.screenReader = false;
});
afterEach(async () => { await act(async () => renderer.unmount()); });

it("opens on today and shows the weather and check-ins of a tapped day", async () => {
  await render();
  expect(selectedDay()).toBe("week-day-2026-12-17");
  expect(heading()).toBe("Partly\nsunny");
  expect(text()).toContain("This week");
  await act(async () => day("2026-12-15").props.onPress());
  expect(heading()).toBe("Steady\nrain");
  expect(text()).toContain("Low 6");
  await act(async () => day("2026-12-14").props.onPress());
  expect(heading()).toBe("No\ncheck-ins");
  expect(text()).toContain("No check-ins on this day.");
});

it("asks the question while today is empty", async () => {
  mocks.entries = mocks.days = [entry(3, 4)];
  await render();
  expect(heading()).toBe("How are you\nfeeling?");
});

it("moves by swipe and by arrow, stops at both ends, and returns to today", async () => {
  await render();
  expect(byLabel("Later week").props.disabled).toBe(true);
  // Three weeks of history: page 2 is this week.
  await swipeTo(1);
  expect(text()).toContain("Last week");
  expect(selectedDay()).toBe("week-day-2026-12-08");
  expect(heading()).toBe("Stormy\nskies");
  await act(async () => byLabel("Earlier week").props.onPress());
  expect(text()).toContain("2 weeks ago");
  expect(mocks.scrollTo).toHaveBeenLastCalledWith({ x: 0, animated: false });
  expect(byLabel("Earlier week").props.disabled).toBe(true);
  const back = renderer.root.findAll((node) => node.type === "Text" && node.props.children === "Back to today")[0]!.parent!;
  await act(async () => back.props.onPress());
  expect(selectedDay()).toBe("week-day-2026-12-17");
  expect(mocks.scrollTo).toHaveBeenLastCalledWith({ x: 2 * WIDTH, animated: false });
});

it("draws two weeks on each side, so quick taps pass no empty page", async () => {
  mocks.days = [entry(0, 2), entry(60, 4)];
  await render();
  for (let taps = 0; taps < 2; taps++) await act(async () => byLabel("Earlier week").props.onPress());
  for (const key of ["2026-12-17", "2026-12-10", "2026-12-03", "2026-11-26", "2026-11-19"]) expect(day(key)).toBeDefined();
});

it("ignores a drag that is still between two weeks", async () => {
  await render();
  await act(async () => pager().props.onScrollEndDrag({ nativeEvent: { contentOffset: { x: 1.4 * WIDTH } } }));
  expect(text()).toContain("This week");
});

it("loads older weeks before they are reached and keeps the current ones on screen meanwhile", async () => {
  mocks.days = [entry(0, 2), entry(300, 4)];
  await render();
  expect(new Set(mocks.requested)).toEqual(new Set([28]));
  await act(async () => byLabel("Earlier week").props.onPress());
  expect(Math.max(...mocks.requested)).toBe(28);
  mocks.loaded = false;
  const held = mocks.entries;
  mocks.entries = [];
  await act(async () => byLabel("Earlier week").props.onPress());
  expect(Math.max(...mocks.requested)).toBeGreaterThan(5 * 7);
  expect(selectedDay()).toBe("week-day-2026-12-01");
  expect(heading()).toBe("Sunny\nskies");
  mocks.entries = held;
});

it("stays on this week when a check-in starts while a swipe is still gliding", async () => {
  await render();
  await act(async () => renderer.update(<Today mood={4} />));
  await swipeTo(1);
  mocks.scrollTo.mockClear();
  await act(async () => renderer.update(<Today />));
  expect(text()).toContain("This week");
  expect(selectedDay()).toBe("week-day-2026-12-17");
  expect(mocks.scrollTo).toHaveBeenLastCalledWith({ x: 2 * WIDTH, animated: false });
});

it("leaves paging to the arrows while a screen reader is on", async () => {
  mocks.screenReader = true;
  await render();
  expect(pager().props.scrollEnabled).toBe(false);
  await act(async () => byLabel("Earlier week").props.onPress());
  expect(text()).toContain("Last week");
});

it("shows the mood being filled in and takes the week out of reach", async () => {
  await render(8);
  expect(heading()).toBe("Stormy\nskies");
  expect(pager().props).toMatchObject({ scrollEnabled: false, importantForAccessibility: "no-hide-descendants" });
  expect(byLabel("Earlier week")).toBeUndefined();
});
