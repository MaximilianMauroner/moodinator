import type { SemanticTone } from "@/constants/colors";

/** `sign` is the level whose weather symbol stands for the whole zone. */
type MoodZone = { label: string; tone: SemanticTone; sign: number; levels: readonly number[] };

/**
 * The landmarks above the line, from rough on the left to happy on the right,
 * the same way the energy scale below it rises. Together they cover every
 * mood level.
 */
export const MOOD_ZONES: readonly MoodZone[] = [
  { label: "Rough", tone: "coral", sign: 8, levels: [10, 9, 8] },
  { label: "Low", tone: "sand", sign: 6, levels: [7, 6] },
  { label: "Okay", tone: "dusk", sign: 4, levels: [5, 4] },
  { label: "Good", tone: "sage", sign: 2, levels: [3, 2] },
  { label: "Happy", tone: "sage", sign: 1, levels: [1, 0] },
];

/** Every level in the order it stands on the line. */
export const MOOD_LEVELS = MOOD_ZONES.flatMap((zone) => zone.levels);

export function zoneOf(level: number): MoodZone {
  return MOOD_ZONES.find((zone) => zone.levels.includes(level))!;
}

/** Horizontal middle of a level on a line of this width. */
export function levelCentre(level: number, width: number): number {
  return ((MOOD_LEVELS.indexOf(level) + 0.5) * width) / MOOD_LEVELS.length;
}

/** The level under a finger, also when it slides past either end. */
export function levelAt(x: number, width: number): number {
  const index = Math.floor((x / width) * MOOD_LEVELS.length);
  return MOOD_LEVELS[Math.max(0, Math.min(MOOD_LEVELS.length - 1, index))]!;
}
