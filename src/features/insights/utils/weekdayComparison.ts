import { getEntryLocalWeekday } from "@/lib/entryTimezone";
import type { MoodEntry } from "@db/types";
import {
  compareMoodChange,
  getInterpretedMoodRating,
  sortMoodRatingsBestFirst,
  type MoodChangeQuality,
} from "@/constants/moodScaleInterpretation";
import {
  addToGroup,
  emptyGroup,
  mergeGroups,
  type GroupStats,
} from "./statistics";

/** Weekday names indexed like `Date.getDay()`: 0 is Sunday. */
export const WEEKDAY_NAMES = [
  "Sunday",
  "Monday",
  "Tuesday",
  "Wednesday",
  "Thursday",
  "Friday",
  "Saturday",
] as const;

export type WeekdayName = (typeof WEEKDAY_NAMES)[number];

export interface WeekdayBucket {
  /** 0 is Sunday, 6 is Saturday. */
  weekday: number;
  name: WeekdayName;
  count: number;
  /** Mean rating on the current scale, rounded to one decimal. */
  average: number;
}

export interface WeekdayComparison {
  /** Weekdays that have entries, Sunday first. */
  buckets: WeekdayBucket[];
  bestDay: WeekdayBucket | null;
  worstDay: WeekdayBucket | null;
  /** Mean of all Saturday and Sunday entries, or null when there are none. */
  weekendAverage: number | null;
  /** Mean of all Monday to Friday entries, or null when there are none. */
  weekdayAverage: number | null;
  /** `weekendAverage - weekdayAverage`. Negative means weekends are better. */
  delta: number | null;
  /** How weekends compare with weekdays. */
  trend: MoodChangeQuality | null;
}

function roundedMean(group: GroupStats): number {
  return Math.round((group.sum * 10) / group.count) / 10;
}

function isWeekend(weekday: number): boolean {
  return weekday === 0 || weekday === 6;
}

function pickDay(buckets: WeekdayBucket[], pick: "best" | "worst"): WeekdayBucket | null {
  const order = pick === "best" ? 1 : -1;
  return (
    [...buckets].sort(
      (a, b) =>
        order * sortMoodRatingsBestFirst(a.average, b.average) ||
        b.count - a.count ||
        a.weekday - b.weekday,
    )[0] ?? null
  );
}

/**
 * Compare mood ratings by the weekday each entry was recorded on.
 *
 * An entry belongs to the weekday of its recorded local time, so entries stay
 * on the same weekday when the device changes time zone. Entries without a
 * readable timestamp are left out.
 */
export function calculateWeekdayComparison(entries: MoodEntry[]): WeekdayComparison {
  const groups = WEEKDAY_NAMES.map(() => emptyGroup());
  for (const entry of entries) {
    const weekday = getEntryLocalWeekday(entry);
    if (weekday === null) continue;
    addToGroup(groups[weekday], getInterpretedMoodRating(entry));
  }

  const buckets: WeekdayBucket[] = groups.flatMap((group, weekday) =>
    group.count > 0
      ? [{ weekday, name: WEEKDAY_NAMES[weekday], count: group.count, average: roundedMean(group) }]
      : [],
  );

  const weekend = mergeGroups(groups.filter((_, weekday) => isWeekend(weekday)));
  const midweek = mergeGroups(groups.filter((_, weekday) => !isWeekend(weekday)));
  const weekendAverage = weekend.count > 0 ? roundedMean(weekend) : null;
  const weekdayAverage = midweek.count > 0 ? roundedMean(midweek) : null;
  const delta =
    weekendAverage === null || weekdayAverage === null
      ? null
      : Math.round((weekendAverage - weekdayAverage) * 10) / 10;

  return {
    buckets,
    bestDay: pickDay(buckets, "best"),
    worstDay: pickDay(buckets, "worst"),
    weekendAverage,
    weekdayAverage,
    delta,
    trend: delta === null ? null : compareMoodChange(delta),
  };
}
