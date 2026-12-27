import type * as SQLite from "expo-sqlite";
import { getEntryLocalDayKey } from "../../src/lib/entryTimezone";
import type { Emotion, MoodEntry, MoodEntryInput, MoodScaleSnapshot } from "../types";
import type { MoodRow, CountResult, QueryParam } from "../types/rows";
import { getDb } from "../client";
import { runInTransaction } from "../writeQueue";
import { recordedTimeCondition, resolveDateRange, type MoodDateRange } from "./range";
import {
  deserializeContextChoices,
  normalizeInput,
  parseStoredTimestamp,
  serializeContextChoices,
  sanitizeUtcOffset,
  serializeArray,
  serializeEmotions,
  serializeMoodScale,
  toMoodEntry,
} from "./serialization";
import {
  createEmotionIdResolver,
  insertMoodEmotionLinks,
  linkEmotionsToMood,
  MAX_BOUND_VALUES,
  upsertEmotionCategory,
  type MoodEmotionLink,
} from "./emotions";
import { parseEmotionItem } from "./emotionUtils";
import { isEmotionEnergyBand } from "../../domain/entrySettings";

export async function insertMood(
  mood: number,
  note?: string,
  metadata?: Omit<MoodEntryInput, "mood" | "note">
): Promise<MoodEntry> {
  return insertMoodEntry({ mood, note: note ?? null, ...metadata });
}

/** A mood row with every column resolved, ready to write. */
export type MoodRowValues = {
  mood: number;
  note: string | null;
  timestamp: number;
  utcOffsetMinutes: number | null;
  emotions: Emotion[];
  contextTags: string[];
  contextWith: string[];
  contextDoing: string[];
  energy: number | null;
  moodScale: MoodScaleSnapshot;
  basedOnEntryId: number | null;
};

const MOOD_COLUMN_COUNT = 11;

/**
 * The one INSERT for the moods table. Saving, import and legacy backup restore
 * all write through it, so a new column is added in one place.
 */
function insertMoodValues(
  db: SQLite.SQLiteDatabase,
  rows: MoodRowValues[]
): Promise<SQLite.SQLiteRunResult> {
  const placeholders = `(${Array(MOOD_COLUMN_COUNT).fill("?").join(", ")})`;
  return db.runAsync(
    `INSERT INTO moods (mood, note, timestamp, emotions, context_tags, context_with, context_doing, energy, mood_scale_json, utc_offset_minutes, based_on_entry_id) VALUES ${rows.map(() => placeholders).join(", ")};`,
    ...rows.flatMap((values) => [
      values.mood,
      values.note,
      values.timestamp,
      serializeEmotions(values.emotions),
      serializeArray(values.contextTags),
      serializeContextChoices(values.contextWith),
      serializeContextChoices(values.contextDoing),
      values.energy,
      serializeMoodScale(values.moodScale),
      values.utcOffsetMinutes,
      values.basedOnEntryId,
    ])
  );
}

export async function insertMoodRow(
  db: SQLite.SQLiteDatabase,
  values: MoodRowValues
): Promise<number> {
  const result = await insertMoodValues(db, [values]);

  if (values.emotions.length > 0) {
    await linkEmotionsToMood(db, result.lastInsertRowId, values.emotions);
  }

  return result.lastInsertRowId;
}

const MAX_ROWS_PER_INSERT = Math.floor(MAX_BOUND_VALUES / MOOD_COLUMN_COUNT);
/** Notes have no length limit, and SQLite copies every value a statement binds. */
const MAX_NOTE_CHARACTERS_PER_INSERT = 250_000;

/** Splits rows for multi-row INSERTs. A very long note gets a batch to itself. */
function* batchMoodRows(rows: MoodRowValues[]): Generator<MoodRowValues[]> {
  let batch: MoodRowValues[] = [];
  let noteCharacters = 0;

  for (const row of rows) {
    const length = row.note?.length ?? 0;
    if (
      batch.length === MAX_ROWS_PER_INSERT ||
      (batch.length > 0 && noteCharacters + length > MAX_NOTE_CHARACTERS_PER_INSERT)
    ) {
      yield batch;
      batch = [];
      noteCharacters = 0;
    }
    batch.push(row);
    noteCharacters += length;
  }

  if (batch.length > 0) yield batch;
}

