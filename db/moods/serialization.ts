import { MOOD_MAX, MOOD_MIN } from "../types";
import type { Emotion, MoodEntry, MoodEntryInput, MoodScaleSnapshot } from "../types";
import type { MoodRow, RawEmotionItem } from "../types/rows";
import {
  CURRENT_MOOD_SCALE_SNAPSHOT,
  getSupportedMoodScaleSnapshot,
} from "../../domain/moodScale";
import { MAX_CONTEXT_TAGS } from "../../domain/contextPhrases";
import { isEmotionEnergyBand } from "../../domain/entrySettings";

type SerializedEmotion = {
  name: string;
  category: "positive" | "negative" | "neutral";
  energy?: import("../../domain/entrySettings").EmotionEnergyBand;
};

export { CURRENT_MOOD_SCALE_SNAPSHOT } from "../../domain/moodScale";

export function serializeArray(value?: string[]): string {
  if (!value || value.length === 0) {
    return "[]";
  }
  return JSON.stringify(value.slice(0, MAX_CONTEXT_TAGS));
}

export function serializeEmotions(value?: Emotion[]): string {
  if (!value || value.length === 0) {
    return "[]";
  }
  return JSON.stringify(value.slice(0, 50));
}

export function serializeMoodScale(value?: MoodScaleSnapshot): string {
  return JSON.stringify(value ?? CURRENT_MOOD_SCALE_SNAPSHOT);
}

function deserializeArray(value: unknown): string[] {
  if (typeof value !== "string" || value.length === 0) {
    return [];
  }
  try {
    const parsed = JSON.parse(value);
    return Array.isArray(parsed)
      ? parsed.filter((v) => typeof v === "string")
      : [];
  } catch {
    return [];
  }
}

function isValidEmotionObject(
  item: unknown
): item is SerializedEmotion {
  const candidate = item as Record<string, unknown>;
  return (
    typeof item === "object" &&
    item !== null &&
    typeof candidate.name === "string" &&
    candidate.name.trim().length > 0 &&
    (candidate.category === "positive" ||
      candidate.category === "negative" ||
      candidate.category === "neutral") &&
    (candidate.energy === undefined || isEmotionEnergyBand(candidate.energy))
  );
}

function toEmotion(item: SerializedEmotion): Emotion {
  return item.energy === undefined
    ? { name: item.name.trim(), category: item.category }
    : { name: item.name.trim(), category: item.category, energy: item.energy };
}

function deserializeEmotions(value: unknown): Emotion[] {
  if (typeof value !== "string" || value.length === 0) {
    return [];
  }
  try {
    const parsed = JSON.parse(value) as RawEmotionItem[];
    if (!Array.isArray(parsed)) {
      return [];
    }
    return parsed
      .map((item): Emotion | null => {
        if (typeof item === "string" && item.trim().length > 0) {
          return { name: item.trim(), category: "neutral" };
        }
        if (isValidEmotionObject(item)) {
          return toEmotion(item);
        }
        return null;
      })
      .filter((item): item is Emotion => item !== null);
  } catch {
    return [];
  }
}

function deserializeMoodScale(value: unknown): MoodScaleSnapshot {
  if (typeof value !== "string" || value.length === 0) {
    return CURRENT_MOOD_SCALE_SNAPSHOT;
  }
  try {
    const parsed = JSON.parse(value);
    const snapshot = getSupportedMoodScaleSnapshot(parsed);
    if (snapshot) {
      return snapshot;
    }
  } catch {
    // Fall back below.
  }
  return CURRENT_MOOD_SCALE_SNAPSHOT;
}

/**
 * The timestamp column is declared DATETIME with no NOT NULL, so legacy rows
 * can hold a string, an ISO date, or nothing at all. Strings and dates are
 * recoverable and are coerced.
 *
 * An unrecoverable value returns the epoch rather than the current time. A row
 * must read the same on every read: answering "now" made the same row move
 * whenever it was loaded, and persisted that drift on the next write. The epoch
 * is stable, sorts to the bottom of a newest-first list, and renders as a date
 * no one mistakes for real data.
 */
export const UNREADABLE_TIMESTAMP = 0;

const SQLITE_UTC_DATETIME = /^(\d{4}-\d{2}-\d{2}) (\d{2}:\d{2}:\d{2})(?:\.(\d{1,3}))?$/;
const ISO_DATE_PREFIX = /^(\d{4})-(\d{2})-(\d{2})(?:$|[T ])/;

