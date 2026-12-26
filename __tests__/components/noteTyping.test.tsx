import { componentsRenderedBy } from "../helpers/renderedComponents";
import React from "react";
import { act, create, type ReactTestRenderer } from "react-test-renderer";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { DEFAULT_EMOTIONS } from "@/lib/entrySettings";
import type { MoodEntryFormValues } from "@/components/entry/moodEntryDraft";
import { CalmCheckIn } from "@/components/entry/CalmCheckIn";
import { EditMoodEntryModal } from "@/components/MoodEntryModal";
import { NavigatorHiddenProvider } from "@/components/ui/PrivateModal";
import { createMockMoodEntry } from "../db/mockClient";

const mocks = vi.hoisted(() => ({ alert: vi.fn() }));
vi.mock("react-native", async () => {
  const { createElement } = await import("react");
  return {
    // The native window drops its content while it is hidden, as behind App Lock.
    Modal: (props: { visible?: boolean }) => (props.visible === false ? null : createElement("Modal", props)),
    KeyboardAvoidingView: "KeyboardAvoidingView", View: "View", Text: "Text", Pressable: "Pressable",
    TextInput: "TextInput", ScrollView: "ScrollView",
    Keyboard: { dismiss: vi.fn(), addListener: () => ({ remove: vi.fn() }) },
    BackHandler: { addEventListener: () => ({ remove: vi.fn() }) },
    StyleSheet: { create: (styles: unknown) => styles, absoluteFill: {} },
    useWindowDimensions: () => ({ width: 390, height: 844 }),
    Platform: { OS: "android", Version: 35, select: (values: Record<string, unknown>) => values.android ?? values.default },
  };
});
vi.mock("react-native-gesture-handler", () => {
  const pan: Record<string, unknown> = {};
  for (const step of ["runOnJS", "activeOffsetX", "failOffsetY", "onUpdate", "onEnd", "onFinalize"]) pan[step] = () => pan;
  return { GestureDetector: "GestureDetector", Gesture: { Pan: () => pan } };
});
vi.mock("react-native-reanimated", async () => {
  const { useRef } = await import("react");
  const transition = { duration: () => undefined };
  return {
    default: { View: "AnimatedView", Text: "AnimatedText" },
    useSharedValue: (value: number) => useRef({ value }).current,
    useAnimatedStyle: (style: () => unknown) => style(),
    withSpring: (value: number) => value,
    withTiming: (value: number) => value,
    withSequence: (...values: number[]) => values.at(-1),
    FadeIn: transition, FadeInDown: transition, FadeOut: transition,
  };
});
vi.mock("react-native-pager-view", () => ({ default: "PagerView" }));
vi.mock("react-native-safe-area-context", () => ({ useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }) }));
vi.mock("@react-navigation/elements", () => ({ PlatformPressable: "Pressable" }));
vi.mock("@expo/vector-icons/Ionicons", () => ({ default: "Ionicons" }));
vi.mock("expo-router", () => ({ useFocusEffect: React.useEffect }));
vi.mock("@/lib/haptics", () => ({ haptics: { tick: vi.fn(), tap: vi.fn(), commit: vi.fn(), reject: vi.fn() } }));
vi.mock("@/hooks/useColorScheme", () => ({ useColorScheme: () => "light" }));
vi.mock("@/hooks/useReducedMotion", () => ({ useReducedMotion: () => true }));
vi.mock("@/components/entry", () => ({ SameAsYesterdayButton: "CopyLastEntry" }));
vi.mock("@/components/ui/AppAlert", () => ({ useModalAlert: () => ({ alert: mocks.alert, alertView: null, hasAlert: false }) }));
vi.mock("@/lib/showCrisisSupportAlert", () => ({ showCrisisSupportAlert: vi.fn() }));
vi.mock("@/services/toastService", () => ({ toastService: { success: vi.fn() } }));

const FIELDS = { emotions: true, context: true, energy: true, notes: true };
let renderer: ReactTestRenderer;
const hosts = (match: (props: Record<string, unknown>) => boolean) =>
  renderer.root.findAll((node) => typeof node.type === "string" && match(node.props));
const byId = (testID: string) => hosts((props) => props.testID === testID)[0]!;
const byLabel = (label: string) => hosts((props) => props.accessibilityLabel === label)[0]!;
const press = (label: string) => act(async () => { byLabel(label).props.onPress(); });
const show = (element: React.ReactElement) => act(async () => {
  if (renderer) renderer.update(element);
  else renderer = create(element);
});

beforeEach(() => {
  Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });
  vi.stubGlobal("requestAnimationFrame", (callback: FrameRequestCallback) => { callback(0); return 0; });
});
afterEach(async () => {
  await act(async () => renderer.unmount());
  renderer = undefined as unknown as ReactTestRenderer;
  vi.unstubAllGlobals();
});

