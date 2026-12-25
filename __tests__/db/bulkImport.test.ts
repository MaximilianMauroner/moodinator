import { beforeEach, describe, expect, it, vi } from "vitest";

import { importMoods } from "../../db/moods/importExport";
import { insertMoodRow, insertMoodRows, type MoodRowValues } from "../../db/moods/repository";
import { CURRENT_MOOD_SCALE_SNAPSHOT } from "../../db/moods/serialization";
import type { Emotion } from "../../db/types";
import { runInTransaction } from "../../db/writeQueue";
import { createMockDb } from "./mockClient";

const mockDb = createMockDb();

vi.mock("../../db/client", () => ({
  getDb: vi.fn(() => Promise.resolve(mockDb)),
}));

const feeling = (name: string, category: Emotion["category"] = "neutral"): Emotion => ({ name, category });

function row(overrides: Partial<MoodRowValues> = {}): MoodRowValues {
  return {
    mood: 5,
    note: null,
    timestamp: 1705320000000,
    utcOffsetMinutes: -60,
    emotions: [],
    contextTags: [],
    contextWith: [],
    contextDoing: [],
    energy: null,
    moodScale: CURRENT_MOOD_SCALE_SNAPSHOT,
    basedOnEntryId: null,
    ...overrides,
  };
}

/** Every stored value, with rowids so insertion order counts too. */
async function readTables() {
  const read = (sql: string) => mockDb.getAllAsync(sql);
  return {
    moods: await read("SELECT rowid, * FROM moods ORDER BY rowid"),
    emotions: await read("SELECT rowid, * FROM emotions ORDER BY rowid"),
    links: await read("SELECT rowid, * FROM mood_emotions ORDER BY rowid"),
    sequences: await read("SELECT * FROM sqlite_sequence ORDER BY name"),
  };
}

/** Earlier history, so ids do not start at 1 and some feelings already exist. */
function seedEarlierHistory() {
  mockDb.__reset();
  mockDb.__addEmotion({ name: "Calm", category: "negative" });
  mockDb.__addEmotion({ name: "Unused", category: "positive" });
  const old = mockDb.__addMood({ mood: 1, note: "old", timestamp: 1700000000000 });
  mockDb.__addMoodEmotion(old.id, 1);
}

async function expectSameAsOneByOne(rows: MoodRowValues[]) {
  seedEarlierHistory();
  await runInTransaction(async (db) => {
    for (const values of rows) await insertMoodRow(db, values);
  });
  const oneByOne = await readTables();
  expect(oneByOne.moods).toHaveLength(rows.length + 1);

  seedEarlierHistory();
  await runInTransaction((db) => insertMoodRows(db, rows));
  expect(await readTables()).toEqual(oneByOne);
}

describe("insertMoodRows", () => {
  beforeEach(() => mockDb.__reset());

  it.each<[string, MoodRowValues[]]>([
    ["no rows", []],
    ["one row without feelings", [row()]],
    ["every column", [
      row({
        mood: 0, note: "", timestamp: 0, utcOffsetMinutes: null, energy: 0, basedOnEntryId: 41,
        emotions: [{ ...feeling("Calm", "positive"), energy: "low" }],
        contextTags: ["Work", "it's; -- ?"], contextWith: ["Partner"], contextDoing: ["[odd", "Walking"],
        moodScale: { version: 2, min: 0, max: 10, lowerIsBetter: false },
      }),
      row({ mood: 10, note: "O'Brien \"quoted\" ?\n", utcOffsetMinutes: 840, energy: 10 }),
    ]],
    ["a feeling repeated in one entry", [
      row({ emotions: [feeling("Sad"), feeling("Sad", "negative"), feeling("SAD", "positive")] }),
    ]],
    ["mixed case with conflicting categories", [
      row({ emotions: [feeling("happy", "positive"), feeling("CALM", "positive")] }),
      row({ emotions: [feeling("Happy", "negative")] }),
      row({ emotions: [feeling("happy", "positive"), feeling("calm", "neutral")] }),
      row({ emotions: [feeling("HAPPY", "neutral"), feeling("happy", "neutral")] }),
    ]],
    // NOCASE folds ASCII only, so Ä and ä are two feelings; İ and ß change length in JS.
    ["unicode names", [
      row({ note: "Grüße 👩‍👩‍👧 مرحبا", emotions: [feeling("Ärger", "negative"), feeling("ärger"), feeling("😀 joy")] }),
      row({ emotions: [feeling("İyi"), feeling("i̇yi", "positive"), feeling("Spaß"), feeling("SPASS"), feeling("e\u0301"), feeling("é")] }),
      row({ emotions: [feeling("ÄRGER", "positive"), feeling("😀 JOY", "positive"), feeling("\ud800"), feeling("\ufffd", "negative")] }),
    ]],
    ["more than 50 feelings and tags", [
      row({
        emotions: Array.from({ length: 60 }, (_, i) => feeling(`Feeling ${i}`)),
        contextTags: Array.from({ length: 60 }, (_, i) => `Tag ${i}`),
      }),
      row({ emotions: [feeling("feeling 55", "positive")] }),
    ]],
    ["very long notes", [
      row({ note: "a" }),
      row({ note: "ü".repeat(600_000), emotions: [feeling("Calm")] }),
      ...Array.from({ length: 5 }, (_, i) => row({ note: String(i).repeat(100_000), emotions: [feeling(`N${i}`)] })),
    ]],
  ])("stores the same as saving one by one: %s", async (_name, rows) => {
    await expectSameAsOneByOne(rows);
  });

  it.each([89, 90, 91, 180, 181])(
    "stores the same as saving one by one across statement boundaries: %i rows",
    async (count) => {
      const categories = ["positive", "negative", "neutral"] as const;
      await expectSameAsOneByOne(
        Array.from({ length: count }, (_, i) =>
          row({
            mood: i % 11,
            note: `note ${i}`,
            timestamp: 1705320000000 - i,
            emotions: Array.from({ length: i % 14 }, (_, j) =>
              feeling(j % 2 ? `Mix ${j}` : `mIX ${(i + j) % 9}`, categories[(i + j) % 3])),
          })
        )
      );
    }
  );
});

