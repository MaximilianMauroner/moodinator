import React from "react";
import { act, create, type ReactTestRenderer } from "react-test-renderer";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { checkInReducer, EMPTY_CHECK_IN } from "@/components/entry/calmCheckInDraft";
import { CheckInContextChips } from "@/components/entry/CheckInContextChips";
import { haptics } from "@/lib/haptics";
import { sanitizeContextChoices } from "@db/moods/serialization";

vi.mock("react-native", () => ({
  View: "View", Text: "Text", Pressable: "Pressable", TextInput: "TextInput",
  Platform: { select: (values: Record<string, unknown>) => values.default },
}));
vi.mock("@/lib/haptics", () => ({ haptics: { tick: vi.fn() } }));
vi.mock("@expo/vector-icons/Ionicons", () => ({ default: "Ionicons" }));
vi.mock("@/hooks/useColorScheme", () => ({ useColorScheme: () => "light" }));

const mocks = vi.hoisted(() => ({ alert: vi.fn() }));
vi.mock("@/components/ui/AppAlert", () => ({ Alert: { alert: mocks.alert } }));

const OPTIONS = { at: ["Home", "Work"], with: ["Partner"], doing: [] };
let renderer: ReactTestRenderer;
afterEach(() => act(() => renderer.unmount()));

async function render(
  values = { at: [], with: [], doing: [] } as Record<"at" | "with" | "doing", string[]>,
  onAdd?: (line: "at" | "with" | "doing", name: string) => Promise<string | null>,
) {
  const onChange = vi.fn();
  await act(async () => {
    renderer = create(<CheckInContextChips options={OPTIONS} values={values} onChange={onChange} onAdd={onAdd} />);
  });
  const chip = (label: string) =>
    renderer.root.find((node) => node.type === ("Pressable" as never) && node.props.accessibilityLabel === label);
  return { onChange, chip };
}

it("picks any number of chips per line and removes one on a second tap", async () => {
  const { onChange, chip } = await render({ at: ["Home"], with: [], doing: [] });
  expect(chip("Home").props.accessibilityState.selected).toBe(true);
  expect(chip("Work").props.accessibilityState.selected).toBe(false);
  await act(async () => chip("Work").props.onPress());
  expect(onChange).toHaveBeenLastCalledWith("at", "Work", true);
  await act(async () => chip("Home").props.onPress());
  expect(onChange).toHaveBeenLastCalledWith("at", "Home", false);
  await act(async () => chip("Partner").props.onPress());
  expect(onChange).toHaveBeenLastCalledWith("with", "Partner", true);
});

it("keeps a saved tag that settings no longer offer and hides empty lines", async () => {
  const { chip } = await render({ at: ["Library", "Home"], with: [], doing: [] });
  expect(chip("Library").props.accessibilityState.selected).toBe(true);
  expect(chip("Home").props.accessibilityState.selected).toBe(true);
  expect(renderer.root.findAll((node) => node.props.testID === "context-chips-doing")).toHaveLength(0);
});

it("adds a new option to a line and selects the stored tag", async () => {
  const onAdd = vi.fn(async (_line: string, name: string) => (name === "home" ? "Home" : name));
  const { onChange } = await render(undefined, onAdd);
  const byId = (id: string) => renderer.root.find((node) => node.props.testID === id);
  await act(async () => byId("context-add-with").props.onPress());
  await act(async () => byId("context-add-input-with").props.onChangeText("  Kids "));
  await act(async () => byId("context-add-input-with").props.onSubmitEditing());
  expect(onAdd).toHaveBeenLastCalledWith("with", "Kids");
  expect(onChange).toHaveBeenLastCalledWith("with", "Kids", true);
  expect(renderer.root.findAll((node) => node.props.testID === "context-add-input-with")).toHaveLength(0);

  // An existing tag in other casing selects the stored one.
  await act(async () => byId("context-add-at").props.onPress());
  await act(async () => byId("context-add-input-at").props.onChangeText("home"));
  await act(async () => byId("context-add-input-at").props.onSubmitEditing());
  expect(onChange).toHaveBeenLastCalledWith("at", "Home", true);

  // Blank input or leaving the field adds nothing.
  onAdd.mockClear();
  await act(async () => byId("context-add-doing").props.onPress());
  await act(async () => byId("context-add-input-doing").props.onSubmitEditing());
  await act(async () => byId("context-add-at").props.onPress());
  await act(async () => byId("context-add-input-at").props.onChangeText("Gym"));
  await act(async () => byId("context-add-input-at").props.onBlur());
  expect(onAdd).not.toHaveBeenCalled();
});