function isValidCalendarDate(year: number, month: number, day: number): boolean {
  const check = new Date(Date.UTC(year, month - 1, day));
  return (
    check.getUTCFullYear() === year &&
    check.getUTCMonth() + 1 === month &&
    check.getUTCDate() === day
  );
}

let hasWarnedAboutTimestamp = false;

export function parseStoredTimestamp(value: unknown): number | null {
  if (value instanceof Date) {
    const time = value.getTime();
    if (!Number.isNaN(time)) {
      return time;
    }
  }
  if (typeof value === "number" && Number.isFinite(value)) {
    return value;
  }
  if (typeof value === "string") {
    const trimmed = value.trim();
    const numeric = Number(trimmed);
    if (trimmed !== "" && !Number.isNaN(numeric) && Number.isFinite(numeric)) {
      return numeric;
    }
    const sqliteMatch = SQLITE_UTC_DATETIME.exec(trimmed);
    if (sqliteMatch) {
      const [, datePart, timePart, fracPart] = sqliteMatch;
      const msPart = (fracPart ?? "").padEnd(3, "0");
      const date = new Date(`${datePart}T${timePart}.${msPart}Z`);
      if (
        !Number.isNaN(date.getTime()) &&
        date.toISOString().slice(0, 19).replace("T", " ") === `${datePart} ${timePart}`
      ) {
        return date.getTime();
      }
      return null;
    }
    const isoDatePrefix = ISO_DATE_PREFIX.exec(trimmed);
    if (isoDatePrefix) {
      const year = Number(isoDatePrefix[1]);
      const month = Number(isoDatePrefix[2]);
      const day = Number(isoDatePrefix[3]);
      if (!isValidCalendarDate(year, month, day)) {
        return null;
      }
    }
    const parsed = Date.parse(trimmed);
    if (!Number.isNaN(parsed)) {
      return parsed;
    }
  }
  return null;
}

export function readStoredTimestamp(value: unknown): number {
  const parsed = parseStoredTimestamp(value);
  if (parsed !== null) {
    return parsed;
  }

  if (!hasWarnedAboutTimestamp) {
    hasWarnedAboutTimestamp = true;
    console.warn(
      "[serialization] A stored mood entry has no readable timestamp and is shown at the epoch."
    );
  }
  return UNREADABLE_TIMESTAMP;
}

export function toMoodEntry(row: MoodRow): MoodEntry {
  return {
    id: row.id,
    mood: row.mood,
    note: row.note ?? null,
    timestamp: readStoredTimestamp(row.timestamp),
    emotions: deserializeEmotions(row.emotions),
    contextTags: deserializeArray(row.context_tags),
    contextWith: deserializeContextChoices(row.context_with),
    contextDoing: deserializeContextChoices(row.context_doing),
    energy:
      row.energy === null || row.energy === undefined
        ? null
        : Number(row.energy),
    moodScale: deserializeMoodScale(row.mood_scale_json),
    basedOnEntryId: row.based_on_entry_id ?? null,
    utcOffsetMinutes: sanitizeUtcOffset(row.utc_offset_minutes),
  };
}

export function normalizeInput(entry: MoodEntryInput) {
  return {
    note: entry.note ?? null,
    emotions: entry.emotions ? entry.emotions.slice(0, 50) : [],
    contextTags: entry.contextTags ? entry.contextTags.slice(0, MAX_CONTEXT_TAGS) : [],
    contextWith: sanitizeContextChoices(entry.contextWith),
    contextDoing: sanitizeContextChoices(entry.contextDoing),
    energy:
      entry.energy === null || entry.energy === undefined
        ? null
        : Math.min(10, Math.max(0, Math.round(entry.energy))),
    moodScale: entry.moodScale ?? CURRENT_MOOD_SCALE_SNAPSHOT,
    timestamp: entry.timestamp ?? Date.now(),
    utcOffsetMinutes: entry.utcOffsetMinutes === undefined
      ? new Date(entry.timestamp ?? Date.now()).getTimezoneOffset()
      : sanitizeUtcOffset(entry.utcOffsetMinutes),
    basedOnEntryId: entry.basedOnEntryId ?? null,
  };
}

/**
 * With and Doing hold up to MAX_CONTEXT_TAGS labels each. A lone string is one answer, as
 * exports from before several were allowed have it. Blank or non-text values
 * mean the question was not answered.
 */
export function sanitizeContextChoices(value: unknown): string[] {
  const labels = (Array.isArray(value) ? value : [value])
    .filter((item): item is string => typeof item === "string")
    .map((item) => item.trim())
    .filter((item) => item.length > 0);
  return [...new Set(labels)].slice(0, MAX_CONTEXT_TAGS);
}

