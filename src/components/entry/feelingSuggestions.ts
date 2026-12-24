import type { Emotion, MoodEntry } from "@db/types";
import { getInterpretedMoodRating } from "@/constants/moodScaleInterpretation";
import { affectPointFromRatings, resolveEmotionPoint } from "../../../domain/emotionMap";

/** Three rows of three tiles. */
export const FEELING_SUGGESTION_COUNT = 9;
/** How many of the newest entries teach the suggestions. */
export const FEELING_HISTORY_LIMIT = 200;

export type FeelingHistoryEntry = Pick<MoodEntry, "mood" | "moodScale" | "energy" | "emotions">;

// Words people reach for first. They lead until someone's own entries say more.
const EVERYDAY = new Set(["happy", "relaxed", "tired", "anxious", "sad", "stressed", "content", "angry"]);
const RARER_WEIGHT = 0.6;
/** Distance on the feelings map, whose axes run from -1 to 1, at which a word stops fitting. */
const MAP_REACH = 0.45;
/** Mood or energy levels apart at which an earlier entry stops counting as similar. */
const LEVEL_REACH = 1.5;
/** An often-chosen word outranks any word that only fits. */
const HABIT_WEIGHT = 1.5;

const closeness = (squaredDistance: number, reach: number) =>
  Math.exp(-squaredDistance / (2 * reach * reach));

/** How often each feeling was chosen in entries like this one, by name. */
function habits(
  history: readonly FeelingHistoryEntry[],
  mood: number,
  energy: number | null,
): Map<string, number> {
  const counts = new Map<string, number>();
  for (const entry of history) {
    if (!entry.emotions.length) continue;
    const moodGap = getInterpretedMoodRating(entry) - mood;
    const energyGap = energy === null || entry.energy === null ? 0 : entry.energy - energy;
    // Energy counts half: the same word often spans several energy levels.
    const similar = closeness(moodGap ** 2 + (energyGap / 2) ** 2, LEVEL_REACH);
    for (const name of new Set(entry.emotions.map((emotion) => emotion.name))) {
      counts.set(name, (counts.get(name) ?? 0) + similar);
    }
  }
  return counts;
}

/**
 * The feelings to offer first for this mood and energy: words that fit the
 * ratings, led by the ones this person chose at similar levels before.
 * Unanswered energy does not count against any word.
 */
export function suggestFeelings(
  options: readonly Emotion[],
  { mood, energy, history = [], count = FEELING_SUGGESTION_COUNT }: {
    mood: number;
    energy: number | null;
    history?: readonly FeelingHistoryEntry[];
    count?: number;
  },
): Emotion[] {
  const me = affectPointFromRatings(mood, energy ?? 5);
  const chosenBefore = habits(history, mood, energy);
  return options
    .map((emotion) => {
      const point = resolveEmotionPoint(emotion);
      const arousalGap = energy === null ? 0 : point.arousal - me.arousal;
      const fit = closeness((point.valence - me.valence) ** 2 + arousalGap ** 2, MAP_REACH);
      const weight = EVERYDAY.has(emotion.name.trim().toLowerCase()) ? 1 : RARER_WEIGHT;
      const habit = 1 - Math.exp(-(chosenBefore.get(emotion.name) ?? 0) / 2);
      return { emotion, score: fit * weight + HABIT_WEIGHT * habit };
    })
    .sort((a, b) => b.score - a.score || a.emotion.name.localeCompare(b.emotion.name))
    .slice(0, count)
    .map(({ emotion }) => emotion);
}

const GROUP_LABELS = { positive: "Positive", neutral: "Neutral", negative: "Negative" } as const;

/**
 * Every feeling, ready to scan: the likely ones first, then the rest by
 * category and name, starting with the category on this mood's side.
 */
export function groupFeelings(
  options: readonly Emotion[],
  ratings: { mood: number; energy: number | null; history?: readonly FeelingHistoryEntry[] },
): { likely: Emotion[]; groups: { label: string; emotions: Emotion[] }[] } {
  const likely = suggestFeelings(options, ratings);
  const shown = new Set(likely.map((emotion) => emotion.name));
  const order = ratings.mood < 5
    ? (["positive", "neutral", "negative"] as const)
    : (["negative", "neutral", "positive"] as const);
  return {
    likely,
    groups: order
      .map((category) => ({
        label: GROUP_LABELS[category],
        emotions: options
          .filter((emotion) => emotion.category === category && !shown.has(emotion.name))
          .sort((a, b) => a.name.localeCompare(b.name)),
      }))
      .filter((group) => group.emotions.length > 0),
  };
}
