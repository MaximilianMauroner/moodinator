import React from "react";
import { act, create, type ReactTestRenderer } from "react-test-renderer";
import { afterEach, expect, test, vi } from "vitest";
import { DisplayMoodItem } from "@/components/DisplayMoodItem";
import type { MoodEntry } from "@db/types";

const gestures = vi.hoisted(() => ({
  end: undefined as undefined | ((event: { translationX: number }) => void),
  cardStyle: "minimal" as "minimal" | "compact",
}));
vi.mock("react-native", () => ({
  View: "View", Text: "Text", Pressable: "Pressable",
  StyleSheet: { create: (value: unknown) => value },
  useWindowDimensions: () => ({ width: 360 }),
}));
vi.mock("react-native-gesture-handler", () => ({
  GestureDetector: ({ children }: { children: React.ReactNode }) => children,
  Gesture: { Pan: () => {
    const gesture = {
      activeOffsetX: () => gesture, failOffsetY: () => gesture, runOnJS: () => gesture,
      onUpdate: () => gesture, onFinalize: () => gesture,
      onEnd: (end: typeof gestures.end) => { gestures.end = end; return gesture; },
    };
    return gesture;
  } },
}));
vi.mock("react-native-reanimated", async () => {
  const ReactModule = await import("react");
  return {
    default: { View: "AnimatedView" },
    Easing: { in: (value: unknown) => value, cubic: "cubic" },
    runOnJS: (callback: unknown) => callback,
    useAnimatedStyle: (get: () => unknown) => get(),
    useSharedValue: <T,>(initial: T) => {
      const ref = ReactModule.useRef({ value: initial, set(value: T) { this.value = value; } });
      return ref.current;
    },
    withSpring: (value: unknown) => value,
    withTiming: (value: unknown) => value,
  };
});
vi.mock("@expo/vector-icons/Ionicons", () => ({ default: "Ionicons" }));
vi.mock("expo-constants", () => ({ default: { expoConfig: {} } }));
vi.mock("@/constants/colors", () => ({
  colors: { background: { dark: "black" }, sand: { text: "gray" }, swipeEdit: { bg: { dark: "green" }, text: { dark: "white" } }, swipeDelete: { bg: { dark: "red" }, text: { dark: "white" } } },
  useThemeColors: () => ({ isDark: true, get: () => "black", getCategoryColors: () => ({ bg: "black", text: "white" }) }),
}));
vi.mock("@/constants/moodScaleInterpretation", () => ({
  getMoodRatingDisplay: (value: number, _isDark: boolean, scale?: { lowerIsBetter?: boolean }) => {
    const normalized = scale?.lowerIsBetter === false ? 10 - value : value;
    return {
      value: normalized,
      label: normalized <= 1 ? "Great" : normalized >= 10 ? "Overwhelmed" : "Good",
      colorHex: "green",
      backgroundHex: "black",
      borderColor: "gray",
    };
  },
}));
vi.mock("@/shared/state/settingsStore", () => ({
  useSettingsStore: (select: (state: { historyCardStyle: string }) => unknown) => select({ historyCardStyle: gestures.cardStyle }),
}));
vi.mock("@/components/ui/AppAlert", () => ({ Alert: { alert: vi.fn() } }));
vi.mock("@/lib/haptics", () => ({ haptics: { tap: vi.fn() } }));

let renderer: ReactTestRenderer;
afterEach(async () => { if (renderer) await act(async () => renderer.unmount()); });