describe("check-in note", () => {
  const onKeep = vi.fn<(values: MoodEntryFormValues, onKept: () => void) => Promise<void>>();
  const Landscape = () => null;
  const checkIn = (locked = false) => (
    <NavigatorHiddenProvider value={locked}>
      <CalmCheckIn fieldConfig={FIELDS} emotionOptions={DEFAULT_EMOTIONS} contextOptions={["Home"]}
        contextWithOptions={["Family"]} contextDoingOptions={["Reading"]} onKeep={onKeep} landscape={() => <Landscape />} />
    </NavigatorHiddenProvider>
  );
  const input = () => byId("check-in-note-input");
  const type = (text: string) => act(async () => input().props.onChangeText(text));
  const openNote = async () => {
    const mood = hosts((props) => String(props.accessibilityLabel).startsWith("Mood Rating 4 of 10,"))[0]!;
    await act(async () => mood.props.onPress());
    await press("Add details");
    await press("Add a note (optional)");
  };

  beforeEach(async () => {
    onKeep.mockImplementation(async (_values, onKept) => onKept());
    await show(checkIn());
    await openNote();
  });

  it("renders only the field and the preview behind it on each key", async () => {
    await type("a");
    expect(await componentsRenderedBy(() => type("ab"))).toEqual(["NoteField", "NoteTrigger"]);
    expect(input().props.value).toBe("ab");
    // An outer space changes neither the preview nor the saved note.
    expect(await componentsRenderedBy(() => type("ab "))).toEqual(["NoteField"]);
  });

  it("saves the last key when Save follows in the same moment", async () => {
    await type("Rest tonigh");
    await act(async () => {
      input().props.onChangeText("Rest tonight");
      byId("check-in-keep").props.onPress();
    });
    expect(onKeep.mock.calls[0]![0].note).toBe("Rest tonight");
  });

  it("offers Clear note only while there is text", async () => {
    expect(byLabel("Clear note")).toBeUndefined();
    await type("   ");
    expect(byLabel("Clear note")).toBeUndefined();
    await type("Rest");
    await press("Clear note");
    expect(input().props.value).toBe("");
    expect(byLabel("Clear note")).toBeUndefined();
  });

  it("keeps the note through App Lock, closing the sheet, and a failed save", async () => {
    await type("Private draft");
    await show(checkIn(true));
    expect(input()).toBeUndefined();
    await show(checkIn());
    expect(input().props.value).toBe("Private draft");
    await press("Done with note");
    onKeep.mockImplementationOnce(async () => {});
    await press("Save check-in");
    await press("Edit note");
    expect(input().props.value).toBe("Private draft");
  });

  it.each(["Clear", "Save check-in"])("starts the next check-in with an empty note after %s", async (action) => {
    await type("Old note");
    await press("Done with note");
    await press(action);
    await openNote();
    expect(input().props.value).toBe("");
  });
});

describe("edit sheet note", () => {
  const onClose = vi.fn();
  const onSubmit = vi.fn<(values: MoodEntryFormValues) => Promise<void>>();
  const onCreateContextTag = vi.fn((name: string) => ({ value: name, created: true }));
  const initialValues = { mood: 4, energy: 5, note: "before" };
  const input = () => byId("entry-notes");
  const type = (text: string) => act(async () => input().props.onChangeText(text));
  const badge = () => hosts((props) => props.children === "Added").length;

  beforeEach(async () => {
    onSubmit.mockResolvedValue(undefined);
    await show(
      <EditMoodEntryModal visible initialMood={4} initialValues={initialValues} emotionOptions={DEFAULT_EMOTIONS}
        contextOptions={["Home", "Work"]} fieldConfig={FIELDS} onClose={onClose} onSubmit={onSubmit}
        onCreateContextTag={onCreateContextTag} />,
    );
  });

  it("renders only the field on each key", async () => {
    expect(await componentsRenderedBy(() => type("before,"))).toEqual(["NotesInput"]);
    expect(input().props.value).toBe("before,");
  });

  it("saves the last key when Save follows in the same moment", async () => {
    await press("Next step");
    await press("Next step");
    await act(async () => {
      input().props.onChangeText("the last key");
      byLabel("Save entry").props.onPress();
    });
    expect(onSubmit).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ note: "the last key" }));
  });

  it("asks before discarding a changed note, but not once the change is undone", async () => {
    await type("changed");
    await press("Close Edit Entry");
    expect(mocks.alert).toHaveBeenCalledExactlyOnceWith("Discard changes?", expect.any(String), expect.any(Array));
    expect(onClose).not.toHaveBeenCalled();
    await type("before");
    await press("Close Edit Entry");
    expect(mocks.alert).toHaveBeenCalledTimes(1);
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it("shows the Added badge only while there is text", async () => {
    expect(badge()).toBe(1);
    await type("  ");
    expect(badge()).toBe(0);
    await type("x");
    expect(badge()).toBe(1);
  });

  it("replaces typed text with the copied note and keeps typing from there", async () => {
    await type("typed");
    const copy = renderer.root.findAll((node) => (node.type as unknown) === "CopyLastEntry")[0]!;
    await act(async () => copy.props.onCopy(createMockMoodEntry({ mood: 4, note: "copied" })));
    expect(input().props.value).toBe("copied");
    await type("copied!");
    expect(input().props.value).toBe("copied!");
  });

  it("keeps the note while a new context tag is added", async () => {
    await type("typed");
    await press("Add new context tag");
    const name = hosts((props) => props.onChangeText !== undefined && props.testID !== "entry-notes")[0]!;
    await act(async () => name.props.onChangeText("Garden"));
    await press("Add context tag");
    expect(onCreateContextTag).toHaveBeenCalledExactlyOnceWith("Garden");
    expect(input().props.value).toBe("typed");
  });
});
