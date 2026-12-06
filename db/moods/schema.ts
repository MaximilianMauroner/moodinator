import type * as SQLite from "expo-sqlite";
import { runInTransaction } from "../writeQueue";
import type { ColumnInfo } from "../types/rows";
import { createEmotionsTable, createMoodEmotionsTable } from "./emotions";

async function createMoodTableOn(db: SQLite.SQLiteDatabase) {
  await db.execAsync(`
        CREATE TABLE IF NOT EXISTS moods (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            mood INTEGER NOT NULL,
            note TEXT,
            timestamp DATETIME,
            emotions TEXT DEFAULT '[]',
            context_tags TEXT DEFAULT '[]',
            energy INTEGER
        );
  `);
  await ensureMoodTableColumns(db);
  // Tables must exist before indexes that reference them are created.
  await createEmotionsTable(db);
  await createMoodEmotionsTable(db);
  await createIndexes(db);
}

export async function createMoodTable(database?: SQLite.SQLiteDatabase) {
  // Database initialization passes its unpublished handle directly. A public
  // no-argument call joins the normal write queue after initialization.
  if (database) {
    return createMoodTableOn(database);
  }
  return runInTransaction(createMoodTableOn);
}

/**
 * Create database indexes for performance
 */
async function createIndexes(database: SQLite.SQLiteDatabase) {
  // Index on timestamp for date range queries (most common)
  await database.execAsync(
    "CREATE INDEX IF NOT EXISTS idx_moods_timestamp ON moods(timestamp DESC);"
  );
  // Index on mood_emotions junction table for emotion lookups
  await database.execAsync(
    "CREATE INDEX IF NOT EXISTS idx_mood_emotions_mood_id ON mood_emotions(mood_id);"
  );
  // Index on emotions.name for lookups by name
  await database.execAsync(
    "CREATE INDEX IF NOT EXISTS idx_emotions_name ON emotions(name);"
  );
  // Index on mood_emotions.emotion_id for reverse lookups
  await database.execAsync(
    "CREATE INDEX IF NOT EXISTS idx_mood_emotions_emotion_id ON mood_emotions(emotion_id);"
  );
}

async function ensureMoodTableColumns(database: SQLite.SQLiteDatabase) {
  const columns = await database.getAllAsync<ColumnInfo>("PRAGMA table_info(moods);");
  const existing = new Set(columns.map((col) => col.name));

  const migrations: { name: string; sql: string }[] = [
    {
      name: "emotions",
      sql: "ALTER TABLE moods ADD COLUMN emotions TEXT DEFAULT '[]';",
    },
    {
      name: "context_tags",
      sql: "ALTER TABLE moods ADD COLUMN context_tags TEXT DEFAULT '[]';",
    },
    {
      name: "energy",
      sql: "ALTER TABLE moods ADD COLUMN energy INTEGER;",
    },
    {
      name: "mood_scale_json",
      sql: "ALTER TABLE moods ADD COLUMN mood_scale_json TEXT;",
    },
    {
      name: "utc_offset_minutes",
      sql: "ALTER TABLE moods ADD COLUMN utc_offset_minutes INTEGER;",
    },
    {
      name: "based_on_entry_id",
      sql: "ALTER TABLE moods ADD COLUMN based_on_entry_id INTEGER;",
    },
    {
      name: "context_with",
      sql: "ALTER TABLE moods ADD COLUMN context_with TEXT;",
    },
    {
      name: "context_doing",
      sql: "ALTER TABLE moods ADD COLUMN context_doing TEXT;",
    },
  ];

  for (const migration of migrations) {
    if (!existing.has(migration.name)) {
      await database.execAsync(migration.sql);
    }
  }
}