test.each(["compact", "minimal"] as const)("%s cards keep actions separate and hide swipe hints", async (style) => {
  gestures.cardStyle = style;
  Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });
  const entry: MoodEntry = { id: 1, mood: 2, timestamp: 1000, note: null, emotions: [], contextTags: [], energy: null,
    moodScale: { version: 1, min: 0, max: 10, lowerIsBetter: true }, basedOnEntryId: null };
  await act(async () => { renderer = create(<DisplayMoodItem mood={entry} onSwipeableWillOpen={vi.fn()} swipeThreshold={100} />); });
  const card = renderer.root.findByProps({ testID: "mood-entry-1000" });
  const actions = renderer.root.findByProps({ testID: "mood-entry-actions-1000" });
  const header = card.find((node) => typeof node.props.onLayout === "function");
  await act(async () => header.props.onLayout({ nativeEvent: { layout: { height: 80 } } }));
  expect(actions.props.style.top).toBe(style === "compact" ? 26 : 28);
  expect.soft(card.findAll((node) => node === actions)).toHaveLength(0);
  for (const label of ["Edit", "Delete"]) {
    const hint = renderer.root.findByProps({ children: label });
    expect(hint.parent?.parent?.props).toMatchObject({
      accessibilityElementsHidden: true, importantForAccessibility: "no-hide-descendants",
    });
  }
});

test("a restored entry cannot inherit a recycled row's collapsed delete animation", async () => {
  Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });
  const entry: MoodEntry = { id: 1, mood: 2, timestamp: 1000, note: null, emotions: [], contextTags: [], energy: null,
    moodScale: { version: 1, min: 0, max: 10, lowerIsBetter: true }, basedOnEntryId: null };
  const render = (mood: MoodEntry) => <DisplayMoodItem mood={mood} onSwipeableWillOpen={() => {}} swipeThreshold={100} />;
  await act(async () => { renderer = create(render(entry)); });
  await act(async () => { gestures.end?.({ translationX: -100 }); renderer.update(render(entry)); });
  const frame = () => renderer.root.findByProps({ testID: "mood-entry-stable-1000" });
  expect(frame().props.style[1].height).toBe(0);
  expect(frame().props.style[1].opacity).toBe(0);
  await act(async () => renderer.update(render({ ...entry, id: 2 })));
  expect(frame().props.style[1].height).toBeUndefined();
  expect(frame().props.style[1].opacity).toBe(1);
  // A second recycled entry can still be deleted; its pending-action ref is new.
  await act(async () => { gestures.end?.({ translationX: -100 }); renderer.update(render({ ...entry, id: 2 })); });
  expect(frame().props.style[1].opacity).toBe(0);
});

test("a history card shows with whom and doing what next to where", async () => {
  Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });
  gestures.cardStyle = "minimal";
  const entry: MoodEntry = { id: 1, mood: 2, timestamp: 1000, note: null, emotions: [], energy: null,
    contextTags: ["Home"], contextWith: ["Partner"], contextDoing: ["Chores"],
    moodScale: { version: 1, min: 0, max: 10, lowerIsBetter: true }, basedOnEntryId: null };
  await act(async () => { renderer = create(<DisplayMoodItem mood={entry} onSwipeableWillOpen={() => {}} swipeThreshold={100} />); });
  const texts = renderer.root.findAll((node) => String(node.type) === "Text").map((node) => node.props.children);
  expect(texts).toEqual(expect.arrayContaining(["#Home", "#Partner", "#Chores"]));
});

test.each(["minimal", "compact"] as const)(
  "shows the normalized mood number and accessibility label for legacy v2 higher-is-better entries (%s)",
  async (style) => {
    Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });
    gestures.cardStyle = style;
    const entry: MoodEntry = {
      id: 42,
      mood: 9,
      timestamp: Date.UTC(2026, 5, 10, 12),
      note: null,
      emotions: [],
      contextTags: [],
      energy: null,
      moodScale: { version: 2, min: 0, max: 10, lowerIsBetter: false },
      basedOnEntryId: null,
    };
    await act(async () => {
      renderer = create(<DisplayMoodItem mood={entry} onSwipeableWillOpen={() => {}} swipeThreshold={100} />);
    });
    const ratingNode = renderer.root.findByProps({ testID: `mood-entry-rating-${entry.timestamp}` });
    expect(ratingNode.props.children).toBe(1);
    const cardButton = renderer.root.findAllByProps({ accessibilityRole: "button" }).find((node) =>
      typeof node.props.accessibilityLabel === "string" &&
      node.props.accessibilityLabel.startsWith("Mood entry:")
    );
    expect(cardButton?.props.accessibilityLabel).toContain("Mood entry: Great (1)");
  }
);
