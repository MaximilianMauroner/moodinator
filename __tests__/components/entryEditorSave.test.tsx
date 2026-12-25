import React, { StrictMode } from "react";
import { act, create, type ReactTestRenderer } from "react-test-renderer";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { MoodEntryFormValues } from "@/components/entry/moodEntryDraft";
import { EditMoodEntryModal } from "@/components/MoodEntryModal";
import type { MoodEntry } from "@db/types";
import { createMockMoodEntry } from "../db/mockClient";

const mocks = vi.hoisted(() => ({ alert: vi.fn(), getLastEntry: vi.fn() }));
vi.mock("react-native", async () => {
  const { createElement } = await import("react");
  return {
    Modal: (props: { visible?: boolean }) => (props.visible === false ? null : createElement("Modal", props)),
    ActivityIndicator: "ActivityIndicator", View: "View", Text: "Text", Pressable: "Pressable",
    TextInput: "TextInput", ScrollView: "ScrollView", KeyboardAvoidingView: "KeyboardAvoidingView",
    Keyboard: { dismiss: vi.fn(), addListener: () => ({ remove: vi.fn() }) },
    StyleSheet: { create: (styles: unknown) => styles, absoluteFill: {} },
    useWindowDimensions: () => ({ width: 390, height: 844 }),
    Platform: { OS: "android", Version: 35, select: (values: Record<string, unknown>) => values.android ?? values.default },
  };
});
vi.mock("react-native-reanimated", async () => {
  const { useRef } = await import("react");
  const transition = { duration: () => undefined };
  return {
    default: { View: "AnimatedView", Text: "AnimatedText" },
    Easing: { out: (value: unknown) => value, in: (value: unknown) => value, cubic: "cubic" },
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
vi.mock("@expo/vector-icons", () => ({ Ionicons: "Ionicons" }));
vi.mock("@expo/vector-icons/Ionicons", () => ({ default: "Ionicons" }));
vi.mock("@/lib/haptics", () => ({ haptics: { tick: vi.fn(), tap: vi.fn(), commit: vi.fn(), reject: vi.fn() } }));
vi.mock("@/hooks/useColorScheme", () => ({ useColorScheme: () => "light" }));
vi.mock("@/hooks/useReducedMotion", () => ({ useReducedMotion: () => true }));
vi.mock("@/components/entry", async () => await import("@/components/entry/SameAsYesterdayButton"));
vi.mock("@/services/moodService", () => ({ moodService: { getLastEntry: mocks.getLastEntry } }));
vi.mock("@/components/ui/AppAlert", () => ({ useModalAlert: () => ({ alert: mocks.alert, alertView: null, hasAlert: false }) }));
vi.mock("@/lib/showCrisisSupportAlert", () => ({ showCrisisSupportAlert: vi.fn() }));
vi.mock("@/services/toastService", () => ({ toastService: { success: vi.fn() } }));

const FIELDS = { emotions: true, context: true, energy: true, notes: true };
const A = { mood: 4, energy: 5, note: "entry A" };
const B = { mood: 2, energy: 7, note: "entry B", contextTags: ["Home"], basedOnEntryId: null };
const onClose = vi.fn();
const onSubmit = vi.fn<(values: MoodEntryFormValues) => Promise<void>>();

let renderer: ReactTestRenderer | undefined;
const hosts = (match: (props: Record<string, unknown>) => boolean) =>
  renderer!.root.findAll((node) => typeof node.type === "string" && match(node.props));
const byLabel = (label: string) => hosts((props) => props.accessibilityLabel === label)[0]!;
const press = (label: string) => act(async () => { byLabel(label).props.onPress(); });
const input = () => hosts((props) => props.testID === "entry-notes")[0]!;
const type = (text: string) => act(async () => input().props.onChangeText(text));
const editor = (initialValues: Partial<MoodEntryFormValues>, visible = true, id = 1) => (
  <EditMoodEntryModal visible={visible} initialMood={5} initialValues={initialValues} currentEntryId={id} emotionOptions={[]}
    contextOptions={["Home", "Work"]} fieldConfig={FIELDS} onClose={onClose} onSubmit={onSubmit} />
);
const show = (element: React.ReactElement) => act(async () => {
  if (renderer) renderer.update(element);
  else renderer = create(element);
});
const toLastStep = async () => {
  await press("Next step");
  await press("Next step");
};
function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (error: Error) => void;
  const promise = new Promise<T>((yes, no) => { resolve = yes; reject = no; });
  return { promise, resolve, reject };
}

beforeEach(() => {
  Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });
  vi.stubGlobal("requestAnimationFrame", (callback: FrameRequestCallback) => { callback(0); return 0; });
  vi.spyOn(console, "error").mockImplementation(() => {});
  onSubmit.mockResolvedValue(undefined);
});
afterEach(async () => {
  await act(async () => renderer?.unmount());
  renderer = undefined;
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("Copy last entry", () => {
  const last = createMockMoodEntry({ id: 9, mood: 8, note: "copied", contextTags: ["Work"] });

  it.each([["another entry", B], ["the same entry again", A]])("drops a slow copy after opening %s", async (_name, next) => {
    const read = deferred<MoodEntry>();
    mocks.getLastEntry.mockReturnValue(read.promise);
    await show(editor(A));
    await press("Copy last entry");
    await show(editor(A, false));
    await show(editor(next, true, 2));
    await act(async () => read.resolve(last));
    await toLastStep();
    await press("Save entry");
    expect(onSubmit).toHaveBeenCalledExactlyOnceWith(expect.objectContaining(next));
  });

  it("does not replace the text of a failed save with a copy that was still loading", async () => {
    const read = deferred<MoodEntry>();
    const write = deferred<void>();
    mocks.getLastEntry.mockReturnValue(read.promise);
    onSubmit.mockReturnValueOnce(write.promise);
    await show(editor(A));
    await type("my words");
    await toLastStep();
    await press("Copy last entry");
    await press("Save entry");
    await act(async () => read.resolve(last));
    await act(async () => write.reject(new Error("disk full")));
    expect(input().props.value).toBe("my words");
    // Copying works again once the form is back.
    await press("Copy last entry");
    expect(input().props.value).toBe("copied");
  });
});

describe("while an entry is saving", () => {
  it("takes no more input, then closes once the last key is saved", async () => {
    const write = deferred<void>();
    onSubmit.mockReturnValueOnce(write.promise);
    await show(editor(A));
    await toLastStep();
    await act(async () => {
      input().props.onChangeText("the last key");
      byLabel("Save entry").props.onPress();
    });
    expect(onSubmit.mock.calls[0]![0].note).toBe("the last key");
    expect(input().props.editable).toBe(false);
    // Moods, tags, energy and closing would be lost or misleading as well.
    expect(hosts((props) => props.testID === "entry-sheet")[0]!.props.pointerEvents).toBe("none");
    expect(byLabel("Close Edit Entry").props.disabled).toBe(true);
    await act(async () => write.resolve());
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it("lets the text be edited and saved again after a failure", async () => {
    const write = deferred<void>();
    onSubmit.mockReturnValueOnce(write.promise);
    await show(editor(A));
    await type("first try");
    await toLastStep();
    await press("Save entry");
    expect(input().props.editable).toBe(false);
    await act(async () => write.reject(new Error("disk full")));
    expect(onClose).not.toHaveBeenCalled();
    expect(input().props).toMatchObject({ editable: true, value: "first try" });
    expect(hosts((props) => props.testID === "entry-sheet")[0]!.props.pointerEvents).toBe("auto");
    await type("first try, and more");
    await press("Save entry");
    expect(onSubmit.mock.calls[1]![0].note).toBe("first try, and more");
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it("offers Save again after a failure under Strict Mode, which runs mount effects twice", async () => {
    onSubmit.mockRejectedValueOnce(new Error("disk full"));
    await show(<StrictMode>{editor(A)}</StrictMode>);
    await toLastStep();
    await press("Save entry");
    expect(byLabel("Saving")).toBeUndefined();
    await press("Save entry");
    expect(onSubmit).toHaveBeenCalledTimes(2);
  });
});

describe("where, with whom and doing what", () => {
  const entry = { ...A, contextTags: ["OldPlace"], contextWith: ["Alex"], contextDoing: ["Working", "Reading"] };
  const edit = (initialValues: Partial<MoodEntryFormValues>) => (
    <EditMoodEntryModal visible initialMood={5} initialValues={initialValues} emotionOptions={[]} contextOptions={["Home"]}
      contextWithOptions={["Family"]} contextDoingOptions={["Reading"]} fieldConfig={FIELDS} onClose={onClose} onSubmit={onSubmit} />
  );
  const save = async () => {
    await toLastStep();
    await press("Save entry");
    return onSubmit.mock.calls[0]![0];
  };

  it("removes answers from a saved entry, also ones settings no longer offer", async () => {
    await show(edit(entry));
    for (const label of ["OldPlace", "Alex", "Working", "Reading"]) await press(`Context: ${label}, selected`);
    // A chip stays after it is turned off, so a slip can be undone.
    expect(byLabel("Context: Alex, not selected")).toBeDefined();
    expect(await save()).toMatchObject({ contextTags: [], contextWith: [], contextDoing: [] });
  });

  it("adds answers and leaves the others as they were", async () => {
    await show(edit(entry));
    await press("Context: Family, not selected");
    expect(await save()).toMatchObject({
      contextTags: ["OldPlace"], contextWith: ["Alex", "Family"], contextDoing: ["Working", "Reading"],
    });
  });

  it("shows no empty section when a form offers and holds no answers", async () => {
    await show(editor(A));
    expect(hosts((props) => props.children === "With" || props.children === "Doing")).toHaveLength(0);
  });
});
