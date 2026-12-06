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
vi.mock("@/components/entry/EmotionPicker", () => ({
  EmotionPicker: "EmotionPicker",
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
    emotionOptions={[...DEFAULT_EMOTIONS, custom]}
    contextOptions={["Home", "Work", "My place"]}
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
  expect(button("Clear")).toBeUndefined();
  expect(onStart).not.toHaveBeenCalled();

  await sweepTo({ mood: 6, energy: 5 });
  await sweepTo({ mood: 6, energy: 1 });
  expect(rings().props.levels).toEqual({ mood: 6, energy: 1 });
  expect(onStart).toHaveBeenCalledTimes(1);
  expect(button("Clear")).toBeDefined();
  expect(button("Low 6 · Change mood")).toBeUndefined();

  await press("Next · Feelings");
  expect(rings()).toBeUndefined();
  await press("Tired");
  await press("Anxious");
  expect(mocks.tick).toHaveBeenCalledTimes(2);
  await press("Next · Context");
  expect(button("#Home").props.accessibilityState.selected).toBe(false);
  expect(button("#Work").props.accessibilityState.selected).toBe(false);
  expect(renderer.root.findAll((node) => node.type === "PrivateModal")).toHaveLength(0);
  await press("#My place");
  expect(mocks.tick).toHaveBeenCalledTimes(3);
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
    energy: 1,
    note: "Rest tonight",
    basedOnEntryId: null,
  });
  expect(rings()).toBeDefined();
  expect(button("Clear")).toBeUndefined();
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
  await press("All feelings");
  expect(host("EmotionPicker").props.options).toContainEqual(custom);
  await act(async () => host("EmotionPicker").props.onChange([custom]));
  await act(async () => host("PrivateModal").props.onRequestClose());
  expect(button("My feeling").props.accessibilityState.selected).toBe(true);
  await press("Next · Context");
  await press("#Home");
  await press("Back");
  expect(button("My feeling").props.accessibilityState.selected).toBe(true);
  expect(button("Home · Change context")).toBeDefined();
  await press("Energy 6/10 · Change energy");
  expect(rings().props.levels).toEqual({ mood: 2, energy: 6 });
  await press("Next · Feelings");
  await press("Good 2 · Change mood");
  await sweepTo({ mood: 8, energy: 6 });
  await press("Next · Feelings");
  expect(button("My feeling").props.accessibilityState.selected).toBe(true);
  await press("Next · Context");
  expect(button("#Home").props.accessibilityState.selected).toBe(true);
  await act(async () => {
    expect(mocks.back!()).toBe(true);
  });
  expect(button("My feeling")).toBeDefined();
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
    energy: 6,
  });
});

it("limits feelings to three, supports replacement, and clears without saving", async () => {
  await sweepTo({ mood: 4, energy: 5 });
  await press("Next · Feelings");
  for (const label of ["Happy", "Relaxed", "Tired"]) await press(label);
  expect(button("Anxious").props.disabled).toBe(true);
  await press("Happy");
  expect(button("Anxious").props.disabled).toBe(false);
  await press("Anxious");
  await press("Clear");
  expect(rings().props.levels).toEqual({ mood: 5, energy: 5 });
  expect(button("Clear")).toBeUndefined();
  expect(onKeep).not.toHaveBeenCalled();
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
  await press("Tired");
  await press("Next · Context");
  await press("#Home");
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
  expect(button("#Home")).toBeUndefined();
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
