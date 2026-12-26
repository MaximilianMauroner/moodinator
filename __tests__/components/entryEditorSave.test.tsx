import React, { StrictMode } from "react";
import { act, create, type ReactTestRenderer } from "react-test-renderer";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { MoodEntryFormValues } from "@/components/entry/moodEntryDraft";
import { EditMoodEntryModal } from "@/components/MoodEntryModal";
import type { MoodEntry } from "@db/types";
import { createMockMoodEntry } from "../db/mockClient";

const mocks = vi.hoisted(() => ({
  alert: vi.fn(), appAlert: vi.fn(), support: vi.fn(), success: vi.fn(), getLastEntry: vi.fn(),
}));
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
vi.mock("@/components/ui/AppAlert", () => ({ Alert: { alert: mocks.appAlert }, useModalAlert: () => ({ alert: mocks.alert, alertView: null, hasAlert: false }) }));
vi.mock("@/lib/showCrisisSupportAlert", () => ({ showCrisisSupportAlert: mocks.support }));
vi.mock("@/services/toastService", () => ({ toastService: { success: mocks.success } }));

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
  <EditMoodEntryModal visible={visible} initialMood={5} initialValues={initialValues} currentEntryId={id} emotionOptions={[{ name: "Happy", category: "positive" }]}
    onCreateEmotion={() => null} onCreateContextTag={() => null}
    contextOptions={["Home", "Work"]} fieldConfig={FIELDS} onClose={onClose} onSubmit={onSubmit} />
);
const show = (element: React.ReactElement) => act(async () => {
  if (renderer) renderer.update(element);
  else renderer = create(element);
});
/** Whether the header controls and the fields take no touches and are hidden from screen readers. */
const locked = () => hosts((props) => props.testID === "entry-lockable").map(({ props }) =>
  props.pointerEvents === "none" && props.accessibilityElementsHidden === true
  && props.importantForAccessibility === "no-hide-descendants");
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
  onSubmit.mockReset().mockResolvedValue(undefined);
  for (const mock of [onClose, ...Object.values(mocks)]) mock.mockReset();
});
afterEach(async () => {
  await act(async () => renderer?.unmount());
  renderer = undefined;
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("Copy last entry", () => {
  const last = createMockMoodEntry({ id: 9, mood: 8, note: "copied", contextTags: ["Work"] });

  it.each([["another entry", B, 2], ["the same entry again", A, 1]])("drops a slow copy after opening %s", async (_name, next, id) => {
    const read = deferred<MoodEntry>();
    mocks.getLastEntry.mockReturnValue(read.promise);
    await show(editor(A));
    await press("Copy last entry");
    await show(editor(A, false));
    await show(editor(next, true, id));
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

  // A screen reader can press a control that no longer takes touches.
  it.each(["loaded", "still loading"])("ignores a copy started during a save that fails: %s", async (state) => {
    const read = deferred<MoodEntry>();
    const write = deferred<void>();
    mocks.getLastEntry.mockReturnValue(read.promise);
    onSubmit.mockReturnValueOnce(write.promise);
    await show(editor(A));
    await type("my words");
    await toLastStep();
    await press("Save entry");
    await press("Copy last entry");
    if (state === "loaded") await act(async () => read.resolve(last));
    await act(async () => write.reject(new Error("disk full")));
    await act(async () => read.resolve(last));
    expect(input().props.value).toBe("my words");
  });

  it("copies from the preview, but not while saving", async () => {
    const write = deferred<void>();
    mocks.getLastEntry.mockResolvedValue(last);
    onSubmit.mockReturnValueOnce(write.promise);
    await show(editor(A));
    await type("my words");
    await toLastStep();
    const preview = () => act(async () => byLabel("Copy last entry").props.onLongPress());
    await preview();
    await press("Save entry");
    await press("Use this entry");
    await act(async () => write.reject(new Error("disk full")));
    expect(input().props.value).toBe("my words");
    await preview();
    await press("Use this entry");
    expect(input().props.value).toBe("copied");
  });

  it("drops a slow preview after opening the same entry again", async () => {
    const read = deferred<MoodEntry>();
    mocks.getLastEntry.mockReturnValue(read.promise);
    await show(editor(A));
    await act(async () => { void byLabel("Copy last entry").props.onLongPress(); });
    await show(editor(A, false));
    await show(editor(A));
    await act(async () => read.resolve(last));
    expect(byLabel("Use this entry")).toBeUndefined();
  });

  it("copies once on a double tap, so a second read cannot replace what was typed after it", async () => {
    const second = deferred<MoodEntry>();
    mocks.getLastEntry.mockClear();
    mocks.getLastEntry.mockResolvedValueOnce(last).mockReturnValue(second.promise);
    await show(editor(A));
    await act(async () => {
      const { onPress } = byLabel("Copy last entry").props;
      onPress();
      onPress();
    });
    await type("typed after the copy");
    await act(async () => second.resolve(last));
    expect(input().props.value).toBe("typed after the copy");
    expect(mocks.getLastEntry).toHaveBeenCalledTimes(1);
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
    expect(locked()).toEqual([true, true]);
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
    expect(locked()).toEqual([false, false]);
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

  it("saves once on a double tap", async () => {
    await show(editor(A));
    await toLastStep();
    await act(async () => {
      const { onPress } = byLabel("Save entry").props;
      onPress();
      onPress();
    });
    expect(onSubmit).toHaveBeenCalledTimes(1);
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it("keeps every answer as it was when a control is still activated", async () => {
    const write = deferred<void>();
    onSubmit.mockReturnValueOnce(write.promise);
    await show(editor({ ...A, contextTags: ["Home"] }));
    await toLastStep();
    await press("Save entry");
    const names = ["mood rating 7", "Increase", "emotion-option-Happy", "energy-level-9", "energy-clear", "Context: Work", "Add new"];
    const found = names.map((name) => hosts((props) => typeof props.onPress === "function"
      && [props.accessibilityLabel, props.testID].some((value) => String(value).toLowerCase().includes(name.toLowerCase())))[0]);
    expect(found.map((node, index) => (node ? "" : names[index])).filter(Boolean)).toEqual([]);
    await act(async () => found.forEach((node) => node!.props.onPress()));
    await act(async () => input().props.onChangeText("late key"));
    expect(hosts((props) => props.accessibilityLabel === "Add emotion")).toHaveLength(0);
    await act(async () => write.reject(new Error("disk full")));
    await press("Save entry");
    expect(onSubmit.mock.calls[1]![0]).toEqual(onSubmit.mock.calls[0]![0]);
  });
});

describe("leaving while an entry is saving", () => {
  beforeEach(() => { vi.useFakeTimers(); });
  afterEach(() => { vi.useRealTimers(); });
  const settle = (finish: () => void) => act(async () => { finish(); await vi.advanceTimersByTimeAsync(1000); });
  /** Saves a changed entry, then leaves before the save is done. */
  const saveAndLeave = async (leave: () => Promise<void>, mood = 4) => {
    const write = deferred<void>();
    onSubmit.mockReturnValueOnce(write.promise);
    await show(editor({ ...A, mood }));
    await type("my words");
    await toLastStep();
    await press("Save entry");
    await leave();
    return write;
  };
  const back = () => act(async () => hosts((props) => typeof props.onRequestClose === "function")[0]!.props.onRequestClose());

  it.each([
    ["the X", () => press("Close Edit Entry")], ["the footer", () => press("Close")], ["Back", back],
  ])("closes with %s and does not ask about changes that are being saved", async (_name, leave) => {
    await saveAndLeave(leave);
    expect(onClose).toHaveBeenCalledTimes(1);
    expect(mocks.alert).not.toHaveBeenCalled();
    for (const label of ["Close Edit Entry", "Close"]) expect(byLabel(label).props.disabled).toBeFalsy();
  });

  it("confirms a late save once, without closing anything again", async () => {
    const write = await saveAndLeave(back);
    await show(editor(A, false));
    await settle(write.resolve);
    expect(mocks.success).toHaveBeenCalledExactlyOnceWith("Entry updated");
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it("tells about a late failure", async () => {
    const write = await saveAndLeave(back);
    await show(editor(A, false));
    await settle(() => write.reject(new Error("disk full")));
    expect(mocks.appAlert).toHaveBeenCalledExactlyOnceWith("Save failed", expect.any(String));
    expect(mocks.success).not.toHaveBeenCalled();
  });

  it.each([["works", true], ["fails", false]])("leaves the next editor alone when the late save %s, and tells after it", async (_name, works) => {
    const write = await saveAndLeave(back);
    await show(editor(A, false));
    await show(editor(B, true, 2));
    await type("new words");
    await toLastStep();
    const next = deferred<void>();
    onSubmit.mockReturnValueOnce(next.promise);
    await press("Save entry");
    await settle(() => (works ? write.resolve() : write.reject(new Error("disk full"))));

    expect(onClose).toHaveBeenCalledTimes(1);
    expect(byLabel("Saving")).toBeDefined();
    expect(input().props.value).toBe("new words");
    for (const shown of [mocks.alert, mocks.appAlert, mocks.success]) expect(shown).not.toHaveBeenCalled();

    await settle(next.resolve);
    await show(editor(B, false, 2));
    await settle(() => {});
    expect(mocks.appAlert).toHaveBeenCalledTimes(works ? 0 : 1);
    expect(mocks.success).toHaveBeenCalledTimes(works ? 2 : 1);
  });

  it("still offers support for a severe rating that was saved late", async () => {
    const write = await saveAndLeave(back, 9);
    await show(editor(A, false));
    await settle(write.resolve);
    expect(mocks.support).toHaveBeenCalledTimes(1);
  });

  it("tells about a late failure after the whole screen is gone", async () => {
    const write = await saveAndLeave(async () => {});
    await act(async () => renderer!.unmount());
    renderer = undefined;
    await settle(() => write.reject(new Error("disk full")));
    expect(mocks.appAlert).toHaveBeenCalledTimes(1);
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

  it.each([["With", "contextWith", "Family"], ["Doing", "contextDoing", "Reading"]] as const)(
    "holds at most 50 tags and says so: %s", async (_label, field, other) => {
      const fifty = Array.from({ length: 50 }, (_, index) => `Tag ${index + 1}`);
      const notes = () => hosts((props) => String(props.children).startsWith("An entry can hold 50 tags here."));
      await show(edit({ ...A, [field]: fifty }));
      expect(notes()).toHaveLength(1);
      await press(`Context: ${other}, not selected`);
      expect(mocks.alert).toHaveBeenCalledExactlyOnceWith("50 tags chosen", expect.stringContaining("Remove one"));
      expect(byLabel(`Context: ${other}, not selected`)).toBeDefined();
      await press("Context: Tag 7, selected");
      expect(notes()).toHaveLength(0);
      await press(`Context: ${other}, not selected`);
      expect((await save())[field]).toEqual([...fifty.filter((tag) => tag !== "Tag 7"), other]);
      expect(mocks.alert).toHaveBeenCalledTimes(1);
    });

  it("asks to remove a context tag before a new one is created at 50", async () => {
    const create = vi.fn(() => ({ value: "Gym", created: true }));
    await show(
      <EditMoodEntryModal visible initialMood={5} emotionOptions={[]} contextOptions={[]} fieldConfig={FIELDS}
        initialValues={{ ...A, contextTags: Array.from({ length: 50 }, (_, index) => `Tag ${index + 1}`) }}
        onCreateContextTag={create} onClose={onClose} onSubmit={onSubmit} />,
    );
    await press("Add new context tag");
    expect(mocks.alert).toHaveBeenCalledExactlyOnceWith("50 tags chosen", expect.stringContaining("Remove one"));
    expect(create).not.toHaveBeenCalled();
  });

  it("shows no empty section when a form offers and holds no answers", async () => {
    await show(editor(A));
    expect(hosts((props) => props.children === "With" || props.children === "Doing")).toHaveLength(0);
  });

  it("keeps the chips as they were when one is still activated during a save", async () => {
    const write = deferred<void>();
    onSubmit.mockReturnValueOnce(write.promise);
    await show(edit(entry));
    await toLastStep();
    await press("Save entry");
    await press("Context: Alex, selected");
    await press("Context: Family, not selected");
    await act(async () => write.reject(new Error("disk full")));
    await press("Save entry");
    expect(onSubmit.mock.calls[1]![0]).toEqual(onSubmit.mock.calls[0]![0]);
  });
});
