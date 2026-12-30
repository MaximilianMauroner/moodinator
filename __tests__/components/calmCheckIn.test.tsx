import React from "react";
import { act, create, type ReactTestRenderer } from "react-test-renderer";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { DEFAULT_EMOTIONS } from "@/lib/entrySettings";
import type {
  MoodEntryFieldConfig,
  MoodEntryFormValues,
} from "@/components/entry/moodEntryDraft";
import type { Emotion } from "@db/types";
import { CalmCheckIn } from "@/components/entry/CalmCheckIn";
import { ENERGY_LABELS } from "@/components/entry/EnergySlider";

const mocks = vi.hoisted(() => ({
  back: undefined as (() => boolean) | undefined,
  tick: vi.fn(),
}));
vi.mock("react-native", () => ({
  KeyboardAvoidingView: "KeyboardAvoidingView",
  View: "View",
  Text: "Text",
  Pressable: "Pressable",
  TextInput: "TextInput",
  ScrollView: "ScrollView",
  Keyboard: { dismiss: vi.fn() },
  StyleSheet: { create: (styles: unknown) => styles, absoluteFill: {} },
  BackHandler: {
    addEventListener: (_event: string, back: () => boolean) => {
      mocks.back = back;
      return { remove: vi.fn() };
    },
  },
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
vi.mock("@/components/entry/CheckInContextChips", () => ({ CheckInContextChips: "ContextLines" }));
vi.mock("expo-router", () => ({ useFocusEffect: React.useEffect }));
vi.mock("@/lib/haptics", () => ({ haptics: { tick: mocks.tick } }));
vi.mock("@/hooks/useReducedMotion", () => ({ useReducedMotion: () => true }));
vi.mock("react-native-reanimated", () => ({
  default: { View: "View", Text: "Text" },
  useAnimatedStyle: (style: () => unknown) => style(),
  useSharedValue: (value: number) => ({ value }),
  withTiming: (value: number) => value,
  withSpring: (value: number) => value,
  FadeIn: { duration: () => undefined },
  FadeInDown: { duration: () => undefined },
  FadeOut: { duration: () => undefined },
}));
vi.mock("@expo/vector-icons/Ionicons", () => ({ default: "Ionicons" }));
vi.mock("@/hooks/useColorScheme", () => ({ useColorScheme: () => "light" }));
vi.mock("@/components/HapticTab", () => ({ HapticTab: "Pressable" }));
vi.mock("react-native-safe-area-context", () => ({
  useSafeAreaInsets: () => ({ top: 0, bottom: 0 }),
}));
vi.mock("@/components/ui/PrivateModal", () => ({
  PrivateModal: "PrivateModal",
}));

let renderer: ReactTestRenderer;
const onKeep =
  vi.fn<(values: MoodEntryFormValues, onKept: () => void) => Promise<void>>();
const fields = { emotions: true, context: true, energy: true, notes: true };
const onStart = vi.fn();
const landscape = vi.fn((_mood: number | null, _shownMood: number | null) => null);
const custom: Emotion = {
  name: "My feeling",
  category: "neutral",
  energy: "high",
};
const renderDock = (fieldConfig: MoodEntryFieldConfig = fields, energyButtons?: boolean) => (
  <CalmCheckIn
    fieldConfig={fieldConfig}
    energyButtons={energyButtons}
    emotionOptions={[...DEFAULT_EMOTIONS, custom]}
    contextWithOptions={["Family"]} contextDoingOptions={["Reading"]}
    contextOptions={["Home", "Work", "My place"]}
    onKeep={onKeep}
    onStart={onStart}
    landscape={landscape}
  />
);
const buttons = () =>
  renderer.root.findAll((node) => node.type === "Pressable");
const button = (label: string) =>
  buttons().find((node) => node.props.accessibilityLabel === label)!;
const byTestId = (testID: string) =>
  renderer.root.findAll((node) => node.props.testID === testID)[0]!;
const moodButton = (mood: number) =>
  buttons().find((node) =>
    node.props.accessibilityLabel?.startsWith(`Mood Rating ${mood} of 10,`),
  )!;
const press = async (label: string) => {
  await act(async () => button(label).props.onPress());
};
const pressTestId = async (testID: string) => {
  await act(async () => byTestId(testID).props.onPress());
};
const gestureAround = (testID: string) =>
  renderer.root.findAll((node) => node.type === "GestureDetector")
    .find((node) => node.findAll((child) => child.props.testID === testID).length > 0)!.props.gesture;
const host = (type: string) =>
  renderer.root.findAll((node) => node.type === type)[0]!;
const chooseMood = async (mood: number) => {
  await act(async () => moodButton(mood).props.onPress());
};

beforeEach(async () => {
  Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });
  vi.clearAllMocks();
  onKeep.mockImplementation(async (_values, onKept) => onKept());
  await act(async () => {
    renderer = create(renderDock());
  });
});
afterEach(async () => {
  await act(async () => renderer.unmount());
});

it("gives the landscape the mood being filled in and starts once per check-in", async () => {
  expect(landscape).toHaveBeenLastCalledWith(null, null);
  await chooseMood(1);
  expect(landscape).toHaveBeenLastCalledWith(1, 1);
  await chooseMood(7);
  expect(landscape).toHaveBeenLastCalledWith(7, 7);
  expect(onStart).toHaveBeenCalledTimes(1);
  await press("Clear");
  expect(landscape).toHaveBeenLastCalledWith(null, null);
  await chooseMood(9);
  expect(onStart).toHaveBeenCalledTimes(2);
  await press("Save check-in");
  expect(landscape).toHaveBeenLastCalledWith(null, null);
});

it("asks only for the mood until one is chosen", async () => {
  const optional = ["Sad", "Tired", "Context", "Add a note (optional)", "Clear", "Save check-in"];
  for (const label of optional) expect(button(label)).toBeUndefined();
  expect(byTestId("energy-level-1")).toBeUndefined();
  await chooseMood(4);
  for (const label of optional) expect(button(label)).toBeDefined();
  expect(byTestId("energy-level-1")).toBeDefined();
  await press("Clear");
  for (const label of optional) expect(button(label)).toBeUndefined();
});

it("offers all eleven levels and saves a mood alone without a second step", async () => {
  expect(buttons().filter((node) => node.props.accessibilityLabel?.startsWith("Mood Rating"))).toHaveLength(11);
  await chooseMood(4);
  expect(moodButton(4).props.accessibilityState.selected).toBe(true);
  expect(moodButton(8).props.accessibilityLabel).toContain("Overwhelmed");
  expect(host("ContextLines")).toBeUndefined();
  await press("Save check-in");
  expect(onKeep.mock.calls[0]![0]).toEqual({
    mood: 4, energy: null, emotions: [], contextTags: [], note: "", basedOnEntryId: null,
  });
  expect(button("Save check-in")).toBeUndefined();
});

it.each(Array.from({ length: 11 }, (_, level) => level))("saves exact mood %i with one tap", async (level) => {
  await chooseMood(level);
  await press("Save check-in");
  expect(onKeep.mock.calls[0]![0].mood).toBe(level);
});

it("shows the mood under a sliding finger and chooses it on release", async () => {
  const strip = byTestId("check-in-mood-strip");
  await act(async () => strip.props.onLayout({ nativeEvent: { layout: { width: 346 } } }));
  const slide = (x: number) => act(async () => gestureAround("check-in-mood-strip").update({ x }));
  const lift = (finished: boolean) => act(async () => {
    const gesture = gestureAround("check-in-mood-strip");
    gesture.end({}, finished);
    gesture.finalize();
  });

  await slide(-20);
  expect(landscape).toHaveBeenLastCalledWith(null, 10);
  await slide(346 / 2);
  await slide(346 / 2 + 1);
  expect(landscape).toHaveBeenLastCalledWith(null, 5);
  expect(mocks.tick).toHaveBeenCalledTimes(2);
  // Nothing moves or unfolds while the finger is down.
  expect(onStart).not.toHaveBeenCalled();
  expect(button("Save check-in")).toBeUndefined();
  await lift(false);
  expect(landscape).toHaveBeenLastCalledWith(null, null);

  await slide(400); // Past the right end, which is the best mood.
  await lift(true);
  expect(landscape).toHaveBeenLastCalledWith(0, 0);
  expect(onStart).toHaveBeenCalledTimes(1);
  await press("Save check-in");
  expect(onKeep.mock.calls[0]![0].mood).toBe(0);
});

it("also offers the levels by name in a sheet", async () => {
  await press("All moods");
  const sheetLevel = host("PrivateModal").findAll((node) =>
    node.type === "Pressable" && node.props.accessibilityLabel?.startsWith("Mood Rating 7 of 10,"))[0]!;
  await act(async () => sheetLevel.props.onPress());
  expect(host("PrivateModal")).toBeUndefined();
  await press("Save check-in");
  expect(onKeep.mock.calls[0]![0].mood).toBe(7);
});

it("keeps details through a mood change and saves them only on Save", async () => {
  await chooseMood(4);
  mocks.tick.mockClear();
  await press("Tired");
  await press("Anxious");
  expect(mocks.tick).toHaveBeenCalledTimes(2);
  await pressTestId("check-in-part-context");
  expect(host("ContextLines").props.values).toEqual({ at: [], with: [], doing: [] });
  // Energy is directly selectable inline with no modal open.
  expect(renderer.root.findAll((node) => node.type === "PrivateModal")).toHaveLength(0);
  await pressTestId("energy-level-1");
  expect(byTestId("energy-level-1").props.accessibilityState.selected).toBe(true);
  await act(async () => {
    const { onChange } = host("ContextLines").props;
    onChange("at", "My place", true);
    onChange("with", "Family", true);
    // Several things at once, in the order they were chosen.
    for (const tag of ["Eating", "Reading", "Screens"]) onChange("doing", tag, true);
    onChange("doing", "Eating", false);
  });
  await chooseMood(6);
  // Note lives behind its own dedicated optional trigger and sheet.
  await press("Add a note (optional)");
  expect(renderer.root.findAll((node) => node.type === "PrivateModal")).toHaveLength(1);
  await act(async () =>
    host("TextInput").props.onChangeText("  Rest tonight  "),
  );
  await press("Done with note");
  expect(button("Edit note")).toBeDefined();
  expect(onKeep).not.toHaveBeenCalled();
  await press("Save check-in");
  expect(onKeep.mock.calls[0]![0]).toEqual({
    mood: 6,
    emotions: [
      { name: "Tired", category: "neutral" },
      { name: "Anxious", category: "negative" },
    ],
    contextTags: ["My place"], contextWith: ["Family"], contextDoing: ["Reading", "Screens"],
    energy: 1,
    note: "Rest tonight",
    basedOnEntryId: null,
  });
  expect(button("Save check-in")).toBeUndefined();
});

it("lets users set, toggle, and clear energy inline without any note UI when notes are off", async () => {
  await act(async () => {
    renderer.update(
      renderDock({ emotions: true, context: true, energy: true, notes: false }),
    );
  });
  await chooseMood(3);
  expect(byTestId("check-in-note-trigger")).toBeUndefined();
  await pressTestId("energy-level-0");
  expect(byTestId("energy-level-0").props.accessibilityState.selected).toBe(true);
  await pressTestId("energy-level-0");
  expect(byTestId("energy-clear")).toBeUndefined();
  await pressTestId("energy-level-8");
  expect(byTestId("energy-level-8").props.accessibilityState.selected).toBe(true);
  await pressTestId("energy-clear");
  expect(byTestId("energy-level-8").props.accessibilityState.selected).toBe(false);
  await pressTestId("energy-level-7");
  await press("Save check-in");
  expect(onKeep.mock.calls[0]![0]).toMatchObject({
    mood: 3,
    energy: 7,
    note: "",
  });
});

it("keeps custom feelings, inline energy, and context when switching parts, changing mood and using Android back", async () => {
  await chooseMood(2);
  await press("My feeling");
  expect(button("My feeling").props.accessibilityState.selected).toBe(true);
  await pressTestId("energy-level-6");
  await pressTestId("check-in-part-context");
  await act(async () => host("ContextLines").props.onChange("at", "Home", true));
  await pressTestId("check-in-part-feelings");
  expect(button("My feeling").props.accessibilityState.selected).toBe(true);
  expect(byTestId("energy-level-6").props.accessibilityState.selected).toBe(true);
  await pressTestId("check-in-part-context");
  await chooseMood(8);
  expect(button("Feelings, 1 chosen")).toBeDefined();
  expect(byTestId("energy-level-6").props.accessibilityState.selected).toBe(true);
  expect(host("ContextLines").props.values.at).toEqual(["Home"]);
  await act(async () => {
    expect(mocks.back!()).toBe(true);
  });
  expect(host("ContextLines")).toBeUndefined();
  expect(button("My feeling")).toBeDefined();
  await press("Save check-in");
  expect(onKeep.mock.calls[0]![0]).toMatchObject({
    mood: 8,
    emotions: [custom],
    contextTags: ["Home"],
    energy: 6,
  });
});

it("limits feelings to three, supports replacement, and clears without saving", async () => {
  await chooseMood(4);
  for (const label of ["Content", "Relaxed", "Tired"]) await press(label);
  expect(button("Anxious").props.disabled).toBe(true);
  await press("Content");
  expect(button("Anxious").props.disabled).toBe(false);
  await press("Anxious");
  await press("Clear");
  expect(button("Save check-in")).toBeUndefined();
  expect(onKeep).not.toHaveBeenCalled();
});

it("preserves an unsaved draft after a failed save and prevents duplicate saves", async () => {
  let finish!: () => void;
  onKeep.mockImplementationOnce(
    () =>
      new Promise<void>((resolve) => {
        finish = resolve;
      }),
  );
  await chooseMood(4);
  await act(async () => {
    button("Save check-in").props.onPress();
    button("Save check-in").props.onPress();
  });
  expect(onKeep).toHaveBeenCalledTimes(1);
  expect(button("Save check-in").props.disabled).toBe(true);
  await act(async () => finish());
  expect(button("Save check-in").props.disabled).toBe(false);
  await press("Save check-in");
  expect(onKeep).toHaveBeenCalledTimes(2);
  expect(button("Save check-in")).toBeUndefined();
});

it("allows clearing a draft note in the note sheet and respects settings that change during a draft", async () => {
  await chooseMood(6);
  await press("Tired");
  await pressTestId("check-in-part-context");
  await act(async () => host("ContextLines").props.onChange("at", "Home", true));
  await pressTestId("energy-level-3");
  await press("Add a note (optional)");
  await act(async () => host("TextInput").props.onChangeText("Draft note"));
  await press("Clear note");
  expect(host("TextInput").props.value).toBe("");
  await act(async () => host("TextInput").props.onChangeText("Kept draft note"));
  await press("Done with note");
  await act(async () =>
    renderer.update(
      renderDock({
        emotions: false,
        context: false,
        energy: false,
        notes: false,
      }),
    ),
  );
  expect(host("ContextLines")).toBeUndefined();
  expect(byTestId("energy-level-3")).toBeUndefined();
  expect(byTestId("check-in-note-trigger")).toBeUndefined();
  await press("Save check-in");
  expect(onKeep.mock.calls[0]![0]).toEqual({
    mood: 6,
    energy: null,
    emotions: [],
    contextTags: [],
    contextWith: [], contextDoing: [],
    note: "",
    basedOnEntryId: null,
  });
  await chooseMood(0);
  expect(byTestId("check-in-next")).toBeUndefined();
  await press("Save check-in");
  expect(onKeep.mock.calls[1]![0]).toMatchObject({
    mood: 0,
    energy: null,
    emotions: [],
    contextTags: [],
  });
});

it("maps horizontal drags to the same energy levels as taps and clamps at both ends", async () => {
  await chooseMood(2);
  byTestId("check-in-energy-track").props.onLayout({ nativeEvent: { layout: { width: 330 } } });
  for (const [x, level] of [[-5, 0], [165, 5], [165, 5], [355, 10]]) {
    await act(async () => gestureAround("check-in-energy-track").update({ x }));
    expect(byTestId(`energy-level-${level}`).props.accessibilityState.selected).toBe(true);
  }
  await press("Save check-in");
  expect(onKeep.mock.calls[0]![0]).toMatchObject({ mood: 2, energy: 10 });
});

it("shows every feeling without another tap, likely ones first", async () => {
  const shown = () => buttons().map((node) => String(node.props.testID ?? ""))
    .filter((id) => id.startsWith("feeling-")).map((id) => id.slice("feeling-".length));
  await chooseMood(1);
  expect(shown().sort()).toEqual([...DEFAULT_EMOTIONS, custom].map((emotion) => emotion.name).sort());
  expect(host("PrivateModal")).toBeUndefined();
  expect(shown().slice(0, 9)).toContain("Happy");
  await press("Happy");
  await chooseMood(8);
  expect(shown().slice(0, 9)).toEqual(expect.arrayContaining(["Sad", "Lonely"]));
  expect(shown().slice(0, 9)).not.toContain("Happy");
  expect(button("Happy").props.accessibilityState.selected).toBe(true);
  await pressTestId("energy-level-9");
  expect(shown().slice(0, 9)).toContain("Overwhelmed");
  expect(shown().slice(0, 9)).not.toContain("Lonely");
});

it("leaves out the energy buttons by default and keeps every bar usable by name", async () => {
  await chooseMood(2);
  expect(button("Increase energy level")).toBeUndefined();
  expect(button("Decrease energy level")).toBeUndefined();
  // What a screen reader offers: a named button for each level, and Clear.
  for (const [level, name] of Object.entries(ENERGY_LABELS)) {
    const label = `Energy level ${level}: ${name}`;
    expect(button(label).props.accessibilityRole).toBe("button");
    await press(label);
    expect(button(label).props.accessibilityState.selected).toBe(true);
  }
  await press("Clear energy level");
  expect(button("Energy level 10: Wired").props.accessibilityState.selected).toBe(false);
});

it("steps energy with large controls and stops at both ends", async () => {
  await act(async () => renderer.update(renderDock(fields, true)));
  await chooseMood(2);
  const up = "Increase energy level";
  const down = "Decrease energy level";
  for (const label of [up, down]) {
    expect(button(label)).toBeDefined();
    expect(button(label).props.className).toContain("min-h-[44px]");
    expect(button(label).props.className).toContain("min-w-[44px]");
  }
  await press(up);
  expect(byTestId("energy-level-0").props.accessibilityState.selected).toBe(true);
  expect(button(up).props.accessibilityValue.text).toBe("Drained, 0 of 10");
  expect(button(down).props.disabled).toBe(true);
  await press(up);
  expect(byTestId("energy-level-1").props.accessibilityState.selected).toBe(true);
  expect(button(down).props.accessibilityValue.text).toBe("Very low, 1 of 10");
  await press(down);
  expect(byTestId("energy-level-0").props.accessibilityState.selected).toBe(true);
  await pressTestId("energy-level-10");
  expect(button(up).props.disabled).toBe(true);
});

it("switches between feelings and context in place, with a count for the part out of sight", async () => {
  await chooseMood(4);
  await press("Tired");
  await press("Context");
  expect(button("Tired")).toBeUndefined();
  expect(button("Context").props.accessibilityState.selected).toBe(true);
  await act(async () => {
    host("ContextLines").props.onChange("at", "Home", true);
    host("ContextLines").props.onChange("with", "Family", true);
  });
  await press("Feelings, 1 chosen");
  expect(host("ContextLines")).toBeUndefined();
  expect(button("Tired").props.accessibilityState.selected).toBe(true);
  expect(button("Context, 2 chosen")).toBeDefined();
  // The next check-in starts with feelings again.
  await press("Context, 2 chosen");
  await press("Clear");
  await chooseMood(4);
  expect(button("Feelings").props.accessibilityState.selected).toBe(true);
});

it("opens context directly when feelings are off, and leaves Android back alone", async () => {
  await act(async () => renderer.update(renderDock({ ...fields, emotions: false })));
  await chooseMood(4);
  expect(host("ContextLines")).toBeDefined();
  expect(byTestId("check-in-part-context")).toBeUndefined();
  expect(button("Add a note (optional)")).toBeDefined();
  expect(mocks.back!()).toBe(false);
});
