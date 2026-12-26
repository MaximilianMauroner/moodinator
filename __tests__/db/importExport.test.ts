import { vi } from "vitest";

/**
 * Tests for import/export functionality.
 */

import { createMockDb } from "./mockClient";

// Import after mocking
import {
  exportMoods,
  importMoods,
  importOldBackup,
  previewImportMoods,
} from "../../db/moods/importExport";
import { linkEmotionsToMood } from "../../db/moods/emotions";
import type { MoodEntry } from "../../db/types";

// Mock the database client module
const mockDb = createMockDb();
const higherIsBetterScale = {
  version: 2,
  min: 0,
  max: 10,
  lowerIsBetter: false,
};

vi.mock("../../db/client", () => ({
  getDb: vi.fn(() => Promise.resolve(mockDb)),
}));

// Keep real emotion SQL, with spies for orchestration assertions and failures.
vi.mock("../../db/moods/emotions", async (importOriginal) => {
  const actual = await importOriginal<typeof import("../../db/moods/emotions")>();
  return {
    ...actual,
    linkEmotionsToMood: vi.fn(actual.linkEmotionsToMood),
    upsertEmotionCategory: vi.fn(actual.upsertEmotionCategory),
  };
});

describe("Import/Export", () => {
  beforeEach(() => {
    mockDb.__reset();
    vi.clearAllMocks();
  });

  describe("exportMoods", () => {
    it("exports empty array when no moods", async () => {
      const result = await exportMoods();
      expect(JSON.parse(result)).toEqual([]);
    });

    it("exports moods with supported launch fields", async () => {
      mockDb.__addMood({
        mood: 7,
        note: "Great day",
        timestamp: 1705320000000,
        emotions: '[{"name":"Happy","category":"positive"}]',
        context_tags: '["work"]',
        context_with: "Colleagues",
        context_doing: "Working",
        energy: 8,
        based_on_entry_id: 12,
      });

      const result = await exportMoods();
      const parsed = JSON.parse(result);

      expect(parsed).toHaveLength(1);
      expect(parsed[0]).toEqual({
        timestamp: 1705320000000,
        mood: 7,
        emotions: [{ name: "Happy", category: "positive" }],
        context: ["work"],
        contextTags: ["work"],
        contextWith: "Colleagues",
        contextDoing: "Working",
        energy: 8,
        note: "Great day",
        notes: "Great day",
        moodScale: {
          version: 1,
          min: 0,
          max: 10,
          lowerIsBetter: true,
        },
        basedOnEntryId: 12,
        utcOffsetMinutes: null,
      });
    });

    it("exports the stored mood scale reference per entry", async () => {
      mockDb.__addMood({
        mood: 9,
        timestamp: 1705320000000,
        mood_scale_json: JSON.stringify(higherIsBetterScale),
      });

      const result = await exportMoods();
      const parsed = JSON.parse(result);

      expect(parsed[0].moodScale).toEqual(higherIsBetterScale);
    });

    it("exports multiple moods", async () => {
      mockDb.__addMood({ mood: 5, timestamp: 1000 });
      mockDb.__addMood({ mood: 7, timestamp: 2000 });

      const result = await exportMoods();
      const parsed = JSON.parse(result);

      expect(parsed).toHaveLength(2);
    });

    it("exports moods within date range", async () => {
      mockDb.__addMood({ mood: 5, timestamp: 1000 });
      mockDb.__addMood({ mood: 7, timestamp: 2000 });
      mockDb.__addMood({ mood: 3, timestamp: 3000 });

      const result = await exportMoods({ startDate: 1500, endDate: 2500 });
      const parsed = JSON.parse(result);

      expect(parsed).toHaveLength(1);
      expect(parsed[0].mood).toBe(7);
    });
  });

  describe("importMoods", () => {
    it("replaces existing mood entries instead of appending to them", async () => {
      mockDb.__addMood({ mood: 9, timestamp: 1000 });

      const result = await importMoods(
        JSON.stringify([{ mood: 2, timestamp: 1705320000000 }])
      );

      expect(result.imported).toBe(1);
      expect(mockDb.__getMoods()).toHaveLength(1);
      expect(mockDb.__getMoods()[0]).toMatchObject({
        mood: 2,
        timestamp: 1705320000000,
      });
    });

    it("clears stale mood emotion links before importing replacement data", async () => {
      const mood = mockDb.__addMood({ mood: 9 });
      const emotion = mockDb.__addEmotion({ name: "Stale", category: "negative" });
      mockDb.__addMoodEmotion(mood.id, emotion.id);

      await importMoods(JSON.stringify([{ mood: 3, timestamp: 1705320000000 }]));

      expect(mockDb.__getMoodEmotions()).toEqual([]);
    });

    it("imports supported mood fields and ignores legacy media fields", async () => {
      const data = JSON.stringify([
        {
          mood: 7,
          notes: "Test note",
          timestamp: 1705320000000,
          emotions: [{ name: "Happy", category: "positive" }],
          context: ["work"],
          energy: 8,
          photos: ["file:///photo.jpg"],
          location: { latitude: 48.2, longitude: 16.37, name: "Vienna" },
          voiceMemos: ["file:///memo.m4a"],
          basedOnEntryId: 3,
        },
      ]);

      const result = await importMoods(data);

      expect(result.imported).toBe(1);
      expect(result.skipped).toBe(0);
      expect(result.errors).toHaveLength(0);
      const moods = mockDb.__getMoods();
      expect(moods).toHaveLength(1);
      expect(moods[0].mood).toBe(7);
      expect(JSON.parse(moods[0].mood_scale_json!)).toEqual({
        version: 1,
        min: 0,
        max: 10,
        lowerIsBetter: true,
      });
      expect(moods[0].based_on_entry_id).toBeNull();
    });

    it("imports and persists per-entry mood scale references", async () => {
      const data = JSON.stringify([
        {
          mood: 9,
          timestamp: 1705320000000,
          moodScale: higherIsBetterScale,
        },
      ]);

      const result = await importMoods(data);

      expect(result.imported).toBe(1);
      const moods = mockDb.__getMoods();
      expect(JSON.parse(moods[0].mood_scale_json!)).toEqual(higherIsBetterScale);
    });

    it("falls back when imported mood scale metadata is unsupported", async () => {
      const data = JSON.stringify([
        {
          mood: 4,
          timestamp: 1705320000000,
          moodScale: {
            version: 3,
            min: 0,
            max: 5,
            lowerIsBetter: false,
          },
        },
      ]);

      await importMoods(data);

      const moods = mockDb.__getMoods();
      expect(JSON.parse(moods[0].mood_scale_json!)).toEqual({
        version: 1,
        min: 0,
        max: 10,
        lowerIsBetter: true,
      });
    });

    it("imports legacy exports without scale data using the current scale fallback", async () => {
      const data = JSON.stringify([{ mood: 5, timestamp: 1705320000000 }]);

      await importMoods(data);

      const moods = mockDb.__getMoods();
      expect(JSON.parse(moods[0].mood_scale_json!)).toEqual({
        version: 1,
        min: 0,
        max: 10,
        lowerIsBetter: true,
      });
    });

    it("links emotions during import", async () => {
      const data = JSON.stringify([
        {
          mood: 5, timestamp: 1705320000000,
          emotions: [{ name: "Calm", category: "positive" }],
        },
      ]);

      await importMoods(data);

      const [mood] = mockDb.__getMoods();
      const [emotion] = mockDb.__getEmotions();
      expect(emotion).toMatchObject({ name: "Calm", category: "positive" });
      expect(mockDb.__getMoodEmotions()).toEqual([
        { mood_id: mood.id, emotion_id: emotion.id },
      ]);
    });

    it("handles note vs notes field within one replacement file", async () => {
      const dataWithNotes = JSON.stringify([{ mood: 5, timestamp: 1705320000000, notes: "Using notes" }]);
      const dataWithNote = JSON.stringify([
        { mood: 5, timestamp: 1705320000000, notes: "Using notes" },
        { mood: 6, timestamp: 1705320000000, note: "Using note" },
      ]);

      const firstResult = await importMoods(dataWithNotes);
      expect(firstResult.imported).toBe(1);
      await importMoods(dataWithNote);

      const moods = mockDb.__getMoods();
      expect(moods[0].note).toBe("Using notes");
      expect(moods[1].note).toBe("Using note");
    });

    it("handles contextTags vs context field within one replacement file", async () => {
      const data = JSON.stringify([
        { mood: 5, timestamp: 1705320000000, context: ["work"] },
        { mood: 6, timestamp: 1705320000000, contextTags: ["home"] },
      ]);

      await importMoods(data);

      const moods = mockDb.__getMoods();
      expect(JSON.parse(moods[0].context_tags)).toEqual(["work"]);
      expect(JSON.parse(moods[1].context_tags)).toEqual(["home"]);
    });

    it("sanitizes imported emotions", async () => {
      const data = JSON.stringify([
        {
          mood: 5, timestamp: 1705320000000,
          emotions: ["Happy", { name: "Sad", category: "negative" }],
        },
      ]);

      await importMoods(data);

      // String emotions should be converted to objects with neutral category
      expect(
        mockDb.__getEmotions().map(({ name, category }) => ({ name, category }))
      ).toEqual([
        { name: "Happy", category: "neutral" },
        { name: "Sad", category: "negative" },
      ]);
      expect(mockDb.__getMoodEmotions()).toHaveLength(2);
    });

    it("throws error for invalid JSON", async () => {
      await expect(importMoods("not valid json")).rejects.toThrow(
        "Invalid JSON format"
      );
    });

    it("returns result with count of imported moods", async () => {
      const data = JSON.stringify([
        { mood: 5, timestamp: 1705320000000 },
        { mood: 6, timestamp: 1705320000000 },
        { mood: 7, timestamp: 1705320000000 },
      ]);

      const result = await importMoods(data);

      expect(result.imported).toBe(3);
      expect(result.skipped).toBe(0);
    });

    it("rejects invalid replacement files without clearing current data", async () => {
      mockDb.__addMood({ mood: 4, timestamp: 1000 });
      const data = JSON.stringify([
        { mood: 5 }, // valid
        { mood: 15 }, // invalid - out of range
        { mood: 7 }, // valid
      ]);

      await expect(importMoods(data)).rejects.toThrow(
        "Import contains invalid entries"
      );

      expect(mockDb.__getMoods()).toHaveLength(1);
      expect(mockDb.__getMoods()[0]).toMatchObject({
        mood: 4,
        timestamp: 1000,
      });
      expect(mockDb.withTransactionAsync).not.toHaveBeenCalled();
    });

    it("previews replacement imports without opening a database transaction", () => {
      const data = JSON.stringify([{ mood: 1, timestamp: 1705320000000 }, { mood: 8, timestamp: 1705320000000 }]);

      expect(previewImportMoods(data)).toEqual({ entryCount: 2 });
      expect(mockDb.withTransactionAsync).not.toHaveBeenCalled();
    });

    it("rejects invalid replacement previews before confirmation", () => {
      const data = JSON.stringify([{ mood: 3 }, { mood: 12 }]);

      expect(() => previewImportMoods(data)).toThrow(
        "Import contains invalid entries"
      );
      expect(mockDb.withTransactionAsync).not.toHaveBeenCalled();
    });
  });

  describe("note validation", () => {
    it.each([
      ["an object", { a: 1 }],
      ["an array", ["a"]],
      ["a number", 12],
      ["a boolean", true],
    ])("rejects a replacement import whose note is %s", async (_label, note) => {
      await expect(importMoods(JSON.stringify([{ mood: 3, note }]))).rejects.toThrow(
        /Entry 1: Note must be text/
      );
      expect(mockDb.__getMoods()).toHaveLength(0);
    });

    it("rejects a non-text legacy notes key too", async () => {
      await expect(
        importMoods(JSON.stringify([{ mood: 3, notes: { a: 1 } }]))
      ).rejects.toThrow(/Entry 1: Note must be text/);
    });

    it("accepts a null or absent note", async () => {
      const result = await importMoods(
        JSON.stringify([{ mood: 3, timestamp: 1705320000000, note: null }, { mood: 4, timestamp: 1705320000000 }])
      );

      expect(result.imported).toBe(2);
      expect(mockDb.__getMoods().map((row) => row.note)).toEqual([null, null]);
    });

    it("drops a non-text note in a legacy backup instead of failing the row", async () => {
      const result = await importOldBackup(
        JSON.stringify([{ mood: 3, notes: { a: 1 }, timestamp: 1705320000000 }])
      );

      expect(result.imported).toBe(1);
      expect(mockDb.__getMoods()[0].note).toBeNull();
    });
  });

  describe("dates in a replacement import", () => {
    // The phone's clock is two days behind the newest entry in the backup.
    const NOW = Date.UTC(2026, 5, 10, 12);
    const DAY = 24 * 60 * 60 * 1000;
    beforeEach(() => {
      vi.useFakeTimers({ toFake: ["Date"] });
      vi.setSystemTime(NOW);
    });
    afterEach(() => vi.useRealTimers());

    it("keeps every date as it is in the backup, whatever the clock says", async () => {
      const dates = [NOW + 2 * DAY, NOW + 400 * DAY, NOW - DAY, Date.UTC(1999, 11, 31), -DAY, 0];
      const data = JSON.stringify(dates.map((timestamp) => ({ mood: 5, timestamp, utcOffsetMinutes: -120 })));

      expect(previewImportMoods(data)).toEqual({ entryCount: dates.length });
      await importMoods(data);

      expect(mockDb.__getMoods().map((mood) => mood.timestamp).sort()).toEqual([...dates].sort());
      expect(JSON.parse(await exportMoods()).map((mood: MoodEntry) => mood.timestamp).sort()).toEqual([...dates].sort());
    });

    it("reads the dates SQLite wrote in the first version's backups as UTC", async () => {
      const zone = process.env.TZ;
      process.env.TZ = "America/New_York";
      try {
        const data = JSON.stringify([
          { id: 1, mood: 4, note: "first version", timestamp: "2024-02-29 23:30:05" },
          { id: 2, mood: 6, note: "newer", timestamp: NOW },
        ]);
        expect(previewImportMoods(data)).toEqual({ entryCount: 2 });
        await importMoods(data);
      } finally {
        if (zone === undefined) delete process.env.TZ;
        else process.env.TZ = zone;
      }
      expect(mockDb.__getMoods().map((mood) => [mood.note, mood.timestamp])).toEqual(expect.arrayContaining([
        ["first version", Date.UTC(2024, 1, 29, 23, 30, 5)], ["newer", NOW],
      ]));
    });

    it("keeps the first and last date JavaScript can show", async () => {
      await importMoods(JSON.stringify([{ mood: 5, timestamp: 8.64e15 }, { mood: 5, timestamp: -8.64e15 }]));
      expect(mockDb.__getMoods()).toHaveLength(2);
    });

    it("counts entries from 1 in every message", () => {
      const now = { timestamp: NOW };
      const data = JSON.stringify(["text", now, { ...now, mood: 11 }, { ...now, mood: 5, note: 1 }, { mood: 5 }]);
      expect(() => previewImportMoods(data)).toThrow("Import contains invalid entries: "
        + "Entry 1: Entry must be an object; Entry 2: Missing mood value; "
        + "Entry 3: Mood value must be an integer between 0 and 10; Entry 4: Note must be text; "
        + "Entry 5: Date is missing or cannot be read");
    });

    it.each([
      undefined, null, "2024-01-15T12:00:00Z", "", {}, true, 8.64e15 + 1, -8.64e15 - 1, 1e300, "1705320000000",
      "2023-02-29 12:00:00", "2024-13-01 12:00:00", "2024-04-31 12:00:00", "2024-01-15 24:00:00", "2024-01-15 12:60:00",
      "2024-01-15 12:00", "2024-01-15", " 2024-01-15 12:00:00", "2024-01-15 12:00:00\n", "2024-01-15 12:00:00.000",
    ])(
      "refuses a backup with the date %j and keeps the current entries", async (timestamp) => {
        mockDb.__addMood({ mood: 9, timestamp: 1000 });
        const data = JSON.stringify([{ mood: 5, timestamp: NOW }, { mood: 5, timestamp }]);

        expect(() => previewImportMoods(data)).toThrow("Entry 2: Date is missing or cannot be read");
        await expect(importMoods(data)).rejects.toThrow("Entry 2: Date is missing or cannot be read");
        expect(mockDb.__getMoods()).toMatchObject([{ mood: 9, timestamp: 1000 }]);
      });
  });

  describe("importOldBackup", () => {
    it("imports legacy backup format", async () => {
      const data = JSON.stringify([
        {
          mood: 7,
          notes: "Old backup",
          timestamp: "2024-01-15T12:00:00Z",
          emotions: ["Happy", "Excited"],
        },
      ]);

      const result = await importOldBackup(data);

      expect(result.imported).toBe(1);
      const moods = mockDb.__getMoods();
      expect(moods[0].mood).toBe(7);
    });

    it("preserves scale metadata in backup imports when present", async () => {
      const data = JSON.stringify([
        {
          mood: 9,
          timestamp: "2024-01-15T12:00:00Z",
          moodScale: higherIsBetterScale,
        },
      ]);

      await importOldBackup(data);

      const moods = mockDb.__getMoods();
      expect(JSON.parse(moods[0].mood_scale_json!)).toEqual(higherIsBetterScale);
    });

    it("uses transactions", async () => {
      const data = JSON.stringify([{ mood: 5 }]);

      await importOldBackup(data);

      expect(mockDb.withTransactionAsync).toHaveBeenCalledTimes(1);
      expect(mockDb.__getMoods()).toHaveLength(1);
    });

    it("rolls back on error", async () => {
      mockDb.__addMood({ mood: 9, note: "existing" });
      mockDb.runAsync.mockRejectedValueOnce(new Error("Import failed"));

      await expect(importOldBackup(JSON.stringify([{ mood: 5 }]))).rejects.toThrow(
        "Backup import failed"
      );
      // The rollback is observable: the pre-existing row survives untouched.
      expect(mockDb.__getMoods()).toHaveLength(1);
      expect(mockDb.__getMoods()[0].note).toBe("existing");
    });

    it("handles string emotions by converting to objects", async () => {
      const data = JSON.stringify([
        {
          mood: 5,
          emotions: ["Happy", "Sad"],
        },
      ]);

      await importOldBackup(data);

      expect(linkEmotionsToMood).toHaveBeenCalledWith(
        expect.anything(),
        expect.any(Number),
        expect.arrayContaining([
          expect.objectContaining({ name: "Happy" }),
          expect.objectContaining({ name: "Sad" }),
        ])
      );
    });
  });

  describe("Round-trip import/export", () => {
    it("preserves supported data through export and import cycle", async () => {
      // Add some moods
      mockDb.__addMood({
        mood: 7,
        note: "Great day",
        timestamp: 1705320000000,
        emotions: '[{"name":"Happy","category":"positive"}]',
        context_tags: '["work","meeting"]',
        energy: 8,
        based_on_entry_id: 5,
        mood_scale_json: JSON.stringify(higherIsBetterScale),
      });

      // Export
      const exported = await exportMoods();
      // Clear and reimport
      mockDb.__reset();
      await importMoods(exported);

      // Verify
      const moods = mockDb.__getMoods();
      expect(moods).toHaveLength(1);
      expect(moods[0].mood).toBe(7);
      expect(moods[0].note).toBe("Great day");
      expect(moods[0].timestamp).toBe(1705320000000);
      expect(moods[0].energy).toBe(8);
      expect(JSON.parse(moods[0].mood_scale_json!)).toEqual(higherIsBetterScale);
    });

    it.each([["importMoods", importMoods], ["importOldBackup", importOldBackup]])(
      "does not point copied entries at other entries, which get new numbers: %s", async (_name, importBackup) => {
        // Entry 2 was copied from entry 1. After the import, number 1 is the newest entry.
        mockDb.__addMood({ mood: 7, note: "original", timestamp: 1705320000000 });
        mockDb.__addMood({ mood: 7, note: "copy", timestamp: 1705330000000, based_on_entry_id: 1 });
        mockDb.__addMood({ mood: 2, note: "newest", timestamp: 1705340000000 });
        const exported = await exportMoods();
        const before = JSON.parse(exported) as Record<string, unknown>[];
        mockDb.__reset();

        await importBackup(exported);

        expect(mockDb.__getMoods().map((mood) => mood.based_on_entry_id)).toEqual([null, null, null]);
        // Everything else is as it was.
        expect(JSON.parse(await exportMoods())).toEqual(before.map((entry) => ({ ...entry, basedOnEntryId: null })));
      });

    it("keeps With and Doing through save, edit, export and import", async () => {
      const { insertMoodEntry, updateMoodEntry, getAllMoods } = await import("../../db/moods/repository");
      const saved = await insertMoodEntry({
        mood: 3, timestamp: 1705320000000, contextWith: ["  Partner "], contextDoing: ["Resting"],
      });
      const other = await insertMoodEntry({
        mood: 6, timestamp: 1705320001000, contextWith: ["Friends"], contextDoing: ["Eating", "Screens", "Eating"],
      });
      expect(saved).toMatchObject({ contextWith: ["Partner"], contextDoing: ["Resting"] });
      expect(other.contextDoing).toEqual(["Eating", "Screens"]);

      // Undefined leaves an answer alone; an empty list clears it.
      await updateMoodEntry(saved.id, { note: "edited" });
      await updateMoodEntry(other.id, { contextWith: [], contextDoing: ["Chores", "Screens"] });
      const stored = await getAllMoods();
      expect(stored.map(({ contextWith, contextDoing }) => [contextWith, contextDoing])).toEqual([
        [[], ["Chores", "Screens"]],
        [["Partner"], ["Resting"]],
      ]);
      // One answer keeps the plain text older versions read.
      expect(mockDb.__getMoods().map((row) => [row.context_with, row.context_doing])).toEqual([
        ["Partner", "Resting"],
        [null, '["Chores","Screens"]'],
      ]);

      const exported = await exportMoods();
      await importMoods(exported);

      const withoutId = ({ id: _id, ...entry }: MoodEntry) => entry;
      expect((await getAllMoods()).map(withoutId)).toEqual(stored.map(withoutId));
      expect(await exportMoods()).toBe(exported);
    });

    it("imports exports from before With and Doing as unanswered", async () => {
      const legacy = JSON.stringify([
        { timestamp: 1705320000000, mood: 4, contextTags: ["Home"], energy: 5 },
        { timestamp: 1705320001000, mood: 6, context: ["Work"], contextWith: "", contextDoing: 7 },
      ]);

      await importMoods(legacy);
      expect(mockDb.__getMoods().map(({ context_with, context_doing }) => [context_with, context_doing]))
        .toEqual([[null, null], [null, null]]);

      mockDb.__reset();
      await importOldBackup(legacy);
      expect(mockDb.__getMoods().map(({ context_with, context_doing }) => [context_with, context_doing]))
        .toEqual([[null, null], [null, null]]);
    });

    it("handles empty data gracefully", async () => {
      const exported = await exportMoods();
      expect(JSON.parse(exported)).toEqual([]);

      const result = await importMoods(exported);
      expect(result.imported).toBe(0);
      expect(result.skipped).toBe(0);
    });
  });
});