describe("bulk replacement import", () => {
  beforeEach(() => {
    mockDb.__reset();
    vi.clearAllMocks();
  });

  const history = (count: number) =>
    Array.from({ length: count }, (_, i) => ({
      mood: i % 11,
      note: `entry ${i}`,
      timestamp: 1705320000000 - i,
      emotions: ["Calm", "Happy", "Sad"].map((name) => feeling(name)),
    }));

  it("restores the old history when a later batch fails", async () => {
    seedEarlierHistory();
    const before = await readTables();
    const entries = history(250);
    entries[200].note = "fail";
    entries[0].emotions.push(feeling("Brand new"));
    await mockDb.execAsync(
      "CREATE TEMP TRIGGER reject_late_mood BEFORE INSERT ON moods WHEN NEW.note = 'fail' BEGIN SELECT RAISE(ABORT, 'injected late failure'); END;"
    );
    try {
      await expect(importMoods(JSON.stringify(entries))).rejects.toThrow(
        "Import failed: injected late failure"
      );
      // The first batches were written before the failure.
      expect(mockDb.runAsync.mock.calls.filter(([sql]) => sql.startsWith("INSERT INTO moods"))).toHaveLength(3);
      expect(await readTables()).toEqual(before);
    } finally {
      await mockDb.execAsync("DROP TRIGGER reject_late_mood;");
    }
  });

  it("restores the old history when linking feelings fails", async () => {
    seedEarlierHistory();
    const before = await readTables();
    await mockDb.execAsync(
      "CREATE TEMP TRIGGER reject_late_link BEFORE INSERT ON mood_emotions WHEN NEW.mood_id > 150 BEGIN SELECT RAISE(ABORT, 'injected link failure'); END;"
    );
    try {
      await expect(importMoods(JSON.stringify(history(250)))).rejects.toThrow("injected link failure");
      expect(await readTables()).toEqual(before);
    } finally {
      await mockDb.execAsync("DROP TRIGGER reject_late_link;");
    }
  });

  it("does not run statements per entry or per link", async () => {
    const result = await importMoods(JSON.stringify(history(900)));
    expect(result).toEqual({ imported: 900, skipped: 0, errors: [] });

    const statements =
      mockDb.runAsync.mock.calls.length +
      mockDb.getFirstAsync.mock.calls.length +
      mockDb.getAllAsync.mock.calls.length;
    // 2 deletes, 10 mood inserts, 10 link inserts, and 3 for each of 3 new
    // feelings. One entry at a time needed 9,905.
    expect(statements).toBe(31);
    for (const [, ...params] of mockDb.runAsync.mock.calls) {
      expect(params.length).toBeLessThanOrEqual(999);
    }
    expect(mockDb.__getMoodEmotions()).toHaveLength(2700);
  });
});
