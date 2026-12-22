import type { SemanticTone } from "@/constants/colors";

/** `sign` is the level whose weather symbol stands for the whole zone. */
type MoodZone = { label: string; tone: SemanticTone; sign: number; levels: readonly number[] };

/** The landmarks above the line. Together they cover every mood level, in order. */
export const MOOD_ZONES: readonly MoodZone[] = [
  { label: "Happy", tone: "sage", sign: 1, levels: [0, 1] },
  { label: "Good", tone: "sage", sign: 2, levels: [2, 3] },
  { label: "Okay", tone: "dusk", sign: 4, levels: [4, 5] },
  { label: "Low", tone: "sand", sign: 6, levels: [6, 7] },
  { label: "Rough", tone: "coral", sign: 8, levels: [8, 9, 10] },
];

export const MOOD_LEVELS = MOOD_ZONES.flatMap((zone) => zone.levels);

export function zoneOf(level: number): MoodZone {
  return MOOD_ZONES.find((zone) => zone.levels.includes(level))!;
}

/** Horizontal middle of a level on a line of this width. */
export function levelCentre(level: number, width: number): number {
  return ((level + 0.5) * width) / MOOD_LEVELS.length;
}

/** The level under a finger, also when it slides past either end. */
export function levelAt(x: number, width: number): number {
  const level = Math.floor((x / width) * MOOD_LEVELS.length);
  return Math.max(0, Math.min(MOOD_LEVELS.length - 1, level));
}
