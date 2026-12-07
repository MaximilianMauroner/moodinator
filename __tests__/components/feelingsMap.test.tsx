import React from "react";
import { act, create, type ReactTestRenderer } from "react-test-renderer";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Emotion } from "@db/types";
import { DEFAULT_EMOTIONS } from "../../domain/entrySettings";
import { FeelingsMap } from "@/components/entry/FeelingsMap";

const screen = vi.hoisted(() => ({ readerOn: false }));
type DragEvent = { x: number; y: number };
const drag = vi.hoisted(() => ({
  start: undefined as ((event: DragEvent) => void) | undefined,
  update: undefined as ((event: DragEvent) => void) | undefined,
  finalize: undefined as (() => void) | undefined,
}));

vi.mock("react-native-gesture-handler", () => {
  const pan = {
    runOnJS: () => pan,
    minDistance: () => pan,
    onStart: (handler: typeof drag.start) => ((drag.start = handler), pan),
    onUpdate: (handler: typeof drag.update) => ((drag.update = handler), pan),
    onFinalize: (handler: typeof drag.finalize) => ((drag.finalize = handler), pan),
  };
  return {
    Gesture: { Pan: () => pan },
    GestureDetector: ({ children }: { children: React.ReactNode }) => children,
  };
});

vi.mock("expo-haptics", () => ({
  selectionAsync: vi.fn(async () => {}),
  performAndroidHapticsAsync: vi.fn(async () => {}),
  impactAsync: vi.fn(async () => {}),
  ImpactFeedbackStyle: { Light: "light" },
  AndroidHaptics: { Gesture_End: "gesture-end", Context_Click: "context-click" },
}));
vi.mock("react-native", () => ({
  View: "View",
  Text: "Text",
  Pressable: "Pressable",
  StyleSheet: { create: <T,>(styles: T) => styles, absoluteFill: {} },
  Platform: { OS: "android", Version: 35, select: (v: Record<string, unknown>) => v.android ?? v.default },
  useColorScheme: () => "light",
  AccessibilityInfo: {
    addEventListener: () => ({ remove: () => {} }),
    isScreenReaderEnabled: async () => screen.readerOn,
    isReduceMotionEnabled: async () => false,
  },
}));
vi.mock("react-native-reanimated", () => ({
  default: { View: "AnimatedView" },
  Easing: { bezier: () => (t: number) => t },
  useSharedValue: (value: number) => ({ value }),
  useAnimatedStyle: (style: () => unknown) => style(),
  withTiming: (value: number) => value,
  useReducedMotion: () => false,
}));
vi.mock("react-native-svg", () => ({ default: "Svg", Line: "Line" }));

const SIDE = 360;
let renderer: ReactTestRenderer;

async function render(props: Partial<React.ComponentProps<typeof FeelingsMap>> = {}) {
  const onToggle = vi.fn();
  await act(async () => {
    renderer = create(
      <FeelingsMap
        emotions={DEFAULT_EMOTIONS}
        selected={[]}
        onToggle={onToggle}
        mood={1}
        energy={9}
        {...props}
      />
    );
  });
  const map = renderer.root.findAll((node) => node.props.testID === "feelings-map")[0];
  if (map) {
    await act(async () => {
      map.props.onLayout({ nativeEvent: { layout: { width: SIDE, height: SIDE } } });
    });
  }
  return { onToggle };
}

const byTestId = (id: string) => renderer.root.findAll((node) => node.props.testID === id && typeof node.type === "string");
const has = (id: string) => byTestId(id).length > 0;
const press = async (id: string, event?: unknown) => {
  await act(async () => byTestId(id)[0].props.onPress(event));
};
const labels = () =>
  renderer.root
    .findAll((node) => typeof node.props.testID === "string" && node.props.testID.startsWith("feelings-map-label-") && typeof node.type === "string")
    .map((node) => node.props.testID.replace("feelings-map-label-", ""));

