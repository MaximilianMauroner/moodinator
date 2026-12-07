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
import type { ContextLine } from "../../../domain/contextPhrases";
import { GATE_MOOD, type RingLevels } from "./thumbRingGeometry";

export type CheckInStage = "mood" | "feelings" | "context";
export type CheckInSheet = "note" | null;
export type CheckInDraft = MoodEntryFormValues;
export type CheckInState =
  | { stage: "mood"; draft: null; sheet: null }
  | { stage: CheckInStage; draft: CheckInDraft; sheet: CheckInSheet };
export type CheckInAction =
  | { type: "levels"; levels: RingLevels }
  | { type: "stage"; stage: CheckInStage }
  | { type: "sheet"; sheet: CheckInSheet }
  /** Adds the feeling, or removes it if it is already chosen. Past the limit, adding does nothing. */
  | { type: "toggleEmotion"; emotion: Emotion }
  | { type: "contextLine"; line: ContextLine; value: string | null }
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
    case "toggleEmotion": {
      const { emotions } = state.draft;
      const chosen = emotions.some((other) => other.name === action.emotion.name);
      if (!chosen && emotions.length >= MAX_CHECK_IN_FEELINGS) return state;
      return {
        ...state,
        draft: {
          ...state.draft,
          emotions: chosen
            ? emotions.filter((other) => other.name !== action.emotion.name)
            : [...emotions, action.emotion],
        },
      };
    }
    case "contextLine":
      return { ...state, draft: withContextLine(state.draft, action.line, action.value) };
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
    contextWith: null,
    contextDoing: null,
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

/**
 * The check-in asks one place, one person and one activity. The place is the
 * entry's single context tag; With and Doing have their own fields.
 */
export function contextLineValue(draft: CheckInDraft, line: ContextLine): string | null {
  if (line === "at") return draft.contextTags[0] ?? null;
  return (line === "with" ? draft.contextWith : draft.contextDoing) ?? null;
}

function withContextLine(
  draft: CheckInDraft,
  line: ContextLine,
  value: string | null,
): CheckInDraft {
  if (line === "at") return { ...draft, contextTags: value === null ? [] : [value] };
  return line === "with" ? { ...draft, contextWith: value } : { ...draft, contextDoing: value };
}
