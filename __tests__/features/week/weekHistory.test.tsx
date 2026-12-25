import React from "react";
import { act, create, type ReactTestRenderer } from "react-test-renderer";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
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

function Week() {
  state = useWeekLandscape();
  return <WeekLandscape state={state} draftMood={null} />;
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
  expect(byLabel("Try loading older weeks again")).toBeDefined();

  let answer!: () => void;
  mocks.getHistorySummary.mockReturnValueOnce(new Promise((resolve) => { answer = () => resolve({ days: entries }); }));
  await settle(() => byLabel("Try loading older weeks again")!.props.onPress());
  // This week stays on screen while the retry runs.
  expect(state.ready).toBe(true);
  await settle(answer);
  expect(byLabel("Try loading older weeks again")).toBeUndefined();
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
  expect(byLabel("Try loading older weeks again")).toBeUndefined();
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
