/**
 * The last millisecond of a calendar day on this phone. Where the clock changes
 * at midnight, 23:59 can be missing or happen twice, so count back from the next day.
 */
export function endOfLocalDay(date: Date): number {
  return new Date(date).setHours(24, 0, 0, 0) - 1;
}
