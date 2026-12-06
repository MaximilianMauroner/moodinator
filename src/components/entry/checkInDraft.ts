import type { Emotion, MoodEntry } from "@db/types";
import {
  clampMoodRating,
  getInterpretedMoodRating,
  getNeutralMoodRating,
} from "@/constants/moodScaleInterpretation";
import {
  DEFAULT_MOOD_ENTRY_ENERGY,
  type MoodEntryFieldConfig,
  type MoodEntryFormValues,
} from "./moodEntryDraft";
import { GATE_MOOD, type RingLevels } from "./thumbRings";

export type CheckInStage = "mood" | "feelings" | "context";
export type CheckInSheet = "feelings" | "note" | null;
export type CheckInDraft = MoodEntryFormValues;
export type CheckInState =
  | { stage: "mood"; draft: null; sheet: null }
  | { stage: CheckInStage; draft: CheckInDraft; sheet: CheckInSheet };
export type CheckInAction =
  | { type: "levels"; levels: RingLevels }
  | { type: "stage"; stage: CheckInStage }
  | { type: "sheet"; sheet: CheckInSheet }
  | { type: "emotions"; emotions: Emotion[] }
  | { type: "context"; context: string }
  | { type: "note"; note: string }
  | { type: "clear" };

export const MAX_CHECK_IN_FEELINGS = 3;
export const EMPTY_CHECK_IN: CheckInState = {
  stage: "mood",
  draft: null,
  sheet: null,
};

export function checkInReducer(
  state: CheckInState,
  action: CheckInAction,
): CheckInState {
  if (action.type === "clear") return EMPTY_CHECK_IN;
  if (action.type === "levels") {
    return {
      stage: state.stage,
      sheet: state.sheet,
      draft: withLevels(state.draft, action.levels),
    };
  }
  if (!state.draft) return state;
  switch (action.type) {
    case "stage":
      return { ...state, stage: action.stage, sheet: null };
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
          contextTags: state.draft.contextTags.includes(action.context)
            ? state.draft.contextTags.filter((tag) => tag !== action.context)
            : [...state.draft.contextTags, action.context],
        },
      };
    case "note":
      return { ...state, draft: { ...state.draft, note: action.note } };
  }
}

/** The draft with these ring levels. With no draft yet, this is the start of one. */
export function withLevels(
  draft: CheckInDraft | null,
  levels: RingLevels,
): CheckInDraft {
  return {
    emotions: [],
    contextTags: [],
    note: "",
    basedOnEntryId: null,
    ...draft,
    ...levels,
  };
}

/**
 * Where the rings rest before a check-in starts: at the newest entry, or at
 * the middle of both scales when there is none. Crisis and Emergency are never
 * preselected, so they always take the hold on the mood ring.
 */
export function checkInStartLevels(
  last: Pick<MoodEntry, "mood" | "moodScale" | "energy"> | null | undefined,
): RingLevels {
  if (!last) {
    return { mood: getNeutralMoodRating(), energy: DEFAULT_MOOD_ENTRY_ENERGY };
  }
  return {
    mood: Math.min(GATE_MOOD, clampMoodRating(getInterpretedMoodRating(last))),
    energy: last.energy ?? DEFAULT_MOOD_ENTRY_ENERGY,
  };
}

const STAGE_ORDER: readonly CheckInStage[] = ["mood", "feelings", "context"];

/** The stages these fields ask for, in order. Mood and energy share the first. */
export function checkInStages(fields: MoodEntryFieldConfig): CheckInStage[] {
  return STAGE_ORDER.filter(
    (stage) =>
      stage === "mood" ||
      (stage === "feelings" ? fields.emotions : fields.context || fields.notes),
  );
}

/** A stage whose fields were turned off gives way to the next one, or to the last one left. */
export function visibleCheckInStage(
  stage: CheckInStage,
  stages: readonly CheckInStage[],
): CheckInStage {
  if (stages.includes(stage)) return stage;
  return (
    stages.find((other) => STAGE_ORDER.indexOf(other) > STAGE_ORDER.indexOf(stage)) ??
    stages[stages.length - 1]!
  );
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
