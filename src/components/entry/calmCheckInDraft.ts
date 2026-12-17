import type { ContextLine } from "../../../domain/contextPhrases";
import type { Emotion } from "@db/types";
import { createMoodOnlyEntryValues, type MoodEntryFormValues } from "./moodEntryDraft";

export type CheckInSheet = "feelings" | "note" | "mood" | null;
export type CheckInDraft = Omit<MoodEntryFormValues, "mood"> & { mood: number | null };
export type CheckInState = {
  draft: CheckInDraft;
  sheet: CheckInSheet;
  details: boolean;
};
export type CheckInAction =
  | { type: "mood"; mood: number }
  | { type: "details" }
  | { type: "sheet"; sheet: CheckInSheet }
  | { type: "emotions"; emotions: Emotion[] }
  | { type: "context"; line: ContextLine; value: string | null }
  | { type: "energy"; energy: number | null }
  | { type: "note"; note: string }
  | { type: "clear" };

export const MAX_CHECK_IN_FEELINGS = 3;
export const EMPTY_CHECK_IN: CheckInState = {
  draft: { ...createMoodOnlyEntryValues(0), mood: null },
  details: false,
  sheet: null,
};

export function checkInReducer(
  state: CheckInState,
  action: CheckInAction,
): CheckInState {
  switch (action.type) {
    case "clear":
      return EMPTY_CHECK_IN;
    case "mood":
      return { ...state, sheet: null, draft: { ...state.draft, mood: action.mood } };
    case "details":
      return { ...state, details: !state.details };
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
    case "context":
      return {
        ...state,
        draft: {
          ...state.draft,
          ...(action.line === "at"
            ? { contextTags: action.value === null ? [] : [action.value] }
            : action.line === "with"
              ? { contextWith: action.value }
              : { contextDoing: action.value }),
        },
      };
    case "energy":
      return { ...state, draft: { ...state.draft, energy: action.energy } };
    case "note":
      return { ...state, draft: { ...state.draft, note: action.note } };
  }
}

export function visibleCheckInFeelings(
  options: readonly Emotion[],
  selected: readonly Emotion[],
): Emotion[] {
  const quickNames = [
    "Happy",
    "Relaxed",
    "Tired",
    "Anxious",
    "Sad",
    "Stressed",
  ];
  const quick = options.filter((emotion) => quickNames.includes(emotion.name));
  const visible = quick.length ? quick : options.slice(0, 6);
  return [
    ...visible,
    ...selected.filter(
      (emotion) => !visible.some((other) => other.name === emotion.name),
    ),
  ];
}
