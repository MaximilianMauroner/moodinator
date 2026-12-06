import React from "react";
import { act, create, type ReactTestRenderer } from "react-test-renderer";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { DEFAULT_EMOTIONS } from "@/lib/entrySettings";
import type {
  MoodEntryFieldConfig,
  MoodEntryFormValues,
} from "@/components/entry/moodEntryDraft";
import type { Emotion, MoodEntry } from "@db/types";
import { CheckInDock } from "@/components/entry/CheckInDock";
import type { RingLevels } from "@/components/entry/thumbRings";
import { CURRENT_MOOD_SCALE_SNAPSHOT } from "../../domain/moodScale";

const mocks = vi.hoisted(() => ({
  back: undefined as (() => boolean) | undefined,
  tick: vi.fn(),
  flings: {} as Record<string, () => void>,
}));
vi.mock("react-native-gesture-handler", () => {
  const fling = () => {
    let direction = "";
    const gesture = {
      direction: (value: string) => ((direction = value), gesture),
      runOnJS: () => gesture,
      onEnd: (handler: () => void) => ((mocks.flings[direction] = handler), gesture),
    };
    return gesture;
  };
  return {
    Directions: { LEFT: "left", RIGHT: "right" },
    Gesture: { Fling: fling, Race: () => ({}) },
    GestureDetector: ({ children }: { children: React.ReactNode }) => children,
  };
});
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
vi.mock("@/components/entry/ThumbRings", () => ({ ThumbRings: "ThumbRings" }));
vi.mock("react-native-safe-area-context", () => ({
  useSafeAreaInsets: () => ({ top: 0, bottom: 0 }),
}));
vi.mock("@/components/ui/PrivateModal", () => ({
  PrivateModal: "PrivateModal",
}));
vi.mock("@/components/entry/FeelingsMap", () => ({ FeelingsMap: "FeelingsMap" }));
vi.mock("@/components/entry/ContextSentenceLines", () => ({
  ContextSentenceLines: "ContextSentenceLines",
}));

let renderer: ReactTestRenderer;
const onKeep =
  vi.fn<(values: MoodEntryFormValues, onKept: () => void) => Promise<void>>();
const onStart = vi.fn();
const fields = { emotions: true, context: true, energy: true, notes: true };
const custom: Emotion = {
  name: "My feeling",
  category: "neutral",
  energy: "high",
};
type LastEntry = Pick<MoodEntry, "mood" | "moodScale" | "energy">;
const lastEntry = (mood: number, energy: number | null): LastEntry => ({
  mood,
  energy,
  moodScale: CURRENT_MOOD_SCALE_SNAPSHOT,
});
const renderDock = (
  fieldConfig: MoodEntryFieldConfig = fields,
  last: LastEntry | null = null,
) => (
  <CheckInDock
    fieldConfig={fieldConfig}
    emotionOptions={emotionOptions}
    contextOptions={["Home", "Work", "My place"]}
    contextWithOptions={["Alone", "Partner"]}
    contextDoingOptions={["Resting", "Chores"]}
    lastEntry={last}
    hand="right"
    onKeep={onKeep}
    onStart={onStart}
  />
);
const buttons = () =>
  renderer.root.findAll((node) => node.type === "Pressable");
const button = (label: string) =>
  buttons().find((node) => node.props.accessibilityLabel === label)!;
const byTestId = (testID: string) =>
  renderer.root.findAll((node) => node.props.testID === testID)[0]!;
const press = async (label: string) => {
  await act(async () => button(label).props.onPress());
};
const host = (type: string) =>
  renderer.root.findAll((node) => node.type === type)[0]!;
const rings = () => host("ThumbRings");
const sweepTo = async (levels: RingLevels) => {
  await act(async () => rings().props.onChange(levels));
};
const emotionOptions = [...DEFAULT_EMOTIONS, custom];
const feel = async (name: string) => {
  const emotion = emotionOptions.find((option) => option.name === name)!;
  await act(async () => host("FeelingsMap").props.onToggle(emotion));
};
const feelingNames = () =>
  (host("FeelingsMap").props.selected as Emotion[]).map((emotion) => emotion.name);
const lines = () => host("ContextSentenceLines");
const setLine = async (line: "at" | "with" | "doing", value: string | null) => {
  await act(async () => lines().props.onChange(line, value));
};
const swipe = (direction: "left" | "right") => act(async () => mocks.flings[direction]!());