/**
 * Writes many new moods with the same result as calling insertMoodRow for each
 * in order, in far fewer native calls. Must run inside a transaction, so that a
 * failing batch also discards the earlier ones.
 */
export async function insertMoodRows(
  db: SQLite.SQLiteDatabase,
  rows: MoodRowValues[]
): Promise<void> {
  const resolveEmotionId = createEmotionIdResolver(db);

  for (const batch of batchMoodRows(rows)) {
    const { lastInsertRowId } = await insertMoodValues(db, batch);
    // One statement numbers its rows consecutively, in VALUES order.
    const firstId = lastInsertRowId - batch.length + 1;

    const links: MoodEmotionLink[] = [];
    for (const [index, { emotions }] of batch.entries()) {
      for (const emotion of emotions) {
        links.push([firstId + index, await resolveEmotionId(emotion)]);
      }
    }
    await insertMoodEmotionLinks(db, links);
  }
}

export async function insertMoodEntry(entry: MoodEntryInput): Promise<MoodEntry> {
  const normalized = normalizeInput(entry);

  return runInTransaction(async (db) => {
    const id = await insertMoodRow(db, { mood: entry.mood, ...normalized });

    const inserted = await db.getFirstAsync<MoodRow>(
      "SELECT * FROM moods WHERE id = ?;",
      id
    );
    if (!inserted) {
      throw new Error("Inserted mood entry could not be read back");
    }
    return toMoodEntry(inserted);
  });
}

export async function hasMoodBeenLoggedToday(): Promise<boolean> {
  const db = await getDb();
  const todayStart = new Date();
  todayStart.setHours(0, 0, 0, 0);
  const todayEnd = new Date();
  todayEnd.setHours(23, 59, 59, 999);

  const result = await db.getFirstAsync<CountResult>(
    "SELECT COUNT(*) as count FROM moods WHERE timestamp >= ? AND timestamp <= ?;",
    todayStart.getTime(),
    todayEnd.getTime()
  );

  return (result?.count ?? 0) > 0;
}

// Single-statement writes also run on the queue. A bare statement issued while
// another transaction is open joins that transaction and is discarded with it
// if the transaction rolls back.
export async function updateMoodNote(
  id: number,
  note: string
): Promise<MoodEntry | undefined> {
  return runInTransaction(async (db) => {
    await db.runAsync("UPDATE moods SET note = ? WHERE id = ?;", note, id);
    const updated = await db.getFirstAsync<MoodRow>(
      "SELECT * FROM moods WHERE id = ?;",
      id
    );
    return updated ? toMoodEntry(updated) : undefined;
  });
}

export async function updateMoodTimestamp(
  id: number,
  timestamp: number,
  utcOffsetMinutes?: number | null,
): Promise<MoodEntry | undefined> {
  return runInTransaction(async (db) => {
    await db.runAsync(
      "UPDATE moods SET utc_offset_minutes = CASE WHEN timestamp = ? THEN utc_offset_minutes ELSE ? END, timestamp = ? WHERE id = ?;",
      timestamp,
      utcOffsetMinutes ?? new Date(timestamp).getTimezoneOffset(),
      timestamp,
      id,
    );
    const updated = await db.getFirstAsync<MoodRow>(
      "SELECT * FROM moods WHERE id = ?;",
      id
    );
    return updated ? toMoodEntry(updated) : undefined;
  });
}

