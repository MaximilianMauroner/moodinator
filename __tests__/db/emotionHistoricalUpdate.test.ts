import { beforeEach, describe, expect, it, vi } from "vitest";
import type { SQLiteDatabase } from "expo-sqlite";

import {
  applyEmotionHistoricalUpdate,
  linkEmotionsToMood,
  type EmotionHistoricalUpdate,
} from "../../db/moods/emotions";
import { parseEmotionItem } from "../../db/moods/emotionUtils";
import { serializeEmotions } from "../../db/moods/serialization";
import type { Emotion } from "../../db/types";
import { runInTransaction } from "../../db/writeQueue";
import { createMockDb } from "./mockClient";

const mockDb = createMockDb();

/** Hundreds of entries can take longer than Vitest's 5 s default on a busy machine. */
const HEAVY_TEST_TIMEOUT_MS = 30_000;

vi.mock("../../db/client", () => ({
  getDb: vi.fn(() => Promise.resolve(mockDb)),
}));

const feeling = (name: string, category: Emotion["category"] = "neutral"): Emotion => ({ name, category });
const rename = (oldName: string, newName: string): EmotionHistoricalUpdate => ({ type: "rename", oldName, newName });
const recategorise = (name: string, category: Emotion["category"]): EmotionHistoricalUpdate => ({ type: "category", name, category });

/** Every stored value. Links are in insertion order. */
async function readTables() {
  const read = (sql: string) => mockDb.getAllAsync(sql);
  return {
    moods: await read("SELECT * FROM moods ORDER BY id"),
    emotions: await read("SELECT * FROM emotions ORDER BY id"),
    links: await read("SELECT * FROM mood_emotions ORDER BY rowid"),
    sequences: await read("SELECT * FROM sqlite_sequence ORDER BY name"),
  };
}

/**
 * The reference: one UPDATE and one link rebuild per affected entry, which is
 * how the update worked before it was batched.
 */
async function updateOneByOne(db: SQLiteDatabase, update: EmotionHistoricalUpdate) {
  const normalize = (name: string) => name.trim().toLowerCase();
  const target = normalize(update.type === "rename" ? update.oldName : update.name);

  if (update.type === "category") {
    const name = update.name.trim();
    const existing = await db.getFirstAsync("SELECT id FROM emotions WHERE name = ?;", name);
    await db.runAsync(
      existing
        ? "UPDATE emotions SET category = ?1 WHERE name = ?2;"
        : "INSERT INTO emotions (category, name) VALUES (?1, ?2);",
      update.category,
      name
    );
  } else if (target !== normalize(update.newName)) {
    await db.runAsync("UPDATE emotions SET name = ? WHERE name = ?;", update.newName.trim(), update.oldName.trim());
  }

  let updated = 0;
  const rows = await db.getAllAsync<{ id: number; emotions: string }>("SELECT id, emotions FROM moods ORDER BY id;");
  for (const row of rows) {
    let parsed: unknown;
    try {
      parsed = JSON.parse(row.emotions);
    } catch {
      continue;
    }
    if (!Array.isArray(parsed)) continue;
    const emotions = parsed.map(parseEmotionItem).filter((item): item is Emotion => item !== null);
    if (!emotions.some(({ name }) => normalize(name) === target)) continue;

    const rewritten = emotions.map((emotion) => {
      if (normalize(emotion.name) !== target) return emotion;
      return update.type === "rename"
        ? { ...emotion, name: update.newName.trim() }
        : { ...emotion, category: update.category };
    });
    await db.runAsync("UPDATE moods SET emotions = ? WHERE id = ?;", serializeEmotions(rewritten), row.id);
    await linkEmotionsToMood(db, row.id, rewritten);
    updated++;
  }
  return { updated };
}

type History = {
  /** Rows of the emotions table before the update. */
  known?: Emotion[];
  /** The emotions column of each entry: a raw string, or a value to serialize. */
  entries: (string | unknown[])[];
};

/** Links the known feelings of each entry, so stale and missing links both occur. */
function seed({ known = [], entries }: History) {
  mockDb.__reset();
  const ids = known.map((emotion) => mockDb.__addEmotion(emotion).id);
  entries.forEach((entry, index) => {
    const mood = mockDb.__addMood({
      mood: index % 11,
      note: `entry ${index}`,
      timestamp: 1705320000000 - index,
      context_tags: '["Work"]',
      emotions: typeof entry === "string" ? entry : JSON.stringify(entry),
    });
    if (ids.length) mockDb.__addMoodEmotion(mood.id, ids[index % ids.length]);
  });
}

