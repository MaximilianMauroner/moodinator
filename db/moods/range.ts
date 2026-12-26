export type MoodRangePreset = "week" | "twoWeeks" | "month";

export type MoodDateRange =
  | { preset: MoodRangePreset }
  | { startDate: number; endDate: number };

export function resolveDateRange(range?: MoodDateRange) {
  if (!range) {
    return {};
  }
  if ("preset" in range) {
    const now = Date.now();
    const days =
      range.preset === "week" ? 7 : range.preset === "twoWeeks" ? 14 : 30;
    const startDate = new Date();
    startDate.setDate(startDate.getDate() - (days - 1));
    startDate.setHours(0, 0, 0, 0);
    return { startDate: startDate.getTime(), endDate: now };
  }
  return {
    startDate: range.startDate,
    endDate: range.endDate,
  };
}

/** Offsets span UTC-14 to UTC+14, so a recorded day is at most this far from the same day here. */
const MAX_DAY_SHIFT_MS = 28 * 60 * 60 * 1000;

/** The date and time this phone's clock shows at a bound, as if it were UTC. */
function wallClock(operator: ">=" | "<=", bound: number): number {
  const date = new Date(bound);
  // Where clocks change at midnight, a day can start at 01:00 here. An entry can
  // still be recorded at 00:30 that day, so the day counts from midnight.
  // In the same way, a day can end at 22:59 here and still counts until midnight.
  const isDayStart = (time: number) => new Date(time).setHours(0, 0, 0, 0) === time;
  let time: [number, number, number, number] =
    [date.getHours(), date.getMinutes(), date.getSeconds(), date.getMilliseconds()];
  if (operator === ">=" && isDayStart(bound)) time = [0, 0, 0, 0];
  if (operator === "<=" && isDayStart(bound + 1)) time = [23, 59, 59, 999];
  return Date.UTC(date.getFullYear(), date.getMonth(), date.getDate(), ...time);
}

/**
 * Compare entries with a day chosen on this phone by the date and time they
 * were recorded at, which is what the app shows. Entries without a usable
 * offset are shown in this phone's zone, so they compare as they are.
 */
export function recordedTimeCondition(operator: ">=" | "<=", bound: number): { sql: string; params: number[] } {
  return {
    // The first comparison is only a rough cut that can use the timestamp index.
    sql: `timestamp ${operator} ? AND CASE WHEN utc_offset_minutes BETWEEN -840 AND 840
      THEN timestamp - utc_offset_minutes * 60000 ${operator} ? ELSE timestamp ${operator} ? END`,
    params: [bound + (operator === ">=" ? -MAX_DAY_SHIFT_MS : MAX_DAY_SHIFT_MS), wallClock(operator, bound), bound],
  };
}