it("offers no Add chip without an add handler", async () => {
  await render();
  expect(renderer.root.findAll((node) => node.props.testID === "context-add-at")).toHaveLength(0);
});

it("keeps the typed name open for a retry when saving fails", async () => {
  const onAdd = vi.fn(async () => { throw new Error("disk full"); });
  const { onChange } = await render(undefined, onAdd);
  const byId = (id: string) => renderer.root.find((node) => node.props.testID === id);
  await act(async () => byId("context-add-doing").props.onPress());
  await act(async () => byId("context-add-input-doing").props.onChangeText("Reading"));
  await act(async () => byId("context-add-input-doing").props.onSubmitEditing());
  expect(onChange).not.toHaveBeenCalled();
  expect(byId("context-add-input-doing").props.value).toBe("Reading");
});

describe("at 50 tags in a line", () => {
  const fifty = Array.from({ length: 50 }, (_, index) => `Person ${index + 1}`);
  const byId = (id: string) => renderer.root.find((node) => node.props.testID === id);
  const notes = () => renderer.root.findAll((node) => node.type === ("Text" as never)
    && String(node.props.children).startsWith("An entry can hold 50 tags here."));
  beforeEach(() => {
    mocks.alert.mockReset();
    haptics.reject = vi.fn();
  });

  it("says so, adds no other tag, and still lets one go", async () => {
    const onAdd = vi.fn(async (_line: string, name: string) => name);
    const { onChange, chip } = await render({ at: [], with: fifty, doing: [] }, onAdd);
    expect(notes()).toHaveLength(1);
    await act(async () => chip("Partner").props.onPress());
    expect(onChange).not.toHaveBeenCalled();
    expect(mocks.alert).toHaveBeenLastCalledWith("50 tags chosen", expect.stringContaining("Remove one"));
    await act(async () => byId("context-add-with").props.onPress());
    expect(mocks.alert).toHaveBeenCalledTimes(2);
    expect(renderer.root.findAll((node) => node.props.testID === "context-add-input-with")).toHaveLength(0);
    expect(onAdd).not.toHaveBeenCalled();
    await act(async () => chip("Person 7").props.onPress());
    expect(onChange).toHaveBeenLastCalledWith("with", "Person 7", false);
    // The other lines have their own count.
    await act(async () => chip("Home").props.onPress());
    expect(onChange).toHaveBeenLastCalledWith("at", "Home", true);
  });

  it("says nothing at 49", async () => {
    const { onChange, chip } = await render({ at: [], with: fifty.slice(1), doing: [] });
    expect(notes()).toHaveLength(0);
    await act(async () => chip("Partner").props.onPress());
    expect(onChange).toHaveBeenLastCalledWith("with", "Partner", true);
    expect(mocks.alert).not.toHaveBeenCalled();
  });

  it.each([["with", "contextWith"], ["doing", "contextDoing"]] as const)(
    "never holds more than the entry can store: %s", (line, field) => {
      let state = EMPTY_CHECK_IN;
      const change = (tag: string, selected: boolean) => {
        // #247 also gives each action the id of its check-in.
        const action = { type: "context" as const, id: 0, line, tag, selected };
        state = checkInReducer(state, action);
      };
      for (const tag of [...fifty, "One more"]) change(tag, true);
      expect(state.draft[field]).toEqual(fifty);
      change("Person 7", false);
      change("One more", true);
      expect(state.draft[field]).toHaveLength(50);
      expect(sanitizeContextChoices(state.draft[field])).toEqual(state.draft[field]);
    });
});