beforeEach(async () => {
  Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });
  mocks.tick.mockClear();
  onStart.mockClear();
  onKeep.mockImplementation(async (_values, onKept) => onKept());
  await act(async () => {
    renderer = create(renderDock());
  });
});
afterEach(async () => {
  await act(async () => renderer.unmount());
});

it("shows the rings before any touch, starts at the first ring change, and saves only on Keep", async () => {
  expect(rings().props).toMatchObject({
    levels: { mood: 5, energy: 5 },
    showEnergy: true,
    hand: "right",
  });
  expect(button("Next · Feelings")).toBeDefined();
  expect(button("Clear check-in")).toBeUndefined();
  expect(onStart).not.toHaveBeenCalled();

  await sweepTo({ mood: 6, energy: 5 });
  await sweepTo({ mood: 6, energy: 1 });
  expect(rings().props.levels).toEqual({ mood: 6, energy: 1 });
  expect(onStart).toHaveBeenCalledTimes(1);
  expect(button("Clear check-in")).toBeDefined();
  expect(button("Low 6 · Change mood")).toBeUndefined();

  await press("Next · Feelings");
  expect(rings()).toBeUndefined();
  expect(host("FeelingsMap").props).toMatchObject({ mood: 6, energy: 1, selected: [] });
  await feel("Tired");
  await feel("Anxious");
  expect(mocks.tick).toHaveBeenCalledTimes(2);
  await press("Next · Context");
  expect(lines().props.values).toEqual({ at: null, with: null, doing: null });
  expect(lines().props.options).toEqual({
    at: ["Home", "Work", "My place"],
    with: ["Alone", "Partner"],
    doing: ["Resting", "Chores"],
  });
  expect(renderer.root.findAll((node) => node.type === "PrivateModal")).toHaveLength(0);
  await setLine("at", "My place");
  await setLine("with", "Partner");
  await setLine("doing", "Chores");
  await setLine("doing", null);
  await setLine("doing", "Resting");
  // Note lives behind its own dedicated optional trigger and sheet.
  await press("Add a note (optional)");
  expect(renderer.root.findAll((node) => node.type === "PrivateModal")).toHaveLength(1);
  await act(async () =>
    host("TextInput").props.onChangeText("  Rest tonight  "),
  );
  await press("Done with note");
  expect(button("Edit note")).toBeDefined();
  expect(onKeep).not.toHaveBeenCalled();
  await press("Keep Low 6");
  expect(onKeep.mock.calls[0]![0]).toEqual({
    mood: 6,
    emotions: [
      { name: "Tired", category: "neutral" },
      { name: "Anxious", category: "negative" },
    ],
    contextTags: ["My place"],
    contextWith: "Partner",
    contextDoing: "Resting",
    energy: 1,
    note: "Rest tonight",
    basedOnEntryId: null,
  });
  expect(rings()).toBeDefined();
  expect(button("Clear check-in")).toBeUndefined();
});

it("rests at the last entry and starts from there on Next, without preselecting Crisis", async () => {
  await act(async () => renderer.update(renderDock(fields, lastEntry(2, 8))));
  expect(rings().props.levels).toEqual({ mood: 2, energy: 8 });
  await act(async () => renderer.update(renderDock(fields, lastEntry(10, null))));
  expect(rings().props.levels).toEqual({ mood: 8, energy: 5 });

  await act(async () => renderer.update(renderDock(fields, lastEntry(3, 7))));
  await press("Next · Feelings");
  expect(onStart).toHaveBeenCalledTimes(1);
  await press("Next · Context");
  await press("Keep Positive 3");
  expect(onKeep.mock.calls[0]![0]).toMatchObject({ mood: 3, energy: 7 });
  await sweepTo({ mood: 4, energy: 7 });
  expect(onStart).toHaveBeenCalledTimes(2);
});

it("keeps custom feelings, energy, and context through Back, Change mood and Android back", async () => {
  await sweepTo({ mood: 2, energy: 6 });
  await press("Next · Feelings");
  expect(host("FeelingsMap").props.emotions).toContainEqual(custom);
  await feel("My feeling");
  await press("Next · Context");
  await setLine("at", "Home");
  await setLine("with", "Alone");
  await press("Back");
  expect(feelingNames()).toEqual(["My feeling"]);
  await press("Energy 6/10 · Change energy");
  expect(rings().props.levels).toEqual({ mood: 2, energy: 6 });
  await press("Next · Feelings");
  await press("Good 2 · Change mood");
  await sweepTo({ mood: 8, energy: 6 });
  await press("Next · Feelings");
  expect(host("FeelingsMap").props).toMatchObject({ mood: 8, energy: 6 });
  expect(feelingNames()).toEqual(["My feeling"]);
  await press("Next · Context");
  expect(lines().props.values).toEqual({ at: "Home", with: "Alone", doing: null });
  await act(async () => {
    expect(mocks.back!()).toBe(true);
  });
  expect(host("FeelingsMap")).toBeDefined();
  await act(async () => {
    expect(mocks.back!()).toBe(true);
  });
  expect(rings()).toBeDefined();
  await act(async () => {
    expect(mocks.back!()).toBe(false);
  });
  await press("Next · Feelings");
  await press("Next · Context");
  await press("Keep Overwhelmed 8");
  expect(onKeep.mock.calls[0]![0]).toMatchObject({
    mood: 8,
    emotions: [custom],
    contextTags: ["Home"],
    contextWith: "Alone",
    contextDoing: null,
    energy: 6,
  });
});

