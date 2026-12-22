import type { ForecastDay } from "@/features/history/forecast";
import { getEntryLocalDayKey, hasKnownDate } from "@/lib/entryTimezone";
import type { MoodEntry } from "@db/types";

const DAY_MS = 24 * 60 * 60 * 1000;

function utcDay(year: number, month: number, day: number): number {
  return Date.UTC(year, month, day) / DAY_MS;
}

/** Weeks from today's back to the one with the first entry. Always at least one. */
export function countWeeks(
  days: readonly Pick<MoodEntry, "timestamp" | "utcOffsetMinutes">[],
  today: Date,
): number {
  const todayIndex = utcDay(today.getFullYear(), today.getMonth(), today.getDate());
  let oldest = todayIndex;
  for (const entry of days) {
    if (!hasKnownDate(entry)) continue;
    const key = getEntryLocalDayKey(entry);
    if (!key) continue;
    const [year, month, day] = key.split("-").map(Number);
    oldest = Math.min(oldest, utcDay(year!, month! - 1, day!));
  }
  return Math.floor((todayIndex - oldest) / 7) + 1;
}

/** Seven days ending `week` weeks before today, oldest first. `days` is newest first. */
export function daysOfWeek(days: readonly ForecastDay[], week: number): ForecastDay[] {
  return days.slice(week * 7, week * 7 + 7).reverse();
}

/** This week opens on today. Earlier weeks open on their latest day with entries. */
export function defaultDay(weekDays: readonly ForecastDay[], week: number): ForecastDay | undefined {
  const newest = weekDays.at(-1);
  if (week === 0) return newest;
  return [...weekDays].reverse().find((day) => day.entries.length > 0) ?? newest;
}

export function weekName(week: number): string {
  if (week === 0) return "This week";
  return week === 1 ? "Last week" : `${week} weeks ago`;
}

export function weekRange(weekDays: readonly ForecastDay[]): string {
  const format = (day: ForecastDay | undefined) =>
    day?.date.toLocaleDateString([], { month: "short", day: "numeric" }) ?? "";
  return `${format(weekDays[0])} – ${format(weekDays.at(-1))}`;
}