async function expectSameAsOneByOne(update: EmotionHistoricalUpdate, history: History) {
  seed(history);
  const expected = await runInTransaction((db) => updateOneByOne(db, update));
  const tables = await readTables();

  seed(history);
  expect(await applyEmotionHistoricalUpdate(update)).toEqual(expected);
  expect(await readTables()).toEqual(tables);
  return expected.updated;
}

describe("applyEmotionHistoricalUpdate", () => {
  beforeEach(() => {
    mockDb.__reset();
    vi.clearAllMocks();
  });

  const everyday: History = {
    known: [feeling("Calm", "positive"), feeling("Sad", "negative"), feeling("Unused")],
    entries: [
      [{ ...feeling("Calm", "positive"), energy: "low" }, feeling("Sad", "negative")],
      [feeling("Sad", "negative")],
      [],
      [feeling("Tired", "negative"), feeling("Calm", "positive")],
    ],
  };

  it.each<[string, EmotionHistoricalUpdate, History, number]>([
    ["a rename", rename("Calm", "Settled"), everyday, 2],
    ["a category change", recategorise("Calm", "neutral"), everyday, 2],
    ["surrounding spaces", rename("  Calm ", " Settled "), everyday, 2],
    ["no matching entry", rename("Unused", "Spare"), everyday, 0],
    ["a category for an unknown feeling", recategorise("Brand new", "positive"), everyday, 0],
    ["a case-only rename", rename("Calm", "CALM"), everyday, 2],
    ["repeated and mixed-case feelings", rename("calm", "Settled"), {
      known: [feeling("Calm", "positive")],
      entries: [
        [feeling("Calm", "positive"), feeling("CALM", "negative"), feeling("calm")],
        [feeling("Settled", "negative"), feeling("Calm", "positive")],
      ],
    }, 2],
    ["co-occurring feelings with conflicting categories", recategorise("Calm", "neutral"), {
      known: [feeling("Calm", "positive"), feeling("Happy", "positive")],
      entries: [
        [feeling("Calm", "positive"), feeling("happy", "positive")],
        [feeling("Happy", "negative"), feeling("Calm", "positive")],
        [feeling("happy", "positive"), feeling("Calm", "positive"), feeling("HAPPY", "neutral")],
        [feeling("HAPPY", "negative")],
      ],
    }, 3],
    ["feelings missing from the emotions table", rename("Calm", "Settled"), {
      entries: [[feeling("Sad", "negative"), feeling("Calm", "positive")], [feeling("Calm"), feeling("New")]],
    }, 2],
    // JS lower-cases Ä and İ; SQLite's NOCASE folds ASCII only.
    ["non-ASCII case in entries", rename("ärger", "Wut"), {
      known: [feeling("Ärger", "negative"), feeling("ärger")],
      entries: [[feeling("ÄRGER", "negative"), feeling("Müde")], [feeling("ärger"), feeling("MÜDE", "negative")]],
    }, 2],
    ["a non-ASCII case-only rename", rename("ärger", "Ärger"), {
      known: [feeling("ärger", "negative")],
      entries: [[feeling("ärger", "negative")], [feeling("İyi"), feeling("ÄRGER", "positive")]],
    }, 2],
    ["quotes, backslashes, wildcards and escaped names", rename('a "b" \\ %_\'?', "c:\\new \"x\" 😀"), {
      known: [feeling('a "b" \\ %_\'?', "negative")],
      entries: [
        [feeling('A "B" \\ %_\'?', "negative"), feeling("O'Brien")],
        String.raw`[{"name":"\u0061 \"b\" \\ %_'?","category":"positive"}]`,
        [feeling('a "b" \\ xx\'?')],
      ],
    }, 2],
    ["legacy text feelings and malformed entries", rename("Calm", "Settled"), {
      known: [feeling("Calm", "positive")],
      entries: [
        ["Calm", "Happy", "", 7, null, { category: "positive" }, { name: " calm " }],
        '["Calm"', "", "null", '{"name":"Calm"}', '"Calm"',
        [["Calm"], "Sad"],
      ],
    }, 1],
    ["more than 50 feelings in an entry", rename("Feeling 55", "Renamed"), {
      entries: [Array.from({ length: 60 }, (_, i) => feeling(`Feeling ${i}`)), [feeling("feeling 55", "positive")]],
    }, 2],
    ["very long names", rename("Calm", "Settled"), {
      entries: Array.from({ length: 7 }, (_, i) => [feeling("Calm"), feeling(`${i}`.repeat(i === 3 ? 600_000 : 100_000))]),
    }, 7],
  ])("stores the same as updating one by one: %s", async (_name, update, history, updated) => {
    expect(await expectSameAsOneByOne(update, history)).toBe(updated);
  });

  // A batch holds 499 entries: one exactly full, and one that spills over.
  it.each([499, 500])(
    "stores the same as updating one by one across batches: %i entries",
    async (count) => {
      const categories = ["positive", "negative", "neutral"] as const;
      const history: History = {
        known: [feeling("Mix 1"), feeling("Calm", "positive")],
        entries: Array.from({ length: count }, (_, i) => [
          ...Array.from({ length: i % 5 }, (_, j) => feeling(j % 2 ? `Mix ${j}` : `mIX ${(i + j) % 9}`, categories[(i >> 6) % 3])),
          feeling("Calm", "positive"),
        ]),
      };
      expect(await expectSameAsOneByOne(rename("Calm", "Settled"), history)).toBe(count);
    },
    HEAVY_TEST_TIMEOUT_MS
  );

  it("changes nothing when the new name belongs to another feeling", async () => {
    seed(everyday);
    const before = await readTables();
    await expect(applyEmotionHistoricalUpdate(rename("Calm", "sad"))).rejects.toThrow(
      "An emotion with this name already exists"
    );
    expect(await readTables()).toEqual(before);
  });

  it("changes nothing when an affected entry holds an unknown category", async () => {
    seed({
      known: [feeling("Calm", "positive")],
      entries: [
        [feeling("Calm", "positive"), feeling("Odd")],
        [feeling("Calm", "positive"), { name: "Odd", category: "strange" }],
        [feeling("Calm", "positive"), feeling("Odd")],
      ],
    });
    const before = await readTables();
    await expect(applyEmotionHistoricalUpdate(rename("Calm", "Settled"))).rejects.toThrow("CHECK constraint failed");
    expect(await readTables()).toEqual(before);
  });

  const large: History = {
    known: [feeling("Calm", "positive"), feeling("Sad", "negative"), feeling("Tired", "negative")],
    entries: Array.from({ length: 600 }, () => [
      feeling("Calm", "positive"), feeling("Sad", "negative"), feeling("Tired", "negative"),
    ]),
  };

  it("restores everything when the last batch fails", async () => {
    seed(large);
    const before = await readTables();
    await mockDb.execAsync(
      "CREATE TEMP TRIGGER reject_late_link BEFORE INSERT ON mood_emotions WHEN NEW.mood_id = 600 BEGIN SELECT RAISE(ABORT, 'injected late failure'); END;"
    );
    try {
      await expect(applyEmotionHistoricalUpdate(rename("Calm", "Settled"))).rejects.toThrow("injected late failure");
    } finally {
      await mockDb.execAsync("DROP TRIGGER reject_late_link;");
    }
    expect(await readTables()).toEqual(before);
    // The write queue still accepts the retry.
    expect(await applyEmotionHistoricalUpdate(rename("Calm", "Settled"))).toEqual({ updated: 600 });
  }, HEAVY_TEST_TIMEOUT_MS);

  it("does not run statements per entry", async () => {
    seed(large);
    vi.clearAllMocks();
    await applyEmotionHistoricalUpdate(rename("Calm", "Settled"));

    // Two conflict lookups, plus a lookup for each of the three feelings.
    expect(mockDb.getFirstAsync).toHaveBeenCalledTimes(5);
    expect(mockDb.getAllAsync).toHaveBeenCalledTimes(1);
    // The rename and three categories; then two batches (499 and 101
    // entries), each with one UPDATE and one DELETE, and 3 and 1 link INSERTs.
    expect(mockDb.runAsync).toHaveBeenCalledTimes(4 + 2 * 2 + 4);
    // SQLite may be built to accept no more than 999 bound values.
    expect(Math.max(...mockDb.runAsync.mock.calls.map((call) => call.length - 1))).toBeLessThanOrEqual(999);
  });
});
