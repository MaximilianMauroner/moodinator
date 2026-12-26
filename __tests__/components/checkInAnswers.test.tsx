import React from "react";
import { act, create, type ReactTestRenderer } from "react-test-renderer";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { MoodEntryFormValues } from "@/components/entry/moodEntryDraft";
import { CalmCheckIn } from "@/components/entry/CalmCheckIn";

type Pan = {
  update: (event: { x: number }) => void;
  end: (event: { x: number }, finished: boolean) => void;
  finalize: () => void;
};

vi.mock("react-native", () => ({
  KeyboardAvoidingView: "KeyboardAvoidingView", View: "View", Text: "Text", Pressable: "Pressable",
  TextInput: "TextInput", ScrollView: "ScrollView", Keyboard: { dismiss: vi.fn() },
  StyleSheet: { create: (styles: unknown) => styles, absoluteFill: {} },
  BackHandler: { addEventListener: () => ({ remove: vi.fn() }) },
  Platform: { select: (values: Record<string, unknown>) => values.default },
}));
vi.mock("react-native-gesture-handler", () => ({
  GestureDetector: "GestureDetector",
  Gesture: {
    Pan: () => ({
      runOnJS() { return this; },
      activeOffsetX() { return this; },
      failOffsetY() { return this; },
      onUpdate(update: unknown) { return Object.assign(this, { update }); },
      onEnd(end: unknown) { return Object.assign(this, { end }); },
      onFinalize(finalize: unknown) { return Object.assign(this, { finalize }); },
    }),
  },
}));
vi.mock("react-native-reanimated", () => ({
  default: { View: "View", Text: "Text" },
  useAnimatedStyle: (style: () => unknown) => style(),
  useSharedValue: (value: number) => ({ value }),
  withTiming: (value: number) => value, withSpring: (value: number) => value,
  FadeIn: { duration: () => undefined }, FadeInDown: { duration: () => undefined }, FadeOut: { duration: () => undefined },
}));
vi.mock("expo-router", () => ({ useFocusEffect: React.useEffect }));
vi.mock("@expo/vector-icons", () => ({ Ionicons: "Ionicons" }));
vi.mock("@expo/vector-icons/Ionicons", () => ({ default: "Ionicons" }));
vi.mock("@/lib/haptics", () => ({ haptics: { tick: vi.fn() } }));
vi.mock("@/hooks/useReducedMotion", () => ({ useReducedMotion: () => true }));
vi.mock("@/hooks/useColorScheme", () => ({ useColorScheme: () => "light" }));
vi.mock("@/components/HapticTab", () => ({ HapticTab: "Pressable" }));
vi.mock("react-native-safe-area-context", () => ({ useSafeAreaInsets: () => ({ top: 0, bottom: 0 }) }));
vi.mock("@/components/ui/PrivateModal", () => ({ PrivateModal: "PrivateModal" }));

const FIELDS = { emotions: true, context: true, energy: true, notes: true };
const onKeep = vi.fn<(values: MoodEntryFormValues, onKept: () => void) => Promise<void>>();
const onAddContext = vi.fn<(line: string, name: string) => Promise<string | null>>();
let renderer: ReactTestRenderer;
const byId = (testID: string) => renderer.root.findAll((node) => node.props.testID === testID)[0]!;
const byLabel = (label: string) => renderer.root.findAll((node) =>
  (node.type as unknown) === "Pressable" && String(node.props.accessibilityLabel).startsWith(label))[0]!;
const press = (label: string) => act(async () => byLabel(label).props.onPress());
const chooseMood = (level: number) => press(`Mood Rating ${level} of 10,`);
const gestureAround = (testID: string) => renderer.root.findAll((node) => (node.type as unknown) === "GestureDetector")
  .find((node) => node.findAll((child) => child.props.testID === testID).length > 0)!.props.gesture as Pan;
const saved = (index: number) => onKeep.mock.calls[index]![0];

beforeEach(async () => {
  Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });
  onKeep.mockImplementation(async (_values, onKept) => onKept());
  await act(async () => {
    renderer = create(
      <CalmCheckIn fieldConfig={FIELDS} emotionOptions={[]} contextOptions={["Home"]} contextWithOptions={["Family"]}
        contextDoingOptions={["Reading"]} onKeep={onKeep} onAddContext={onAddContext} />,
    );
  });
});
afterEach(async () => { await act(async () => renderer.unmount()); });

describe("a new person whose name is still being stored", () => {
  /** Types a name, presses Done on the keyboard, and returns what ends the slow write. */
  const addSlowly = async () => {
    let stored!: () => void;
    onAddContext.mockReturnValueOnce(new Promise((resolve) => { stored = () => resolve("Kids"); }));
    await chooseMood(4);
    await press("Add details");
    await act(async () => byId("context-add-with").props.onPress());
    await act(async () => byId("context-add-input-with").props.onChangeText("Kids"));
    await act(async () => { byId("context-add-input-with").props.onSubmitEditing(); });
    return () => act(async () => stored());
  };

  it.each(["Clear", "Save check-in"])("is not added to the next check-in after %s", async (action) => {
    const finish = await addSlowly();
    await press(action);
    await finish();
    onKeep.mockClear();
    await chooseMood(7);
    await press("Save check-in");
    expect(saved(0)).toMatchObject({ mood: 7, contextWith: undefined });
  });

  it("is still added to the same check-in after a mood change and with the details folded", async () => {
    const finish = await addSlowly();
    await press("Hide details");
    await chooseMood(6);
    await finish();
    await press("Save check-in");
    expect(saved(0)).toMatchObject({ mood: 6, contextWith: ["Kids"] });
  });
});