export async function updateMoodEntry(
  id: number,
  updates: Partial<MoodEntryInput & { mood: number }>
): Promise<MoodEntry | undefined> {
  const db = await getDb();
  const fields: string[] = [];
  const params: QueryParam[] = [];
  let updateEmotions = false;
  let emotionsToUpdate: Emotion[] = [];

  if (typeof updates.mood === "number") {
    fields.push("mood = ?");
    params.push(updates.mood);
  }
  if (updates.note !== undefined) {
    fields.push("note = ?");
    params.push(updates.note);
  }
  if (updates.timestamp !== undefined) {
    fields.push("timestamp = ?");
    params.push(updates.timestamp);
    if (updates.utcOffsetMinutes === undefined) {
      fields.push("utc_offset_minutes = CASE WHEN timestamp = ? THEN utc_offset_minutes ELSE ? END");
      params.push(updates.timestamp, new Date(updates.timestamp).getTimezoneOffset());
    } else {
      fields.push("utc_offset_minutes = ?");
      params.push(sanitizeUtcOffset(updates.utcOffsetMinutes));
    }
  }
  if (updates.emotions !== undefined) {
    fields.push("emotions = ?");
    params.push(serializeEmotions(updates.emotions));
    updateEmotions = true;
    emotionsToUpdate = updates.emotions;
  }
  if (updates.contextTags !== undefined) {
    fields.push("context_tags = ?");
    params.push(serializeArray(updates.contextTags));
  }
  if (updates.contextWith !== undefined) {
    fields.push("context_with = ?");
    params.push(serializeContextChoices(updates.contextWith));
  }
  if (updates.contextDoing !== undefined) {
    fields.push("context_doing = ?");
    params.push(serializeContextChoices(updates.contextDoing));
  }
  if (updates.energy !== undefined) {
    fields.push("energy = ?");
    params.push(
      updates.energy === null
        ? null
        : Math.min(10, Math.max(0, Math.round(updates.energy)))
    );
  }
  if (updates.moodScale !== undefined) {
    fields.push("mood_scale_json = ?");
    params.push(serializeMoodScale(updates.moodScale));
  }
  if (updates.basedOnEntryId !== undefined) {
    fields.push("based_on_entry_id = ?");
    params.push(updates.basedOnEntryId);
  }

  if (!fields.length) {
    const current = await db.getFirstAsync<MoodRow>("SELECT * FROM moods WHERE id = ?;", id);
    return current ? toMoodEntry(current) : undefined;
  }

  return runInTransaction(async (tx) => {
    await tx.runAsync(
      `UPDATE moods SET ${fields.join(", ")} WHERE id = ?;`,
      ...params,
      id
    );

    if (updateEmotions) {
      await linkEmotionsToMood(tx, id, emotionsToUpdate);
    }

    const updated = await tx.getFirstAsync<MoodRow>(
      "SELECT * FROM moods WHERE id = ?;",
      id
    );
    return updated ? toMoodEntry(updated) : undefined;
  });
}

export async function getAllMoods(): Promise<MoodEntry[]> {
  const db = await getDb();
  const rows = await db.getAllAsync<MoodRow>("SELECT * FROM moods ORDER BY timestamp DESC, id DESC;");
  return rows.map(toMoodEntry);
}

export async function getLatestMood(excludeEntryId?: number): Promise<MoodEntry | null> {
  const db = await getDb();
  const row = await db.getFirstAsync<MoodRow>(
    `SELECT * FROM moods ${excludeEntryId === undefined ? "" : "WHERE id != ? "}ORDER BY timestamp DESC, id DESC LIMIT 1;`,
    ...(excludeEntryId === undefined ? [] : [excludeEntryId])
  );
  return row ? toMoodEntry(row) : null;
}

export type MoodHistoryFilters = {
  text?: string;
  minMood?: number;
  maxMood?: number;
  emotions?: string[];
  contexts?: string[];
  startDate?: number;
  endDate?: number;
  /**
   * Set for choices such as "Last 7 days". The range then ends at `endDate` as a
   * moment in time, so an entry just made where it is already tomorrow is included.
   */
  relative?: boolean;
};

export type PaginationOptions = {
  filters?: MoodHistoryFilters;
  limit: number;
  offset: number;
};

export type PaginatedResult<T> = {
  data: T[];
  total: number;
  hasMore: boolean;
};

