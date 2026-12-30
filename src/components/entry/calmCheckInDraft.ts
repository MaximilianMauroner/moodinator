import type { ContextLine } from "../../../domain/contextPhrases";
import type { Emotion } from "@db/types";
import { isContextFull } from "./contextLimit";
import { createMoodOnlyEntryValues, type MoodEntryFormValues } from "./moodEntryDraft";

/** The parts of a check-in that take turns in the same place. */
export type CheckInPart = "feelings" | "context";
export type CheckInSheet = "note" | "mood" | null;
/** The note is not here: it changes on every key, so it lives in a NoteDraft. */
export type CheckInDraft = Omit<MoodEntryFormValues, "mood" | "note"> & { mood: number | null };
export type CheckInState = {
  /** Counts the check-ins started here, so a late answer cannot reach the next one. */
  id: number;
  draft: CheckInDraft;
  sheet: CheckInSheet;
  part: CheckInPart;
};
export type CheckInAction =
  | { type: "mood"; mood: number }
  | { type: "part"; part: CheckInPart }
  | { type: "sheet"; sheet: CheckInSheet }
  | { type: "emotions"; emotions: Emotion[] }
  /** Adds or removes one tag of check-in `id`; a line can hold several. */
  | { type: "context"; id: number; line: ContextLine; tag: string; selected: boolean }
  | { type: "energy"; energy: number | null }
  | { type: "clear" };

export const MAX_CHECK_IN_FEELINGS = 3;
const { note: _note, ...EMPTY_VALUES } = createMoodOnlyEntryValues(0);
export const EMPTY_CHECK_IN: CheckInState = {
  id: 0,
  draft: { ...EMPTY_VALUES, mood: null },
  part: "feelings",
  sheet: null,
};

const CONTEXT_FIELDS = { at: "contextTags", with: "contextWith", doing: "contextDoing" } as const;

export function checkInReducer(
  state: CheckInState,
  action: CheckInAction,
): CheckInState {
  switch (action.type) {
    case "clear":
      return { ...EMPTY_CHECK_IN, id: state.id + 1 };
    case "mood":
      return { ...state, sheet: null, draft: { ...state.draft, mood: action.mood } };
    case "part":
      return { ...state, part: action.part };
    case "sheet":
      return { ...state, sheet: action.sheet };
    case "emotions":
      return {
        ...state,
        draft: {
          ...state.draft,
          emotions: action.emotions
            .filter(
              (emotion, index, all) =>
                all.findIndex((other) => other.name === emotion.name) === index,
            )
            .slice(0, MAX_CHECK_IN_FEELINGS),
        },
      };
    case "context": {
      // Storing a new option takes a moment; this check-in may be saved or cleared by then.
      if (action.id !== state.id) return state;
      const field = CONTEXT_FIELDS[action.line];
      const others = (state.draft[field] ?? []).filter((tag) => tag !== action.tag);
      if (action.selected && isContextFull(others)) return state;
      return {
        ...state,
        draft: { ...state.draft, [field]: action.selected ? [...others, action.tag] : others },
      };
    }
    case "energy":
      return { ...state, draft: { ...state.draft, energy: action.energy } };
  }
}
