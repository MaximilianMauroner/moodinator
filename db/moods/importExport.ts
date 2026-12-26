import type * as SQLite from "expo-sqlite";
import type { Emotion } from "../types";
import { runInTransaction } from "../writeQueue";
import { getMoodsWithinRange, insertMoodRow, insertMoodRows, type MoodRowValues } from "./repository";
import type { MoodDateRange } from "./range";
import {
  exportContextChoices,
  sanitizeContextChoices,
  sanitizeEnergy,
  sanitizeUtcOffset,
  sanitizeImportedArray,
  sanitizeImportedEmotions,
  sanitizeImportedMoodScale,
  sanitizeImportedNote,
  sanitizeMoodValue,
  sanitizeTimestamp,
} from "./serialization";
import { parseEmotionItem } from "./emotionUtils";

function sanitizeBasedOnEntryId(value: unknown): number | null {
  if (typeof value !== "number" || !Number.isInteger(value) || value <= 0) {
    return null;
  }

  return value;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function validateImportedMoodValue(value: unknown): number | null {
  if (
    typeof value !== "number" ||
    !Number.isFinite(value) ||
    !Number.isInteger(value) ||
    value < 0 ||
    value > 10
  ) {
    return null;
  }

  return value;
}

const SQLITE_DATE = /^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}$/;

/**
 * A backup's date, or null if it is missing or cannot be read.
 *
 * Every number that is a date is kept as it is. The phone's clock can be wrong,
 * so it must not decide which dates in someone's own backup are plausible.
 *
 * The first version let SQLite fill in the date and exported it unchanged, as
 * UTC text like "2024-01-15 12:00:00". No other text was ever exported.
 */
function readImportedTimestamp(value: unknown): number | null {
  if (typeof value === "number") {
    return Number.isNaN(new Date(value).getTime()) ? null : value;
  }
  if (typeof value !== "string" || !SQLITE_DATE.test(value)) {
    return null;
  }
  const date = new Date(`${value.replace(" ", "T")}.000Z`);
  // Writing the date back out catches days and times that do not exist.
  if (Number.isNaN(date.getTime()) || date.toISOString().slice(0, 19).replace("T", " ") !== value) {
    return null;
  }
  return date.getTime();
}

function normalizeReplacementImportEntries(parsed: unknown[]): {
  entries: MoodRowValues[];
  errors: string[];
} {
  const entries: MoodRowValues[] = [];
  const errors: string[] = [];

  for (let i = 0; i < parsed.length; i++) {
    const rawMood = parsed[i];
    if (!isRecord(rawMood)) {
      errors.push(`Entry ${i + 1}: Entry must be an object`);
      continue;
    }

    if (rawMood.mood === undefined || rawMood.mood === null) {
      errors.push(`Entry ${i + 1}: Missing mood value`);
      continue;
    }

    const moodValue = validateImportedMoodValue(rawMood.mood);
    if (moodValue === null) {
      errors.push(`Entry ${i + 1}: Mood value must be an integer between 0 and 10`);
      continue;
    }

    // This path replaces the whole history, so a malformed field is reported
    // rather than silently reshaped. Out-of-range ratings are rejected above
    // for the same reason, unlike the lenient legacy path below.
    const note = sanitizeImportedNote(rawMood.notes ?? rawMood.note);
    if (note === undefined) {
      errors.push(`Entry ${i + 1}: Note must be text`);
      continue;
    }

    const timestamp = readImportedTimestamp(rawMood.timestamp);
    if (timestamp === null) {
      errors.push(`Entry ${i + 1}: Date is missing or cannot be read`);
      continue;
    }

    const contextSource = rawMood.contextTags ?? rawMood.context ?? [];

    entries.push({
      mood: moodValue,
      note,
      timestamp,
      utcOffsetMinutes: sanitizeUtcOffset(rawMood.utcOffsetMinutes),
      emotions: sanitizeImportedEmotions(rawMood.emotions),
      contextTags: sanitizeImportedArray(contextSource),
      contextWith: sanitizeContextChoices(rawMood.contextWith),
      contextDoing: sanitizeContextChoices(rawMood.contextDoing),
      energy: sanitizeEnergy(rawMood.energy),
      moodScale: sanitizeImportedMoodScale(rawMood.moodScale),
      basedOnEntryId: sanitizeBasedOnEntryId(rawMood.basedOnEntryId),
    });
  }

  return { entries, errors };
}

async function clearImportedMoodData(db: SQLite.SQLiteDatabase) {
  await db.runAsync("DELETE FROM mood_emotions;");
  await db.runAsync("DELETE FROM moods;");
}