export async function getMoodsPaginated(
  options: PaginationOptions
): Promise<PaginatedResult<MoodEntry>> {
  const db = await getDb();
  const { limit, offset, filters = {} } = options;
  if (!Number.isInteger(limit) || limit < 1 || !Number.isInteger(offset) || offset < 0) {
    throw new Error("Pagination requires a positive limit and nonnegative offset");
  }
  const conditions: string[] = [];
  const params: QueryParam[] = [];
  if (filters.text) {
    conditions.push("note LIKE ? ESCAPE '\\' COLLATE NOCASE");
    params.push(`%${filters.text.replace(/[\\%_]/g, "\\$&")}%`);
  }
  // Match supported legacy snapshots only, just as deserialization does.
  const scale = "CASE WHEN json_valid(mood_scale_json) THEN mood_scale_json ELSE '{}' END";
  const interpretedMood = `CASE WHEN json_extract(${scale}, '$.version') = 2
    AND json_extract(${scale}, '$.min') = 0 AND json_extract(${scale}, '$.max') = 10
    AND json_type(${scale}, '$.lowerIsBetter') = 'false'
    THEN 10 - min(10, max(0, mood)) ELSE min(10, max(0, mood)) END`;
  for (const [value, expression] of [
    [filters.minMood, `${interpretedMood} >= ?`],
    [filters.maxMood, `${interpretedMood} <= ?`],
  ] as const) {
    if (value !== undefined) {
      conditions.push(expression);
      params.push(value);
    }
  }
  for (const [operator, bound] of [[">=", filters.startDate], ["<=", filters.endDate]] as const) {
    if (bound !== undefined && operator === "<=" && filters.relative) {
      conditions.push("timestamp <= ?");
      params.push(bound);
    } else if (bound !== undefined) {
      const { sql, params: bounds } = recordedTimeCondition(operator, bound);
      conditions.push(sql);
      params.push(...bounds);
    }
  }
  if (filters.emotions?.length) {
    const requestedKeys = new Set(
      filters.emotions.map((e) => e.trim().toLowerCase()).filter(Boolean)
    );
    const emotionVariantsByKey = new Map<string, Set<string>>();
    if (requestedKeys.size > 0) {
      const emotionRows = await db.getAllAsync<Pick<MoodRow, "emotions">>(
        "SELECT emotions FROM moods WHERE emotions IS NOT NULL AND emotions != '[]';"
      );
      for (const row of emotionRows) {
        for (const item of parseHistoryEmotions(row.emotions)) {
          const key = item.name.toLowerCase();
          if (!requestedKeys.has(key)) continue;
          let set = emotionVariantsByKey.get(key);
          if (!set) {
            set = new Set();
            emotionVariantsByKey.set(key, set);
          }
          set.add(item.name);
        }
      }
    }
    for (const emotion of filters.emotions) {
      const trimmed = emotion.trim();
      const variants = Array.from(
        new Set([trimmed, ...(emotionVariantsByKey.get(trimmed.toLowerCase()) ?? [])])
      );
      const placeholders = variants.map(() => "?").join(", ");
      conditions.push(`EXISTS (SELECT 1 FROM json_each(CASE WHEN json_valid(emotions) THEN emotions ELSE '[]' END) AS item
        WHERE trim(CASE WHEN item.type = 'text' THEN item.value ELSE COALESCE(json_extract(item.value, '$.name'), '') END) COLLATE NOCASE IN (${placeholders}))`);
      params.push(...variants);
    }
  }
  if (filters.contexts?.length) {
    const requestedKeys = new Set(
      filters.contexts.map((c) => c.trim().toLowerCase()).filter(Boolean)
    );
    const contextVariantsByKey = new Map<string, Set<string>>();
    if (requestedKeys.size > 0) {
      const contextRows = await db.getAllAsync<
        Pick<MoodRow, "context_tags" | "context_with" | "context_doing">
      >("SELECT context_tags, context_with, context_doing FROM moods;");
      for (const row of contextRows) {
        const labels = [
          ...parseHistoryContextTags(row.context_tags),
          ...deserializeContextChoices(row.context_with),
          ...deserializeContextChoices(row.context_doing),
        ];
        for (const label of labels) {
          const key = label.toLowerCase();
          if (!requestedKeys.has(key)) continue;
          let set = contextVariantsByKey.get(key);
          if (!set) {
            set = new Set();
            contextVariantsByKey.set(key, set);
          }
          set.add(label);
        }
      }
    }
    const matchesContextChoice = (
      column: "context_with" | "context_doing",
      placeholders: string
    ) => `(
      CASE
        WHEN json_valid(${column}) AND json_type(${column}) = 'array'
          THEN EXISTS (SELECT 1 FROM json_each(${column}) AS item
            WHERE item.type = 'text' AND trim(item.value) COLLATE NOCASE IN (${placeholders}))
        ELSE ${column} IS NOT NULL AND trim(${column}) COLLATE NOCASE IN (${placeholders})
      END
    )`;
    for (const context of filters.contexts) {
      const trimmed = context.trim();
      const variants = Array.from(
        new Set([trimmed, ...(contextVariantsByKey.get(trimmed.toLowerCase()) ?? [])])
      );
      const placeholders = variants.map(() => "?").join(", ");
      conditions.push(`(
        EXISTS (SELECT 1 FROM json_each(CASE WHEN json_valid(context_tags) THEN context_tags ELSE '[]' END) AS item
          WHERE item.type = 'text' AND trim(item.value) COLLATE NOCASE IN (${placeholders}))
        OR ${matchesContextChoice("context_with", placeholders)}
        OR ${matchesContextChoice("context_doing", placeholders)}
      )`);
      params.push(...variants, ...variants, ...variants, ...variants, ...variants);
    }
  }
  const where = conditions.length ? `WHERE ${conditions.join(" AND ")}` : "";

  const [rows, countResult] = await Promise.all([
    db.getAllAsync<MoodRow>(
      `SELECT * FROM moods ${where} ORDER BY timestamp DESC, id DESC LIMIT ? OFFSET ?;`,
      ...params,
      limit,
      offset
    ),
    db.getFirstAsync<CountResult>(`SELECT COUNT(*) as count FROM moods ${where};`, ...params),
  ]);

  const total = countResult?.count ?? 0;
  const data = rows.map(toMoodEntry);

  return {
    data,
    total,
    hasMore: offset + data.length < total,
  };
}

