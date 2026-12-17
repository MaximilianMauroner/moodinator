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
      onUpdate(update: (event: { x: number }) => void) { return { update }; },
    }),
  },
}));
vi.mock("@/components/entry/ContextSentenceLines", () => ({ ContextSentenceLines: "ContextLines" }));
vi.mock("react-native-svg", () => ({ default: "Svg", Circle: "Circle", Path: "Path" }));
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
  FadeOut: { duration: () => undefined },
}));
vi.mock("@expo/vector-icons", () => ({ Ionicons: "Ionicons" }));
vi.mock("@/hooks/useColorScheme", () => ({ useColorScheme: () => "light" }));
vi.mock("@/components/HapticTab", () => ({ HapticTab: "Pressable" }));
vi.mock("react-native-safe-area-context", () => ({
  useSafeAreaInsets: () => ({ top: 0, bottom: 0 }),
}));
vi.mock("@/components/ui/PrivateModal", () => ({
  PrivateModal: "PrivateModal",
}));
vi.mock("@/components/entry/EmotionPicker", () => ({
  EmotionPicker: "EmotionPicker",
}));

let renderer: ReactTestRenderer;
const onKeep =
  vi.fn<(values: MoodEntryFormValues, onKept: () => void) => Promise<void>>();
const fields = { emotions: true, context: true, energy: true, notes: true };
const custom: Emotion = {
  name: "My feeling",
  category: "neutral",
  energy: "high",
};
const renderDock = (fieldConfig: MoodEntryFieldConfig = fields) => (
  <CalmCheckIn
    fieldConfig={fieldConfig}
    emotionOptions={[...DEFAULT_EMOTIONS, custom]}
    contextWithOptions={["Family"]} contextDoingOptions={["Reading"]}
    contextOptions={["Home", "Work", "My place"]}
    onKeep={onKeep}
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
const host = (type: string) =>
  renderer.root.findAll((node) => node.type === type)[0]!;
const chooseMood = async (mood: number) => {
  if (!moodButton(mood)) await press("Adjust mood");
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

it("changes the sky with the mood and restores the question on clear and save", async () => {
  const heading = () => renderer.root.findAllByProps({ accessibilityRole: "header" })[0]!.props.children;
  const question = "How are you\nfeeling?";
  expect(heading()).toBe(question);
  for (const [level, title] of [
    [1, "Sunny\nskies"], [2, "Partly\nsunny"], [4, "Cloudy\nskies"],
    [6, "Steady\nrain"], [8, "Stormy\nskies"],
  ] as const) {
    await chooseMood(level);
    expect(heading()).toBe(title);
  }
  await press("Clear");
  expect(heading()).toBe(question);
  await chooseMood(7);
  expect(heading()).toBe("Steady\nrain");
  await press("Save check-in");
  expect(heading()).toBe(question);
});

it("offers five weather shortcuts and saves a mood alone without a second step", async () => {
  expect(button("Save check-in").props.disabled).toBe(true);
  expect(buttons().filter((node) => node.props.accessibilityLabel?.startsWith("Mood Rating"))).toHaveLength(5);
  for (const mood of [1, 2, 4, 6, 8]) expect(moodButton(mood)).toBeDefined();
  await chooseMood(4);
  expect(moodButton(4).props.accessibilityState.selected).toBe(true);
  expect(moodButton(8).props.accessibilityLabel).toContain("Rough (Overwhelmed)");
  expect(host("ContextLines")).toBeUndefined();
  expect(byTestId("check-in-note-trigger")).toBeUndefined();
  await press("Save check-in");
  expect(onKeep.mock.calls[0]![0]).toEqual({
    mood: 4, energy: null, emotions: [], contextTags: [], note: "", basedOnEntryId: null,
  });
  expect(button("Save check-in").props.disabled).toBe(true);
});

it.each([0, 3, 5, 7, 9, 10])("saves exact mood %i from the full scale", async (level) => {
  await press("Adjust mood");
  for (let mood = 0; mood <= 10; mood++) expect(moodButton(mood)).toBeDefined();
  await chooseMood(level);
  expect(host("PrivateModal")).toBeUndefined();
  await press("Save check-in");
  expect(onKeep.mock.calls[0]![0].mood).toBe(level);
});

it("allows energy and feelings before mood and saves details only on Save", async () => {
  await press("Tired");
  await press("Anxious");
  expect(mocks.tick).toHaveBeenCalledTimes(2);
  await press("Add details");
  expect(host("ContextLines").props.values).toEqual({ at: null, with: null, doing: null });
  // Energy is directly selectable inline with no modal open.
  expect(renderer.root.findAll((node) => node.type === "PrivateModal")).toHaveLength(0);
  await pressTestId("energy-level-1");
  expect(byTestId("energy-level-1").props.accessibilityState.selected).toBe(true);
  await act(async () => {
    const { onChange } = host("ContextLines").props;
    onChange("at", "My place");
    onChange("with", "Family");
    onChange("doing", "Reading");
  });
  expect(button("Save check-in").props.disabled).toBe(true);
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
    contextTags: ["My place"], contextWith: "Family", contextDoing: "Reading",
    energy: 1,
    note: "Rest tonight",
    basedOnEntryId: null,
  });
  expect(button("Save check-in").props.disabled).toBe(true);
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

it("keeps custom feelings, inline energy, and context when folding details, changing mood and using Android back", async () => {
  await chooseMood(2);
  await press("All feelings");
  expect(host("EmotionPicker").props.options).toContainEqual(custom);
  await act(async () => host("EmotionPicker").props.onChange([custom]));
  await act(async () => host("PrivateModal").props.onRequestClose());
  expect(button("My feeling").props.accessibilityState.selected).toBe(true);
  await pressTestId("energy-level-6");
  await press("Add details");
  await act(async () => host("ContextLines").props.onChange("at", "Home"));
  await press("Hide details");
  expect(button("My feeling").props.accessibilityState.selected).toBe(true);
  expect(byTestId("energy-level-6").props.accessibilityState.selected).toBe(true);
  await press("Add details");
  await chooseMood(8);
  expect(button("My feeling").props.accessibilityState.selected).toBe(true);
  expect(byTestId("energy-level-6").props.accessibilityState.selected).toBe(true);
  expect(host("ContextLines").props.values.at).toBe("Home");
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
  for (const label of ["Happy", "Relaxed", "Tired"]) await press(label);
  expect(button("Anxious").props.disabled).toBe(true);
  await press("Happy");
  expect(button("Anxious").props.disabled).toBe(false);
  await press("Anxious");
  await press("Clear");
  expect(button("Save check-in").props.disabled).toBe(true);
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
  expect(button("Save check-in").props.disabled).toBe(true);
});

it("allows clearing a draft note in the note sheet and respects settings that change during a draft", async () => {
  await chooseMood(6);
  await press("Tired");
  await press("Add details");
  await act(async () => host("ContextLines").props.onChange("at", "Home"));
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
    contextWith: null, contextDoing: null,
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
  byTestId("check-in-energy-track").props.onLayout({ nativeEvent: { layout: { width: 330 } } });
  for (const [x, level] of [[-5, 0], [165, 5], [165, 5], [355, 10]]) {
    await act(async () => host("GestureDetector").props.gesture.update({ x }));
    expect(byTestId(`energy-level-${level}`).props.accessibilityState.selected).toBe(true);
  }
  await chooseMood(2);
  await press("Save check-in");
  expect(onKeep.mock.calls[0]![0]).toMatchObject({ mood: 2, energy: 10 });
});