describe("replacement import rollback with SQLite", () => {
  beforeEach(() => mockDb.__reset());

  it("restores original moods, emotions, and links after a partial replacement fails", async () => {
    const original = mockDb.__addMood({ mood: 2, note: "keep me" });
    const emotion = mockDb.__addEmotion({ name: "Calm", category: "positive" });
    mockDb.__addMoodEmotion(original.id, emotion.id);
    const before = {
      moods: mockDb.__getMoods(), emotions: mockDb.__getEmotions(), links: mockDb.__getMoodEmotions(),
    };
    await mockDb.execAsync(`CREATE TEMP TRIGGER reject_second_mood BEFORE INSERT ON moods WHEN NEW.note = 'fail' BEGIN SELECT RAISE(ABORT, 'injected import failure'); END;`);
    try {
      await expect(importMoods(JSON.stringify([
        { mood: 6, timestamp: 1705320000000, note: "inserted first", emotions: [{ name: "New", category: "neutral" }] },
        { mood: 7, timestamp: 1705320000000, note: "fail" },
      ]))).rejects.toThrow("injected import failure");
      expect(mockDb.__getMoods()).toEqual(before.moods);
      expect(mockDb.__getEmotions()).toEqual(before.emotions);
      expect(mockDb.__getMoodEmotions()).toEqual(before.links);
    } finally {
      await mockDb.execAsync("DROP TRIGGER reject_second_mood;");
    }
  });
});