export async function deleteMood(id: number) {
  return runInTransaction((db) =>
    db.runAsync("DELETE FROM moods WHERE id = ?;", id)
  );
}

export async function getMoodCount(): Promise<number> {
  const db = await getDb();
  const result = await db.getFirstAsync<CountResult>("SELECT COUNT(*) as count FROM moods");
  return result?.count ?? 0;
}

export async function updateEmotionCategoryInMoods(
  emotionName: string,
  category: Emotion["category"]
): Promise<{ updated: number }> {
  await upsertEmotionCategory(emotionName, category);
  return { updated: 0 };
}

export async function getEmotionNamesFromMoods(): Promise<string[]> {
  const db = await getDb();
  const rows = await db.getAllAsync<Pick<MoodRow, "emotions">>(
    "SELECT emotions FROM moods;"
  );
  const seen = new Map<string, string>();

  for (const row of rows) {
    const rawEmotions = row.emotions;
    if (!rawEmotions || rawEmotions === "[]") {
      continue;
    }

    let parsed: unknown;
    try {
      parsed = JSON.parse(rawEmotions);
    } catch {
      continue;
    }

    if (!Array.isArray(parsed)) {
      continue;
    }

    const normalized = parsed
      .map(parseEmotionItem)
      .filter((item): item is Emotion => item !== null);

    for (const emotion of normalized) {
      const key = emotion.name.trim().toLowerCase();
      if (!key || seen.has(key)) {
        continue;
      }
      seen.set(key, emotion.name.trim());
    }
  }

  return Array.from(seen.values()).sort((a, b) => a.localeCompare(b));
}

