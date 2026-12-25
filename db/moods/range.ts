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
    startDate.setHours(0, 0, 0, 0);
    startDate.setDate(startDate.getDate() - (days - 1));
    return { startDate: startDate.getTime(), endDate: now };
  }
  return {
    startDate: range.startDate,
    endDate: range.endDate,
  };
}

/** Offsets span UTC-14 to UTC+14, so a recorded day is at most this far from the same day here. */
const MAX_DAY_SHIFT_MS = 28 * 60 * 60 * 1000;

/**
 * Compare entries with a day chosen on this phone by the date and time they
 * were recorded at, which is what the app shows. Entries without a usable
 * offset are shown in this phone's zone, so they compare as they are.
 */
export function recordedTimeCondition(operator: ">=" | "<=", bound: number): { sql: string; params: number[] } {
  const wallClockBound = bound - new Date(bound).getTimezoneOffset() * 60_000;
  return {
    // The first comparison is only a rough cut that can use the timestamp index.
    sql: `timestamp ${operator} ? AND CASE WHEN utc_offset_minutes BETWEEN -840 AND 840
      THEN timestamp - utc_offset_minutes * 60000 ${operator} ? ELSE timestamp ${operator} ? END`,
    params: [bound + (operator === ">=" ? -MAX_DAY_SHIFT_MS : MAX_DAY_SHIFT_MS), wallClockBound, bound],
  };
}
