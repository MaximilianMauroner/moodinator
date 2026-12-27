/**
 * The last millisecond of a calendar day on this phone. Where the clock changes
 * at midnight, 23:59 can be missing or happen twice, so count back from the next day.
 */
export function endOfLocalDay(date: Date): number {
  return new Date(date).setHours(24, 0, 0, 0) - 1;
}

/** Local YYYY-MM-DD calendar date slug, matching the user's chosen local day. */
export function formatLocalDateSlug(date: Date): string {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}