function toHistoryEmotion(item: unknown): Emotion | null {
  if (typeof item === "string") {
    const name = item.trim();
    return name ? { name, category: "neutral" } : null;
  }

  if (typeof item !== "object" || item === null) {
    return null;
  }

  const raw = item as Record<string, unknown>;
  if (typeof raw.name !== "string") {
    return null;
  }

  const name = raw.name.trim();
  if (!name) {
    return null;
  }

  const category =
    raw.category === "positive" ||
    raw.category === "negative" ||
    raw.category === "neutral"
      ? raw.category
      : "neutral";

  return isEmotionEnergyBand(raw.energy)
    ? { name, category, energy: raw.energy }
    : { name, category };
}

function parseHistoryEmotions(value: unknown): Emotion[] {
  if (typeof value !== "string" || value.length === 0) {
    return [];
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(value);
  } catch {
    return [];
  }

  if (!Array.isArray(parsed)) {
    return [];
  }

  return parsed
    .map(toHistoryEmotion)
    .filter((emotion): emotion is Emotion => emotion !== null);
}

function parseHistoryContextTags(value: unknown): string[] {
  if (typeof value !== "string" || value.length === 0) {
    return [];
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(value);
  } catch {
    return [];
  }

  if (!Array.isArray(parsed)) {
    return [];
  }

  return parsed
    .filter((item): item is string => typeof item === "string")
    .map((item) => item.trim())
    .filter(Boolean);
}

export async function getEmotionsFromMoods(): Promise<Emotion[]> {
  const db = await getDb();
  const rows = await db.getAllAsync<Pick<MoodRow, "emotions">>(
    "SELECT emotions FROM moods ORDER BY timestamp DESC, id DESC;"
  );
  const seen = new Map<string, Emotion>();

  for (const row of rows) {
    for (const emotion of parseHistoryEmotions(row.emotions)) {
      const key = emotion.name.trim().toLowerCase();
      if (!key || seen.has(key)) {
        continue;
      }
      seen.set(key, emotion);
    }
  }

  return Array.from(seen.values());
}

export async function getContextTagsFromMoods(): Promise<string[]> {
  const db = await getDb();
  const rows = await db.getAllAsync<Pick<MoodRow, "context_tags">>(
    "SELECT context_tags FROM moods ORDER BY timestamp DESC, id DESC;"
  );
  const seen = new Map<string, string>();

  for (const row of rows) {
    for (const tag of parseHistoryContextTags(row.context_tags)) {
      const key = tag.toLowerCase();
      if (!key || seen.has(key)) {
        continue;
      }
      seen.set(key, tag);
    }
  }

  return Array.from(seen.values());
}

/** All distinct context labels across Where, With, and Doing for History filtering. */
export async function getHistoryContextChoicesFromMoods(): Promise<string[]> {
  const db = await getDb();
  const rows = await db.getAllAsync<Pick<MoodRow, "context_tags" | "context_with" | "context_doing">>(
    "SELECT context_tags, context_with, context_doing FROM moods ORDER BY timestamp DESC, id DESC;"
  );
  const seen = new Map<string, string>();

  for (const row of rows) {
    const labels = [
      ...parseHistoryContextTags(row.context_tags),
      ...deserializeContextChoices(row.context_with),
      ...deserializeContextChoices(row.context_doing),
    ];
    for (const tag of labels) {
      const key = tag.toLowerCase();
      if (!key || seen.has(key)) {
        continue;
      }
      seen.set(key, tag);
    }
  }

  return Array.from(seen.values());
}

export async function getMoodsWithinRange(
  range?: MoodDateRange
): Promise<MoodEntry[]> {
  const db = await getDb();
  const { startDate, endDate } = resolveDateRange(range);
  const conditions: string[] = [];
  const params: QueryParam[] = [];

  if (typeof startDate === "number") {
    const { sql, params: bounds } = recordedTimeCondition(">=", startDate);
    conditions.push(sql);
    params.push(...bounds);
  }
  if (range && "preset" in range) {
    // Presets end now, wherever the entry was made, so the newest one is never left out.
    conditions.push("timestamp <= ?");
    params.push(endDate ?? Date.now());
  } else if (typeof endDate === "number") {
    const { sql, params: bounds } = recordedTimeCondition("<=", endDate);
    conditions.push(sql);
    params.push(...bounds);
  }

  const whereClause = conditions.length ? `WHERE ${conditions.join(" AND ")}` : "";
  const rows = await db.getAllAsync<MoodRow>(
    `SELECT * FROM moods ${whereClause} ORDER BY timestamp DESC, id DESC;`,
    ...params
  );
  return rows.map(toMoodEntry);
}