it("limits feelings to three, supports replacement, and clears without saving", async () => {
  await sweepTo({ mood: 4, energy: 5 });
  await press("Next · Feelings");
  for (const name of ["Happy", "Relaxed", "Tired"]) await feel(name);
  await feel("Anxious");
  expect(feelingNames()).toEqual(["Happy", "Relaxed", "Tired"]);
  await feel("Happy");
  await feel("Anxious");
  expect(feelingNames()).toEqual(["Relaxed", "Tired", "Anxious"]);
  expect(byTestId("check-in-steps").props.accessibilityLabel).toBe("Step 2 of 3");
  await press("Clear check-in");
  expect(rings().props.levels).toEqual({ mood: 5, energy: 5 });
  expect(button("Clear check-in")).toBeUndefined();
  expect(onKeep).not.toHaveBeenCalled();
});

it("moves between steps with a swipe, but never saves by swiping", async () => {
  expect(byTestId("check-in-steps")).toBeUndefined();
  await swipe("left");
  expect(onStart).toHaveBeenCalledTimes(1);
  expect(host("FeelingsMap")).toBeDefined();
  expect(byTestId("check-in-steps")).toBeDefined();
  await swipe("left");
  expect(lines()).toBeDefined();
  await swipe("left");
  expect(onKeep).not.toHaveBeenCalled();
  expect(lines()).toBeDefined();
  await swipe("right");
  await swipe("right");
  expect(rings()).toBeDefined();
});

it("preserves an unsaved draft after a failed save and prevents duplicate Keep", async () => {
  let finish!: () => void;
  onKeep.mockImplementationOnce(
    () =>
      new Promise<void>((resolve) => {
        finish = resolve;
      }),
  );
  await sweepTo({ mood: 4, energy: 5 });
  await press("Next · Feelings");
  await press("Next · Context");
  await act(async () => {
    button("Keep Okay 4").props.onPress();
    button("Keep Okay 4").props.onPress();
  });
  expect(onKeep).toHaveBeenCalledTimes(1);
  expect(button("Keep Okay 4").props.disabled).toBe(true);
  await act(async () => finish());
  expect(button("Keep Okay 4").props.disabled).toBe(false);
  await press("Keep Okay 4");
  expect(onKeep).toHaveBeenCalledTimes(2);
  expect(rings()).toBeDefined();
});

it("allows clearing a draft note in the note sheet and respects settings that change during a draft", async () => {
  await sweepTo({ mood: 6, energy: 3 });
  await press("Next · Feelings");
  await feel("Tired");
  await press("Next · Context");
  await setLine("at", "Home");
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
  expect(lines()).toBeUndefined();
  expect(byTestId("check-in-note-trigger")).toBeUndefined();
  expect(byTestId("check-in-next")).toBeUndefined();
  expect(rings().props).toMatchObject({ levels: { mood: 6, energy: 3 }, showEnergy: false });
  await press("Keep Low 6");
  expect(onKeep.mock.calls[0]![0]).toEqual({
    mood: 6,
    energy: null,
    emotions: [],
    contextTags: [],
    contextWith: null,
    contextDoing: null,
    note: "",
    basedOnEntryId: null,
  });
  await press("Keep Neutral 5");
  expect(onKeep.mock.calls[1]![0]).toMatchObject({
    mood: 5,
    energy: null,
    emotions: [],
    contextTags: [],
  });
});

it("names the note step when context is off and skips steps whose fields are off", async () => {
  await act(async () =>
    renderer.update(
      renderDock({ emotions: false, context: false, energy: true, notes: true }),
    ),
  );
  await press("Next · Note");
  expect(byTestId("check-in-note-trigger")).toBeDefined();
  await press("Back");
  expect(rings()).toBeDefined();
});