describe("letting go of the mood line", () => {
  // Eleven levels over 330 points: 6 lies between 120 and 150, 5 between 150 and 180.
  const gesture = () => gestureAround("check-in-mood-strip");
  const slide = async (from: number, to: number, finished = true) => {
    await act(async () => byId("check-in-mood-strip").props.onLayout({ nativeEvent: { layout: { width: 330 } } }));
    await act(async () => gesture().update({ x: from }));
    await act(async () => {
      const pan = gesture();
      pan.end({ x: to }, finished);
      pan.finalize();
    });
  };

  it.each([[149, 151, 5], [151, 149, 6], [149, 340, 0], [151, Number.NaN, 5]])(
    "after moving to %d and lifting at %d saves mood %d", async (from, to, mood) => {
      await slide(from, to);
      await press("Save check-in");
      expect(saved(0).mood).toBe(mood);
    });

  it("saves the level under the finger when it moves and lifts before the screen updates", async () => {
    await chooseMood(6);
    await act(async () => byId("check-in-mood-strip").props.onLayout({ nativeEvent: { layout: { width: 330 } } }));
    await act(async () => {
      const pan = gesture();
      pan.update({ x: 151 });
      pan.end({ x: 149 }, true);
      pan.finalize();
    });
    await press("Save check-in");
    expect(saved(0).mood).toBe(6);
  });

  it("chooses nothing when the slide is cancelled", async () => {
    await slide(149, 151, false);
    expect(byLabel("Save check-in")).toBeUndefined();
  });
});

describe("letting go of the energy bars", () => {
  const slide = async (from: number, to: number, finished = true) => {
    await chooseMood(4);
    byId("check-in-energy-track").props.onLayout({ nativeEvent: { layout: { width: 330 } } });
    await act(async () => gestureAround("check-in-energy-track").update({ x: from }));
    await act(async () => gestureAround("check-in-energy-track").end({ x: to }, finished));
    await press("Save check-in");
  };

  it.each([[149, 151, 5], [151, 149, 4], [149, 340, 10], [151, Number.NaN, 5]])(
    "after moving to %d and lifting at %d saves energy %d", async (from, to, energy) => {
      await slide(from, to);
      expect(saved(0).energy).toBe(energy);
    });

  describe("before the screen updates", () => {
    // Bars are 30 points wide: 4 lies between 120 and 150, 5 between 150 and 180.
    const FOUR = 135, FIVE = 165;
    const tap = (level: number) => byId(`energy-level-${level}`).props.onPress();
    /** Runs everything in one act, so nothing renders in between. */
    const together = (steps: (pan: Pan) => void) =>
      act(async () => steps(gestureAround("check-in-energy-track")));
    beforeEach(async () => {
      await chooseMood(4);
      byId("check-in-energy-track").props.onLayout({ nativeEvent: { layout: { width: 330 } } });
      await act(async () => tap(4));
    });

    it("saves the level it lifts over, also when that is where it started", async () => {
      await together((pan) => { pan.update({ x: FIVE }); pan.end({ x: FOUR }, true); });
      await press("Save check-in");
      expect(saved(0).energy).toBe(4);
    });

    it("follows a finger that moves back to where it started", async () => {
      await together((pan) => { pan.update({ x: FIVE }); pan.update({ x: FOUR }); pan.end({ x: Number.NaN }, true); });
      await press("Save check-in");
      expect(saved(0).energy).toBe(4);
    });

    it.each([["Clear", () => byId("energy-clear").props.onPress()], ["a tap", () => tap(7)]])(
      "takes a slide to the same level again after %s", async (_name, change) => {
        await together((pan) => { pan.update({ x: FIVE }); change(); pan.update({ x: FIVE }); });
        await press("Save check-in");
        expect(saved(0).energy).toBe(5);
      });

    it("takes the same level again in the next check-in", async () => {
      await together((pan) => { pan.update({ x: FIVE }); pan.end({ x: FIVE }, true); });
      await press("Save check-in");
      await chooseMood(4);
      byId("check-in-energy-track").props.onLayout({ nativeEvent: { layout: { width: 330 } } });
      await together((pan) => { pan.update({ x: FIVE }); pan.end({ x: FIVE }, true); });
      await press("Save check-in");
      expect(saved(1).energy).toBe(5);
    });
  });

  it("keeps the last shown level when the slide is cancelled", async () => {
    await slide(149, 151, false);
    expect(saved(0).energy).toBe(4);
  });
});
