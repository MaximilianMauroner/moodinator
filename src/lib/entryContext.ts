import type { MoodEntry } from "@db/types";

type EntryContext = Partial<Pick<MoodEntry, "contextTags" | "contextWith" | "contextDoing">>;

/**
 * Everything a saved entry says about its context: where, with whom, and doing
 * what. A tag chosen on more than one of those lines is listed once.
 */
export function getEntryContext(entry: EntryContext): string[] {
  return [...new Set([
    ...(entry.contextTags ?? []),
    ...(entry.contextWith ?? []),
    ...(entry.contextDoing ?? []),
  ])];
}
