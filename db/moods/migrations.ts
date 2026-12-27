import type * as SQLite from "expo-sqlite";
import { runInTransaction, runInTransactionOn } from "../writeQueue";
import type { Emotion } from "../types";
import type { MoodRow, RawEmotionItem } from "../types/rows";
import { DEFAULT_EMOTIONS } from "../../domain/entrySettings";
import { CURRENT_MOOD_SCALE_SNAPSHOT, parseStoredTimestamp, serializeEmotions, serializeMoodScale } from "./serialization";

export async function migrateEmotionsToCategories(): Promise<{
  migrated: number;
  skipped: number;
}> {
  let migrated = 0;
  let skipped = 0;

  return runInTransaction(async (db) => {
    const rows = await db.getAllAsync<Pick<MoodRow, "id" | "emotions">>(
      "SELECT id, emotions FROM moods;"
    );

    for (const row of rows) {
      const rawEmotions = row.emotions;

      if (!rawEmotions || rawEmotions === "[]") {
        skipped++;
        continue;
      }

      try {
        const parsed = JSON.parse(rawEmotions) as RawEmotionItem[];
        if (!Array.isArray(parsed)) {
          skipped++;
          continue;
        }

        const needsMigration = parsed.some((item) => {
          return (
            typeof item === "string" ||
            (typeof item === "object" && item && !("category" in item))
          );
        });

        if (!needsMigration) {
          skipped++;
          continue;
        }

        const migratedEmotions: Emotion[] = parsed.map((item): Emotion => {
          if (typeof item === "string") {
            const name = item;
            let category: "positive" | "negative" | "neutral" = "neutral";
            const defaultEmotion = DEFAULT_EMOTIONS.find((e) => e.name === name);
            if (defaultEmotion) {
              category = defaultEmotion.category;
            }
            return { name, category };
          }
          if (typeof item === "object" && item && "name" in item) {
            const category = item.category || "neutral";
            return { name: item.name, category };
          }
          return { name: String(item), category: "neutral" };
        });

        await db.runAsync(
          "UPDATE moods SET emotions = ? WHERE id = ?;",
          serializeEmotions(migratedEmotions),
          row.id
        );

        migrated++;
      } catch (error) {
        console.error(`Failed to migrate emotions for mood ${row.id}:`, error);
        skipped++;
      }
    }

    console.log(
      `Emotion migration complete: ${migrated} migrated, ${skipped} skipped`
    );
    return { migrated, skipped };
  }).catch((error: unknown) => {
    console.error("Error during emotion migration:", error);
    throw error;
  });
}

export async function backfillMoodScaleJson(
  database?: SQLite.SQLiteDatabase
): Promise<{ backfilled: number }> {
  return runInTransactionOn(database, async (db) => {
    const currentScaleJson = serializeMoodScale(CURRENT_MOOD_SCALE_SNAPSHOT);
    const result = await db.runAsync(
      "UPDATE moods SET mood_scale_json = ? WHERE mood_scale_json IS NULL OR mood_scale_json = '';",
      currentScaleJson
    );
    return { backfilled: result.changes ?? 0 };
  });
}

export async function normalizeLegacyTimestamps(
  database?: SQLite.SQLiteDatabase
): Promise<{ normalized: number }> {
  return runInTransactionOn(database, async (db) => {
    const rows = await db.getAllAsync<{ id: number; timestamp: unknown }>(
      "SELECT id, timestamp FROM moods WHERE typeof(timestamp) = 'text';"
    );
    if (rows.length === 0) {
      return { normalized: 0 };
    }
    let normalized = 0;
    for (const row of rows) {
      const parsed = parseStoredTimestamp(row.timestamp);
      if (parsed === null) {
        continue;
      }
      await db.runAsync(
        "UPDATE moods SET timestamp = ? WHERE id = ?;",
        parsed,
        row.id
      );
      normalized++;
    }
    return { normalized };
  });
}
