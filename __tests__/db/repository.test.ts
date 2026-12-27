import { vi } from "vitest";

/**
 * Tests for database repository functions.
 * These tests run production SQL against an in-memory SQLite database.
 */

import { createMockDb } from "./mockClient";

// Import after mocking
import {
  insertMood,
  insertMoodEntry,
  getAllMoods,
  deleteMood,
  updateMoodNote,
  updateMoodTimestamp,
  updateMoodEntry,
  getMoodCount,
  getContextTagsFromMoods,
  getEmotionsFromMoods,
  hasMoodBeenLoggedToday,
  updateEmotionCategoryInMoods,
} from "../../db/moods/repository";
import { toMoodEntry } from "../../db/moods/serialization";

// Mock the database client module
const mockDb = createMockDb();

vi.mock("../../db/client", () => ({
  getDb: vi.fn(() => Promise.resolve(mockDb)),
}));

describe("Repository", () => {
  beforeEach(() => {
    mockDb.__reset();
    vi.clearAllMocks();
  });

  describe("insertMood", () => {
    it("inserts a basic mood entry", async () => {
      const result = await insertMood(7);

      expect(result.mood).toBe(7);
      expect(result.id).toBe(1);
      expect(result.note).toBeNull();
      expect(mockDb.withTransactionAsync).toHaveBeenCalledTimes(1);
      expect(mockDb.__getMoods()).toHaveLength(1);
    });

    it("persists forwarded note and metadata with emotion links", async () => {
      const metadata = {
        emotions: [{ name: "Happy", category: "positive" as const }],
        contextTags: ["work"],
        energy: 7,
        timestamp: 1705320000000,
      };
      const result = await insertMood(8, "Test note", metadata);

      expect(result).toMatchObject({ mood: 8, note: "Test note", ...metadata });
      expect(mockDb.__getEmotions()).toEqual([
        { id: 1, name: "Happy", category: "positive" },
      ]);
      expect(mockDb.__getMoodEmotions()).toEqual([
        { mood_id: result.id, emotion_id: 1 },
      ]);
    });

    it("rolls back on error", async () => {
      mockDb.runAsync.mockRejectedValueOnce(new Error("DB Error"));

      await expect(insertMood(7)).rejects.toThrow("DB Error");
      // The rollback is observable: a failed insert leaves no row behind.
      expect(mockDb.__getMoods()).toHaveLength(0);
    });
  });

  describe("insertMoodEntry", () => {
    it("persists a complete mood entry with its scale and emotion links", async () => {
      const entry = {
        mood: 6,
        note: "Test",
        emotions: [{ name: "Calm", category: "positive" as const }],
        contextTags: ["home"],
        energy: 5,
      };

      const result = await insertMoodEntry(entry);

      expect(result).toMatchObject({ id: 1, ...entry });
      expect(result.moodScale).toEqual({
        version: 1,
        min: 0,
        max: 10,
        lowerIsBetter: true,
      });
      expect(mockDb.__getEmotions()).toEqual([
        { id: 1, name: "Calm", category: "positive" },
      ]);
      expect(mockDb.__getMoodEmotions()).toEqual([
        { mood_id: result.id, emotion_id: 1 },
      ]);
    });

    it("does not create speculative media and location columns", async () => {
      const result = await insertMoodEntry({ mood: 6 });
      const [row] = mockDb.__getMoods();

      expect(result).not.toHaveProperty("photos");
      expect(result).not.toHaveProperty("location");
      expect(result).not.toHaveProperty("voiceMemos");
      expect(row).not.toHaveProperty("photos_json");
      expect(row).not.toHaveProperty("location_json");
      expect(row).not.toHaveProperty("voice_memos_json");
    });
  });

  describe("getAllMoods", () => {
    it("returns empty array when no moods", async () => {
      const result = await getAllMoods();
      expect(result).toEqual([]);
    });

    it("returns all moods sorted by timestamp DESC", async () => {
      mockDb.__addMood({ mood: 5, timestamp: 1000 });
      mockDb.__addMood({ mood: 7, timestamp: 3000 });
      mockDb.__addMood({ mood: 3, timestamp: 2000 });

      const result = await getAllMoods();

      expect(result).toHaveLength(3);
      expect(result[0].timestamp).toBe(3000);
      expect(result[1].timestamp).toBe(2000);
      expect(result[2].timestamp).toBe(1000);
    });

    it("deserializes emotions correctly", async () => {
      mockDb.__addMood({
        mood: 5,
        emotions: '[{"name":"Happy","category":"positive"}]',
      });

      const result = await getAllMoods();

      expect(result[0].emotions).toEqual([{ name: "Happy", category: "positive" }]);
    });
  });

  describe("deleteMood", () => {
    it("deletes mood by id", async () => {
      mockDb.__addMood({ mood: 5 });

      await deleteMood(1);

      const moods = mockDb.__getMoods();
      expect(moods).toHaveLength(0);
    });

    it("returns changes count", async () => {
      mockDb.__addMood({ mood: 5 });

      const result = await deleteMood(1);

      expect(result.changes).toBe(1);
    });
  });

  describe("updateMoodNote", () => {
    it("updates note for existing mood", async () => {
      mockDb.__addMood({ mood: 5, note: "Original" });

      const result = await updateMoodNote(1, "Updated note");

      expect(result).toBeDefined();
      expect(result?.note).toBe("Updated note");
    });

    it("returns undefined for non-existent mood", async () => {
      const result = await updateMoodNote(999, "Note");
      expect(result).toBeUndefined();
    });
  });

  describe("updateMoodTimestamp", () => {
    it("updates timestamp for existing mood", async () => {
      mockDb.__addMood({ mood: 5, timestamp: 1000 });

      const result = await updateMoodTimestamp(1, 2000);

      expect(result).toBeDefined();
      expect(result?.timestamp).toBe(2000);
    });
  });

  describe("updateMoodEntry", () => {
    it("returns current entry when no updates provided", async () => {
      mockDb.__addMood({ mood: 5 });

      const result = await updateMoodEntry(1, {});

      expect(result).toBeDefined();
      expect(result?.mood).toBe(5);
    });

    it("persists multiple updated fields and replaces old emotion links", async () => {
      const original = await insertMoodEntry({
        mood: 5,
        note: "Original",
        emotions: [{ name: "Calm", category: "neutral" }],
      });
      const updates = {
        mood: 7,
        note: "Updated",
        energy: 8,
        emotions: [{ name: "Happy", category: "positive" as const }],
      };
      const result = await updateMoodEntry(original.id, updates);

      expect(result).toMatchObject({ id: original.id, ...updates });
      expect(mockDb.__getMoods()).toEqual([
        expect.objectContaining({
          ...updates,
          emotions: JSON.stringify(updates.emotions),
        }),
      ]);
      expect(mockDb.__getEmotions()).toEqual([
        { id: 1, name: "Calm", category: "neutral" },
        { id: 2, name: "Happy", category: "positive" },
      ]);
      expect(mockDb.__getMoodEmotions()).toEqual([
        { mood_id: original.id, emotion_id: 2 },
      ]);
    });

    it("uses transaction for updates", async () => {
      mockDb.__addMood({ mood: 5 });

      await updateMoodEntry(1, { mood: 7 });

      expect(mockDb.withTransactionAsync).toHaveBeenCalledTimes(1);
      expect(mockDb.__getMoods()[0].mood).toBe(7);
    });

    it("rolls back on error", async () => {
      mockDb.__addMood({ mood: 5 });
      mockDb.runAsync.mockRejectedValueOnce(new Error("Update failed"));

      await expect(updateMoodEntry(1, { mood: 7 })).rejects.toThrow(
        "Update failed"
      );
      // The rollback is observable: the stored rating is unchanged.
      expect(mockDb.__getMoods()[0].mood).toBe(5);
    });
  });

  describe("getMoodCount", () => {
    it("returns 0 when no moods", async () => {
      const result = await getMoodCount();
      expect(result).toBe(0);
    });

    it("returns correct count", async () => {
      mockDb.__addMood({ mood: 5 });
      mockDb.__addMood({ mood: 7 });
      mockDb.__addMood({ mood: 3 });

      const result = await getMoodCount();
      expect(result).toBe(3);
    });
  });

  describe("Emotion List maintenance", () => {
    it("does not rewrite historical mood emotions when updating an emotion category", async () => {
      mockDb.__addMood({
        mood: 5,
        emotions: '[{"name":"Calm","category":"neutral"}]',
      });

      const result = await updateEmotionCategoryInMoods("Calm", "positive");

      expect(result.updated).toBe(0);
      expect(mockDb.__getMoods()[0].emotions).toBe(
        '[{"name":"Calm","category":"neutral"}]'
      );
    });

    it("preserves historical emotions on a mood snapshot even when the emotions table has no matching row", () => {
      const row = {
        id: 1,
        mood: 5,
        note: null,
        timestamp: 1_700_000_000_000,
        emotions: '[{"name":"Calm","category":"positive"}]',
        context_tags: "[]",
        energy: null,
        mood_scale_json: null,
        photos_json: "[]",
        location_json: null,
        voice_memos_json: "[]",
        based_on_entry_id: null,
      };

      const entry = toMoodEntry(row);

      expect(entry.emotions).toEqual([{ name: "Calm", category: "positive" }]);
    });

    it("preserves historical context tags on a mood snapshot regardless of current context tag list", () => {
      const row = {
        id: 2,
        mood: 4,
        note: null,
        timestamp: 1_700_000_000_000,
        emotions: "[]",
        context_tags: '["Home","Work"]',
        energy: null,
        mood_scale_json: null,
        photos_json: "[]",
        location_json: null,
        voice_memos_json: "[]",
        based_on_entry_id: null,
      };

      const entry = toMoodEntry(row);

      expect(entry.contextTags).toEqual(["Home", "Work"]);
    });

    it("extracts unique history emotions using the most recent saved category", async () => {
      mockDb.__addMood({
        timestamp: 1000,
        emotions: JSON.stringify([{ name: "Calm", category: "neutral" }]),
      });
      mockDb.__addMood({
        timestamp: 3000,
        emotions: JSON.stringify([{ name: "calm", category: "positive" }]),
      });
      mockDb.__addMood({
        timestamp: 2000,
        emotions: JSON.stringify(["Legacy"]),
      });
      mockDb.__addMood({
        timestamp: 4000,
        emotions: "not valid json",
      });

      await expect(getEmotionsFromMoods()).resolves.toEqual([
        { name: "calm", category: "positive" },
        { name: "Legacy", category: "neutral" },
      ]);
    });

    it("extracts unique history context tags and skips malformed snapshots", async () => {
      mockDb.__addMood({
        timestamp: 1000,
        context_tags: JSON.stringify([" Home ", "Work"]),
      });
      mockDb.__addMood({
        timestamp: 3000,
        context_tags: JSON.stringify(["home", "Social"]),
      });
      mockDb.__addMood({
        timestamp: 4000,
        context_tags: "not valid json",
      });

      await expect(getContextTagsFromMoods()).resolves.toEqual([
        "home",
        "Social",
        "Work",
      ]);
    });
  });

  describe("hasMoodBeenLoggedToday", () => {
    afterEach(() => {
      vi.useRealTimers();
    });

    it("does not include tomorrow if midnight passes while building the query", async () => {
      const midnight = new Date(2026, 5, 10).getTime();
      mockDb.__addMood({ mood: 5, timestamp: midnight });
      let now = midnight - 1;
      vi.stubGlobal("Date", new Proxy(Date, {
        construct(target, args) {
          return args.length ? Reflect.construct(target, args) : new target(now++);
        },
      }));
      try {
        expect(await hasMoodBeenLoggedToday()).toBe(false);
      } finally {
        vi.unstubAllGlobals();
      }
    });

    it("returns false when no moods today", async () => {
      vi.useFakeTimers({ toFake: ["Date"], now: new Date(2026, 9, 25, 23, 30) });
      const yesterday = new Date(2026, 9, 24, 23, 59, 59, 999).getTime();
      mockDb.__addMood({ mood: 5, timestamp: yesterday });

      const result = await hasMoodBeenLoggedToday();
      expect(result).toBe(false);
    });

    it("returns true when mood logged today", async () => {
      vi.useFakeTimers({ toFake: ["Date"], now: new Date(2026, 9, 25, 23, 30) });
      mockDb.__addMood({ mood: 5, timestamp: new Date(2026, 9, 25).getTime() });

      const result = await hasMoodBeenLoggedToday();
      expect(result).toBe(true);
    });
  });
});