export async function exportMoods(range?: MoodDateRange): Promise<string> {
  const moods = await getMoodsWithinRange(range);
  return JSON.stringify(
    moods.map((entry) => ({
      timestamp: entry.timestamp,
      utcOffsetMinutes: entry.utcOffsetMinutes ?? null,
      mood: entry.mood,
      emotions: entry.emotions,
      context: entry.contextTags,
      contextTags: entry.contextTags,
      contextWith: exportContextChoices(entry.contextWith),
      contextDoing: exportContextChoices(entry.contextDoing),
      energy: entry.energy,
      note: entry.note,
      notes: entry.note,
      moodScale: entry.moodScale,
      basedOnEntryId: entry.basedOnEntryId,
    }))
  );
}

export type ImportResult = {
  imported: number;
  skipped: number;
  errors: string[];
};

export type ImportPreviewResult = {
  entryCount: number;
};

function normalizeReplacementImportData(jsonData: string): MoodRowValues[] {
  let parsed: unknown;
  try {
    parsed = JSON.parse(jsonData);
  } catch {
    throw new Error("Invalid JSON format");
  }

  if (!Array.isArray(parsed)) {
    throw new Error("Import data must be an array");
  }

  const normalized = normalizeReplacementImportEntries(parsed);
  if (normalized.errors.length > 0) {
    throw new Error(
      `Import contains invalid entries: ${normalized.errors.slice(0, 5).join("; ")}`
    );
  }

  return normalized.entries;
}

export function previewImportMoods(jsonData: string): ImportPreviewResult {
  return {
    entryCount: normalizeReplacementImportData(jsonData).length,
  };
}

export async function importMoods(jsonData: string): Promise<ImportResult> {
  const entries = normalizeReplacementImportData(jsonData);

  return runInTransaction(async (db) => {
    await clearImportedMoodData(db);
    await insertMoodRows(db, entries);

    return { imported: entries.length, skipped: 0, errors: [] };
  }).catch((error: unknown) => {
    console.error("Error importing moods:", error);
    throw new Error(
      `Import failed: ${error instanceof Error ? error.message : "Unknown error"}`
    );
  });
}

export async function importOldBackup(jsonData: string): Promise<ImportResult> {
  let parsed: unknown;
  try {
    parsed = JSON.parse(jsonData);
  } catch {
    throw new Error("Invalid JSON format in backup");
  }

  if (!Array.isArray(parsed)) {
    throw new Error("Backup data must be an array");
  }

  const entries = parsed;

  return runInTransaction(async (db) => {
    const result: ImportResult = { imported: 0, skipped: 0, errors: [] };

    for (let i = 0; i < entries.length; i++) {
      const mood = entries[i] as Record<string, unknown>;

      // Validate mood value is present
      if (mood?.mood === undefined || mood?.mood === null) {
        result.skipped++;
        result.errors.push(`Entry ${i + 1}: Missing mood value`);
        continue;
      }

      // Legacy backups are imported entry by entry and clamp rather than
      // reject, so an unusable note is dropped and the rest of the entry keeps.
      const note = sanitizeImportedNote(mood?.notes ?? mood?.note) ?? null;
      const timestamp = sanitizeTimestamp(mood?.timestamp);
      const moodValue = sanitizeMoodValue(mood?.mood);

      let emotions: Emotion[] = [];
      if (mood?.emotions && Array.isArray(mood.emotions)) {
        emotions = mood.emotions
          .map(parseEmotionItem)
          .filter((e: Emotion | null): e is Emotion => e !== null);
      }

      const contextSource = mood?.contextTags ?? mood?.context ?? [];
      const contextTags = sanitizeImportedArray(contextSource);
      const energy = sanitizeEnergy(mood?.energy);
      const basedOnEntryId = sanitizeBasedOnEntryId(mood?.basedOnEntryId);
      // Legacy backups did not carry moodScale; assume the current local scale.
      const moodScale = sanitizeImportedMoodScale(mood?.moodScale);

      await insertMoodRow(db, {
        mood: moodValue,
        note,
        timestamp,
        utcOffsetMinutes: sanitizeUtcOffset(mood.utcOffsetMinutes),
        emotions,
        contextTags,
        contextWith: sanitizeContextChoices(mood.contextWith),
        contextDoing: sanitizeContextChoices(mood.contextDoing),
        energy,
        moodScale,
        basedOnEntryId,
      });

      result.imported++;
    }

    return result;
  }).catch((error: unknown) => {
    console.error("Error importing old backup:", error);
    throw new Error(
      `Backup import failed: ${error instanceof Error ? error.message : "Unknown error"}`
    );
  });
}