/**
 * The With and Doing columns predate several answers and hold one plain label.
 * One answer is still written that way; more are a JSON list. A lone label
 * that starts like a list is written as a list, so it reads back unchanged.
 */
export function serializeContextChoices(value: unknown): string | null {
  const labels = sanitizeContextChoices(value);
  if (labels.length === 0) return null;
  return labels.length === 1 && !labels[0]!.startsWith("[") ? labels[0]! : JSON.stringify(labels);
}

export function deserializeContextChoices(value: unknown): string[] {
  if (typeof value === "string" && value.startsWith("[")) {
    try {
      const parsed: unknown = JSON.parse(value);
      if (Array.isArray(parsed)) return sanitizeContextChoices(parsed);
    } catch {
      // A label saved before lists existed can start with a bracket.
    }
  }
  return sanitizeContextChoices(value);
}

/** One answer exports as plain text, which earlier app versions can import. */
export function exportContextChoices(labels: string[]): string | string[] | null {
  return labels.length > 1 ? labels : labels[0] ?? null;
}

export function sanitizeImportedArray(value: unknown): string[] {
  if (!Array.isArray(value)) {
    return [];
  }
  return value
    .filter((item): item is string => typeof item === "string")
    .slice(0, MAX_CONTEXT_TAGS);
}

export function sanitizeImportedEmotions(value: unknown): Emotion[] {
  if (!Array.isArray(value)) {
    return [];
  }
  return (value as RawEmotionItem[])
    .map((item): Emotion | null => {
      if (typeof item === "string" && item.trim().length > 0) {
        return { name: item.trim(), category: "neutral" };
      }
      if (isValidEmotionObject(item)) {
        return toEmotion(item);
      }
      return null;
    })
    .filter((item): item is Emotion => item !== null)
    .slice(0, 50);
}

export function sanitizeEnergy(value: unknown): number | null {
  if (typeof value !== "number" || Number.isNaN(value)) {
    return null;
  }
  return Math.min(10, Math.max(0, Math.round(value)));
}

export function sanitizeImportedMoodScale(value: unknown): MoodScaleSnapshot {
  return getSupportedMoodScaleSnapshot(value) ?? CURRENT_MOOD_SCALE_SNAPSHOT;
}

/**
 * A note is free text. Anything else in the field is malformed input, not a
 * value to coerce, so callers decide whether to reject the entry or drop the
 * note. Returning undefined keeps those two outcomes distinguishable from a
 * legitimately absent note.
 */
export function sanitizeImportedNote(value: unknown): string | null | undefined {
  if (value === null || value === undefined) {
    return null;
  }
  return typeof value === "string" ? value : undefined;
}

const MIN_VALID_TIMESTAMP = new Date("2000-01-01").getTime();
const MAX_FUTURE_TIMESTAMP_MS = 24 * 60 * 60 * 1000;

function isValidTimestamp(timestamp: unknown): timestamp is number {
  if (typeof timestamp !== "number" || !Number.isFinite(timestamp)) {
    return false;
  }
  return (
    timestamp >= MIN_VALID_TIMESTAMP &&
    timestamp <= Date.now() + MAX_FUTURE_TIMESTAMP_MS
  );
}

/**
 * An imported entry with no usable timestamp is recorded as arriving now.
 *
 * The epoch sentinel is the exception. A row whose stored timestamp cannot be
 * read is exported at the epoch, and re-importing that export has to leave it
 * there. Treating the sentinel as a missing timestamp would move the row to the
 * import date, which is the drift readStoredTimestamp exists to stop.
 */
export function sanitizeTimestamp(value: unknown): number {
  if (value === UNREADABLE_TIMESTAMP) {
    return UNREADABLE_TIMESTAMP;
  }
  return isValidTimestamp(value) ? value : Date.now();
}

/** Legacy backups are imported leniently, so an unusable rating clamps. */
export function sanitizeMoodValue(value: unknown): number {
  if (typeof value !== "number" || !Number.isFinite(value)) {
    return 5;
  }
  return Math.max(MOOD_MIN, Math.min(MOOD_MAX, Math.round(value)));
}

/** Accept only real-world UTC offsets; legacy or invalid imports remain unknown. */
export function sanitizeUtcOffset(value: unknown): number | null {
  return typeof value === "number" && Number.isInteger(value) && Math.abs(value) <= 840
    ? value : null;
}