describe("SQLite query and transaction behavior", () => {
  beforeEach(() => mockDb.__reset());

  it("returns no latest entry for an empty database", async () => {
    const { getLatestMood } = await import("../../db/moods/repository");
    expect(await getLatestMood()).toBeNull();
  });

  it("returns the newest entry and breaks timestamp ties by ID with one bounded query", async () => {
    const { getLatestMood } = await import("../../db/moods/repository");
    mockDb.__addMood({ timestamp: 300 });
    const newest = mockDb.__addMood({ timestamp: 300, mood: 2 });
    mockDb.__addMood({ timestamp: 100 });
    mockDb.getFirstAsync.mockClear();
    mockDb.getAllAsync.mockClear();
    expect(await getLatestMood()).toMatchObject({ id: newest.id, mood: 2, timestamp: 300 });
    expect(mockDb.getFirstAsync).toHaveBeenCalledExactlyOnceWith(
      "SELECT * FROM moods ORDER BY timestamp DESC, id DESC LIMIT 1;"
    );
    expect(mockDb.getAllAsync).not.toHaveBeenCalled();
  });

  it("returns ascending entries within each calendar day and excludes the next month", async () => {
    const { getMoodsByMonth } = await import("../../db/moods/repository");
    const late = mockDb.__addMood({ timestamp: new Date(2024, 0, 3, 18).getTime() });
    const early = mockDb.__addMood({ timestamp: new Date(2024, 0, 3, 8).getTime() });
    mockDb.__addMood({ timestamp: new Date(2024, 1, 1).getTime() });
    const result = await getMoodsByMonth(2024, 0);
    expect([...result.keys()]).toEqual([3]);
    expect(result.get(3)?.map((entry) => entry.id)).toEqual([early.id, late.id]);
  });

  it("applies pagination in SQLite and reports the final page", async () => {
    const { getMoodsPaginated } = await import("../../db/moods/repository");
    for (const timestamp of [100, 300, 200]) mockDb.__addMood({ timestamp });
    const result = await getMoodsPaginated({ limit: 2, offset: 1 });
    expect(result.data.map((entry) => entry.timestamp)).toEqual([200, 100]);
    expect(result.total).toBe(3);
    expect(result.hasMore).toBe(false);
  });

  it("rolls back a mood and its emotion writes after a link constraint failure", async () => {
    await mockDb.execAsync(`CREATE TEMP TRIGGER reject_link BEFORE INSERT ON mood_emotions BEGIN SELECT RAISE(ABORT, 'injected link failure'); END;`);
    try {
      await expect(insertMoodEntry({ mood: 4, emotions: [{ name: "Hopeful", category: "positive" }] })).rejects.toThrow("injected link failure");
      expect(mockDb.__getMoods()).toEqual([]);
      expect(mockDb.__getEmotions()).toEqual([]);
      expect(mockDb.__getMoodEmotions()).toEqual([]);
    } finally {
      await mockDb.execAsync("DROP TRIGGER reject_link;");
    }
  });

  it("restores mood fields and old emotion links when an update fails", async () => {
    const original = await insertMoodEntry({ mood: 2, emotions: [{ name: "Calm", category: "positive" }] });
    const before = { moods: mockDb.__getMoods(), emotions: mockDb.__getEmotions(), links: mockDb.__getMoodEmotions() };
    await mockDb.execAsync(`CREATE TEMP TRIGGER reject_update_link BEFORE INSERT ON mood_emotions BEGIN SELECT RAISE(ABORT, 'injected update failure'); END;`);
    try {
      await expect(updateMoodEntry(original.id, { mood: 8, emotions: [{ name: "Sad", category: "negative" }] })).rejects.toThrow("injected update failure");
      expect(mockDb.__getMoods()).toEqual(before.moods);
      expect(mockDb.__getEmotions()).toEqual(before.emotions);
      expect(mockDb.__getMoodEmotions()).toEqual(before.links);
    } finally {
      await mockDb.execAsync("DROP TRIGGER reject_update_link;");
    }
  });

  it("enforces declared foreign keys and cascades when foreign keys are enabled", async () => {
    await mockDb.execAsync("PRAGMA foreign_keys = ON;");
    try {
      const mood = mockDb.__addMood({});
      const emotion = mockDb.__addEmotion({ name: "Calm", category: "positive" });
      mockDb.__addMoodEmotion(mood.id, emotion.id);
      await expect(mockDb.runAsync("INSERT INTO mood_emotions VALUES (?, ?)", mood.id + 1, emotion.id)).rejects.toThrow(/FOREIGN KEY/);
      await deleteMood(mood.id);
      expect(mockDb.__getMoodEmotions()).toEqual([]);
      expect(mockDb.__getEmotions()).toHaveLength(1);
    } finally {
      await mockDb.execAsync("PRAGMA foreign_keys = OFF;");
    }
  });
});