beforeEach(() => {
  screen.readerOn = false;
  Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });
});

afterEach(async () => {
  if (renderer) await act(async () => renderer.unmount());
});

describe("FeelingsMap", () => {
  it("labels the 14 words nearest the user and shows the rest as dots", async () => {
    await render();

    expect(labels()).toHaveLength(14);
    expect(labels()).toEqual(expect.arrayContaining(["Excited", "Energetic", "Inspired"]));
    expect(has("feelings-map-dot-Grieving")).toBe(true);
    expect(has("feelings-map-you")).toBe(true);
  });

  it("toggles a word when its label is tapped", async () => {
    const { onToggle } = await render();

    await press("feelings-map-label-Excited");

    expect(onToggle).toHaveBeenCalledWith({ name: "Excited", category: "positive" });
  });

  it("looks at a dot when tapped, and goes back to the user", async () => {
    await render();

    await press("feelings-map-dot-Grieving");
    expect(labels()).toEqual(expect.arrayContaining(["Grieving", "Hopeless", "Sad"]));
    expect(has("feelings-map-dot-Excited")).toBe(true);

    await press("feelings-map-back-to-me");
    expect(labels()).toContain("Excited");
    expect(has("feelings-map-dot-Grieving")).toBe(true);
  });

  it("looks at a tap on empty space", async () => {
    await render();

    // Bottom-left corner: unpleasant and drained.
    await press("feelings-map", { nativeEvent: { locationX: 20, locationY: SIDE - 20 } });

    expect(labels()).toEqual(expect.arrayContaining(["Grieving", "Hopeless"]));
  });

  it("follows a drag across the map", async () => {
    await render();

    // Start near the user, then drag to the bottom-left corner: unpleasant and drained.
    await act(async () => drag.start!({ x: SIDE - 40, y: 40 }));
    for (let step = 1; step <= 8; step += 1) {
      const x = SIDE - 40 - ((SIDE - 60) * step) / 8;
      const y = 40 + ((SIDE - 60) * step) / 8;
      await act(async () => drag.update!({ x, y }));
    }
    await act(async () => drag.finalize!());

    expect(labels()).toEqual(expect.arrayContaining(["Grieving", "Hopeless"]));
  });

  it("keeps a selected word labelled wherever the map looks", async () => {
    await render({ selected: [{ name: "Hopeless", category: "negative" }] });

    expect(labels()).toContain("Hopeless");
    expect(labels()).toHaveLength(15);
  });

  it("places custom emotions and selections no longer in settings", async () => {
    const wistful: Emotion = { name: "Wistful", category: "negative", energy: "low" };
    const retired: Emotion = { name: "Retired word", category: "neutral" };
    await render({ emotions: [...DEFAULT_EMOTIONS, wistful], selected: [retired], mood: 8, energy: 2 });

    expect(labels()).toEqual(expect.arrayContaining(["Wistful", "Retired word"]));
  });

  it("gives a screen reader a list, nearest first, that can show more", async () => {
    screen.readerOn = true;
    await render({ selected: [{ name: "Hopeless", category: "negative" }] });

    const listed = () =>
      renderer.root
        .findAll((node) => typeof node.props.testID === "string" && node.props.testID.startsWith("feelings-list-") && node.props.accessibilityRole === "button" && node.props.testID !== "feelings-list-more" && typeof node.type === "string")
        .map((node) => node.props.accessibilityLabel);

    expect(has("feelings-map")).toBe(false);
    // Mood 1, energy 9 sits at (0.8, 0.8): Excited 0.11 away, Inspired 0.20, Energetic 0.29.
    expect(listed().slice(0, 3)).toEqual(["Excited", "Inspired", "Energetic"]);
    expect(listed()).toHaveLength(15);
    expect(listed()).toContain("Hopeless");

    // The 28 nearest, plus Hopeless, which is far away but selected.
    await press("feelings-list-more");
    expect(listed()).toHaveLength(29);
  });
});