/**
 * Get moods grouped by day for a specific month
 * @param year - The year (e.g., 2024)
 * @param month - The month (0-11, where 0 is January)
 * @returns Map of day number (1-31) to array of mood entries for that day
 */
export async function getMoodsByMonth(
  year: number,
  month: number
): Promise<Map<number, MoodEntry[]>> {
  const db = await getDb();

  // Get the first and last day of the month
  const monthKey = `${year}-${String(month + 1).padStart(2, "0")}`;

  const rows = await db.getAllAsync<MoodRow>(
    "SELECT * FROM moods WHERE timestamp >= ? AND timestamp <= ? ORDER BY timestamp ASC;",
    Date.UTC(year, month, 1) - 14 * 60 * 60 * 1000,
    Date.UTC(year, month + 1, 1) + 14 * 60 * 60 * 1000
  );

  const moodsByDay = new Map<number, MoodEntry[]>();

  for (const row of rows) {
    const entry = toMoodEntry(row);
    const key = getEntryLocalDayKey(entry);
    if (!key || !key.startsWith(`${monthKey}-`)) {
      continue;
    }
    const day = Number(key.slice(-2));

    const existing = moodsByDay.get(day) || [];
    existing.push(entry);
    moodsByDay.set(day, existing);
  }

  return moodsByDay;
}

/** Compact full-history facts without loading notes, tags or every entry. */
export async function getMoodHistorySummary(): Promise<{
  totalCount: number;
  oldestTimestamp: number | null;
  days: { timestamp: number; utcOffsetMinutes: number | null }[];
}> {
  const db = await getDb();
  const epochMs = `CASE
    WHEN typeof(timestamp) IN ('integer', 'real')
      THEN CAST(timestamp AS INTEGER)
    WHEN typeof(timestamp) = 'text' AND timestamp LIKE '%-%'
      AND date(substr(trim(timestamp), 1, 10)) = substr(trim(timestamp), 1, 10)
      AND strftime('%s', timestamp) IS NOT NULL
      THEN CAST(strftime('%s', timestamp) AS INTEGER) * 1000
    WHEN typeof(timestamp) = 'text' AND length(trim(timestamp)) > 0 AND trim(timestamp) NOT GLOB '*[^0-9]*'
      THEN CAST(trim(timestamp) AS INTEGER)
    ELSE NULL
  END`;
  const epochSeconds = `(${epochMs}) / 1000.0`;
  const [summary, days] = await Promise.all([
    db.getFirstAsync<{ count: number; oldest: number | string | null }>(
      `SELECT COUNT(*) AS count, MIN(${epochMs}) AS oldest FROM moods;`
    ),
    db.getAllAsync<{ timestamp: number | string; utcOffsetMinutes: number | null }>(`
      SELECT timestamp, utc_offset_minutes AS utcOffsetMinutes FROM moods
      WHERE (${epochMs}) IS NOT NULL
      GROUP BY CASE WHEN utc_offset_minutes IS NULL
        THEN date(${epochSeconds}, 'unixepoch', 'localtime')
        ELSE date(${epochSeconds} - utc_offset_minutes * 60, 'unixepoch') END;
    `),
  ]);
  const oldestTimestamp =
    summary?.oldest === null || summary?.oldest === undefined
      ? null
      : parseStoredTimestamp(summary.oldest);
  const validDays: { timestamp: number; utcOffsetMinutes: number | null }[] = [];
  for (const row of days) {
    const parsed = parseStoredTimestamp(row.timestamp);
    if (parsed === null) continue;
    validDays.push({
      timestamp: parsed,
      utcOffsetMinutes: sanitizeUtcOffset(row.utcOffsetMinutes),
    });
  }
  return {
    totalCount: summary?.count ?? 0,
    oldestTimestamp,
    days: validDays,
  };
}
