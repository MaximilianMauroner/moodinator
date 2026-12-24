/**
 * Tests for database serialization functions.
 * These are pure functions that can be tested without mocking SQLite.
 */

import {
  serializeArray,
  serializeContextChoices,
  serializeEmotions,
  readStoredTimestamp,
  sanitizeTimestamp,
  UNREADABLE_TIMESTAMP,
  toMoodEntry,
  normalizeInput,
  sanitizeImportedArray,
  sanitizeImportedEmotions,
  sanitizeEnergy,
  sanitizeImportedMoodScale,
} from "../../db/moods/serialization";
import type { Emotion, MoodEntryInput } from "../../db/types";

describe("serializeArray", () => {
  it("returns empty array string for undefined", () => {
    expect(serializeArray(undefined)).toBe("[]");
  });

  it("returns empty array string for empty array", () => {
    expect(serializeArray([])).toBe("[]");
  });

  it("serializes array of strings", () => {
    expect(serializeArray(["work", "home"])).toBe('["work","home"]');
  });

  it("limits to 50 items", () => {
    const items = Array.from({ length: 60 }, (_, i) => `item${i}`);
    const result = JSON.parse(serializeArray(items));
    expect(result).toHaveLength(50);
  });
});

describe("serializeEmotions", () => {
  it("returns empty array string for undefined", () => {
    expect(serializeEmotions(undefined)).toBe("[]");
  });

  it("returns empty array string for empty array", () => {
    expect(serializeEmotions([])).toBe("[]");
  });

  it("serializes emotions with categories", () => {
    const emotions: Emotion[] = [
      { name: "Happy", category: "positive" },
      { name: "Anxious", category: "negative" },
    ];
    const result = JSON.parse(serializeEmotions(emotions));
    expect(result).toEqual([
      { name: "Happy", category: "positive" },
      { name: "Anxious", category: "negative" },
    ]);
  });

  it("preserves an explicitly configured emotion energy band", () => {
    const result = JSON.parse(
      serializeEmotions([
        { name: "Alert", category: "neutral", energy: "high" },
      ])
    );
    expect(result).toEqual([
      { name: "Alert", category: "neutral", energy: "high" },
    ]);
  });

  it("limits to 50 items", () => {
    const emotions: Emotion[] = Array.from({ length: 60 }, (_, i) => ({
      name: `emotion${i}`,
      category: "neutral" as const,
    }));
    const result = JSON.parse(serializeEmotions(emotions));
    expect(result).toHaveLength(50);
  });
});

describe("readStoredTimestamp", () => {
  it("returns the time of a Date object", () => {
    const date = new Date("2024-01-15T12:00:00Z");
    expect(readStoredTimestamp(date)).toBe(date.getTime());
  });

  it("returns a finite number directly", () => {
    expect(readStoredTimestamp(1705320000000)).toBe(1705320000000);
  });

  it("parses a numeric string", () => {
    expect(readStoredTimestamp("1705320000000")).toBe(1705320000000);
  });

  it("parses an ISO date string", () => {
    const isoString = "2024-01-15T12:00:00Z";
    expect(readStoredTimestamp(isoString)).toBe(Date.parse(isoString));
  });

  it.each([
    ["a non-finite number", Infinity],
    ["an unparseable string", "not a date"],
    ["an empty string", ""],
    ["an invalid Date", new Date("nonsense")],
    ["null", null],
    ["undefined", undefined],
  ])("reads %s as the epoch rather than the current time", (_label, value) => {
    expect(readStoredTimestamp(value)).toBe(UNREADABLE_TIMESTAMP);
  });

  it("returns the same value every time an unreadable row is read", () => {
    const first = readStoredTimestamp(null);
    const second = readStoredTimestamp(null);

    // The old behaviour answered Date.now(), so one row moved on every read.
    expect(first).toBe(second);
  });

  /**
   * An unreadable row is exported at the epoch. Import must leave it there:
   * rewriting the sentinel to the import date reintroduces the drift on the
   * round trip that a stable read was meant to remove.
   */
  it("survives an export and import round trip", () => {
    const stored = readStoredTimestamp(null);

    expect(sanitizeTimestamp(stored)).toBe(UNREADABLE_TIMESTAMP);
  });

  it("still dates a genuinely missing import timestamp to now", () => {
    const before = Date.now();

    expect(sanitizeTimestamp(undefined)).toBeGreaterThanOrEqual(before);
    expect(sanitizeTimestamp("not a date")).toBeGreaterThanOrEqual(before);
  });
});

describe("toMoodEntry", () => {
  it("converts database row to MoodEntry", () => {
    const row = {
      id: 1,
      mood: 7,
      note: "Test note",
      timestamp: 1705320000000,
      emotions: '[{"name":"Happy","category":"positive"}]',
      context_tags: '["work"]',
      energy: 8,
      mood_scale_json: null,
      based_on_entry_id: null,
    };

    const result = toMoodEntry(row);

    expect(result).toEqual({
      id: 1,
      mood: 7,
      note: "Test note",
      timestamp: 1705320000000,
      emotions: [{ name: "Happy", category: "positive" }],
      contextTags: ["work"],
      contextWith: [],
      contextDoing: [],
      energy: 8,
      moodScale: {
        version: 1,
        min: 0,
        max: 10,
        lowerIsBetter: true,
      },
      basedOnEntryId: null,
      utcOffsetMinutes: null,
    });
  });

  it("handles null note", () => {
    const row = {
      id: 1,
      mood: 5,
      note: null,
      timestamp: 1705320000000,
      emotions: "[]",
      context_tags: "[]",
      energy: null,
      mood_scale_json: null,
      based_on_entry_id: null,
    };

    const result = toMoodEntry(row);
    expect(result.note).toBeNull();
  });

  it("handles undefined note", () => {
    const row = {
      id: 1,
      mood: 5,
      note: undefined,
      timestamp: 1705320000000,
      emotions: "[]",
      context_tags: "[]",
      energy: null,
      mood_scale_json: null,
      based_on_entry_id: null,
    };

    const result = toMoodEntry(row as any);
    expect(result.note).toBeNull();
  });

  it("handles null energy", () => {
    const row = {
      id: 1,
      mood: 5,
      note: null,
      timestamp: 1705320000000,
      emotions: "[]",
      context_tags: "[]",
      energy: null,
      mood_scale_json: null,
      based_on_entry_id: null,
    };

    const result = toMoodEntry(row);
    expect(result.energy).toBeNull();
  });

  it("handles undefined energy", () => {
    const row = {
      id: 1,
      mood: 5,
      note: null,
      timestamp: 1705320000000,
      emotions: "[]",
      context_tags: "[]",
      energy: undefined,
      mood_scale_json: null,
      based_on_entry_id: null,
    };

    const result = toMoodEntry(row as any);
    expect(result.energy).toBeNull();
  });

  it("parses legacy string-only emotions", () => {
    const row = {
      id: 1,
      mood: 5,
      note: null,
      timestamp: 1705320000000,
      emotions: '["Happy","Sad"]',
      context_tags: "[]",
      energy: null,
      mood_scale_json: null,
      based_on_entry_id: null,
    };

    const result = toMoodEntry(row);
    expect(result.emotions).toEqual([
      { name: "Happy", category: "neutral" },
      { name: "Sad", category: "neutral" },
    ]);
  });

  it("preserves a stored non-current Mood Scale reference", () => {
    const row = {
      id: 1,
      mood: 9,
      note: null,
      timestamp: 1705320000000,
      emotions: "[]",
      context_tags: "[]",
      energy: null,
      mood_scale_json: JSON.stringify({
        version: 2,
        min: 0,
        max: 10,
        lowerIsBetter: false,
      }),
      based_on_entry_id: null,
    };

    const result = toMoodEntry(row);

    expect(result.moodScale).toEqual({
      version: 2,
      min: 0,
      max: 10,
      lowerIsBetter: false,
    });
  });

  it("falls back when stored Mood Scale metadata uses an unsupported range", () => {
    const row = {
      id: 1,
      mood: 4,
      note: null,
      timestamp: 1705320000000,
      emotions: "[]",
      context_tags: "[]",
      energy: null,
      mood_scale_json: JSON.stringify({
        version: 3,
        min: 0,
        max: 5,
        lowerIsBetter: false,
      }),
      based_on_entry_id: null,
    };

    const result = toMoodEntry(row);

    expect(result.moodScale).toEqual({
      version: 1,
      min: 0,
      max: 10,
      lowerIsBetter: true,
    });
  });

  it("handles empty emotions string", () => {
    const row = {
      id: 1,
      mood: 5,
      note: null,
      timestamp: 1705320000000,
      emotions: "",
      context_tags: "[]",
      energy: null,
      mood_scale_json: null,
      based_on_entry_id: null,
    };

    const result = toMoodEntry(row);
    expect(result.emotions).toEqual([]);
  });

  it("handles malformed emotions JSON", () => {
    const row = {
      id: 1,
      mood: 5,
      note: null,
      timestamp: 1705320000000,
      emotions: "not valid json",
      context_tags: "[]",
      energy: null,
      mood_scale_json: null,
      based_on_entry_id: null,
    };

    const result = toMoodEntry(row);
    expect(result.emotions).toEqual([]);
  });

  it("does not expose legacy media or location columns on MoodEntry", () => {
    const row = {
      id: 1,
      mood: 7,
      note: null,
      timestamp: 1705320000000,
      emotions: "[]",
      context_tags: "[]",
      energy: null,
      mood_scale_json: null,
      based_on_entry_id: 5,
    };

    const result = toMoodEntry(row);
    expect(result).not.toHaveProperty("photos");
    expect(result).not.toHaveProperty("location");
    expect(result).not.toHaveProperty("voiceMemos");
    expect(result.basedOnEntryId).toBe(5);
  });
});

describe("normalizeInput", () => {
  it("normalizes complete input", () => {
    const input: MoodEntryInput = {
      mood: 7,
      note: "Test note",
      timestamp: 1705320000000,
      emotions: [{ name: "Happy", category: "positive" }],
      contextTags: ["work"],
      energy: 8,
    };

    const result = normalizeInput(input);

    expect(result.note).toBe("Test note");
    expect(result.emotions).toEqual([{ name: "Happy", category: "positive" }]);
    expect(result.contextTags).toEqual(["work"]);
    expect(result.energy).toBe(8);
    expect(result.moodScale).toEqual({
      version: 1,
      min: 0,
      max: 10,
      lowerIsBetter: true,
    });
    expect(result.timestamp).toBe(1705320000000);
  });

  it("defaults note to null", () => {
    const input: MoodEntryInput = { mood: 5 };
    const result = normalizeInput(input);
    expect(result.note).toBeNull();
  });

  it("defaults emotions to empty array", () => {
    const input: MoodEntryInput = { mood: 5 };
    const result = normalizeInput(input);
    expect(result.emotions).toEqual([]);
  });

  it("defaults contextTags to empty array", () => {
    const input: MoodEntryInput = { mood: 5 };
    const result = normalizeInput(input);
    expect(result.contextTags).toEqual([]);
  });

  it("defaults energy to null", () => {
    const input: MoodEntryInput = { mood: 5 };
    const result = normalizeInput(input);
    expect(result.energy).toBeNull();
  });

  it("provides current timestamp if not specified", () => {
    const before = Date.now();
    const input: MoodEntryInput = { mood: 5 };
    const result = normalizeInput(input);
    const after = Date.now();

    expect(result.timestamp).toBeGreaterThanOrEqual(before);
    expect(result.timestamp).toBeLessThanOrEqual(after);
  });

  it("clamps energy to 0-10 range", () => {
    expect(normalizeInput({ mood: 5, energy: -5 }).energy).toBe(0);
    expect(normalizeInput({ mood: 5, energy: 15 }).energy).toBe(10);
  });

  it("rounds energy to integer", () => {
    expect(normalizeInput({ mood: 5, energy: 7.6 }).energy).toBe(8);
    expect(normalizeInput({ mood: 5, energy: 7.4 }).energy).toBe(7);
  });

  it("limits emotions to 50 items", () => {
    const emotions: Emotion[] = Array.from({ length: 60 }, (_, i) => ({
      name: `emotion${i}`,
      category: "neutral" as const,
    }));
    const result = normalizeInput({ mood: 5, emotions });
    expect(result.emotions).toHaveLength(50);
  });

  it("limits contextTags to 50 items", () => {
    const contextTags = Array.from({ length: 60 }, (_, i) => `tag${i}`);
    const result = normalizeInput({ mood: 5, contextTags });
    expect(result.contextTags).toHaveLength(50);
  });
});

describe("sanitizeImportedArray", () => {
  it("returns empty array for non-array", () => {
    expect(sanitizeImportedArray("not an array")).toEqual([]);
    expect(sanitizeImportedArray(123)).toEqual([]);
    expect(sanitizeImportedArray(null)).toEqual([]);
    expect(sanitizeImportedArray(undefined)).toEqual([]);
  });

  it("filters non-string items", () => {
    expect(sanitizeImportedArray(["valid", 123, null, "also valid"])).toEqual([
      "valid",
      "also valid",
    ]);
  });

  it("limits to 50 items", () => {
    const items = Array.from({ length: 60 }, (_, i) => `item${i}`);
    expect(sanitizeImportedArray(items)).toHaveLength(50);
  });
});

describe("sanitizeImportedEmotions", () => {
  it("returns empty array for non-array", () => {
    expect(sanitizeImportedEmotions("not an array")).toEqual([]);
    expect(sanitizeImportedEmotions(123)).toEqual([]);
    expect(sanitizeImportedEmotions(null)).toEqual([]);
    expect(sanitizeImportedEmotions(undefined)).toEqual([]);
  });

  it("converts string emotions to objects with neutral category", () => {
    expect(sanitizeImportedEmotions(["Happy", "Sad"])).toEqual([
      { name: "Happy", category: "neutral" },
      { name: "Sad", category: "neutral" },
    ]);
  });

  it("preserves emotion objects with valid categories", () => {
    const emotions = [
      { name: "Happy", category: "positive" },
      { name: "Anxious", category: "negative" },
    ];
    expect(sanitizeImportedEmotions(emotions)).toEqual(emotions);
  });

  it("preserves a valid imported emotion energy band", () => {
    expect(
      sanitizeImportedEmotions([
        { name: "Alert", category: "neutral", energy: "high" },
      ])
    ).toEqual([{ name: "Alert", category: "neutral", energy: "high" }]);
  });

  it("trims emotion names", () => {
    expect(sanitizeImportedEmotions(["  Happy  "])).toEqual([
      { name: "Happy", category: "neutral" },
    ]);
  });

  it("filters empty names", () => {
    expect(sanitizeImportedEmotions(["", "  ", "Happy"])).toEqual([
      { name: "Happy", category: "neutral" },
    ]);
  });

  it("filters objects without valid category", () => {
    const emotions = [
      { name: "Happy", category: "invalid" },
      { name: "Sad", category: "negative" },
    ];
    expect(sanitizeImportedEmotions(emotions)).toEqual([
      { name: "Sad", category: "negative" },
    ]);
  });

  it("limits to 50 items", () => {
    const emotions = Array.from({ length: 60 }, (_, i) => `emotion${i}`);
    expect(sanitizeImportedEmotions(emotions)).toHaveLength(50);
  });
});

describe("sanitizeEnergy", () => {
  it("returns null for non-number", () => {
    expect(sanitizeEnergy("not a number")).toBeNull();
    expect(sanitizeEnergy(null)).toBeNull();
    expect(sanitizeEnergy(undefined)).toBeNull();
  });

  it("returns null for NaN", () => {
    expect(sanitizeEnergy(NaN)).toBeNull();
  });

  it("clamps to 0-10 range", () => {
    expect(sanitizeEnergy(-5)).toBe(0);
    expect(sanitizeEnergy(15)).toBe(10);
  });

  it("rounds to integer", () => {
    expect(sanitizeEnergy(7.6)).toBe(8);
    expect(sanitizeEnergy(7.4)).toBe(7);
  });

  it("returns valid energy value", () => {
    expect(sanitizeEnergy(5)).toBe(5);
    expect(sanitizeEnergy(0)).toBe(0);
    expect(sanitizeEnergy(10)).toBe(10);
  });
});

describe("sanitizeImportedMoodScale", () => {
  it("accepts supported current and legacy 0-10 scale snapshots", () => {
    const legacyHigherIsBetter = {
      version: 2,
      min: 0,
      max: 10,
      lowerIsBetter: false,
    };

    expect(sanitizeImportedMoodScale(legacyHigherIsBetter)).toEqual(
      legacyHigherIsBetter
    );
  });

  it("falls back for arbitrary ranges the app does not support", () => {
    expect(
      sanitizeImportedMoodScale({
        version: 3,
        min: 0,
        max: 5,
        lowerIsBetter: false,
      })
    ).toEqual({
      version: 1,
      min: 0,
      max: 10,
      lowerIsBetter: true,
    });
  });
});

describe("With and Doing answers", () => {
  const row = (context_doing: string | null) => toMoodEntry({
    id: 1, mood: 4, note: null, timestamp: 1705320000000, emotions: "[]", context_tags: "[]",
    context_with: null, context_doing, energy: null, mood_scale_json: null, based_on_entry_id: null,
  }).contextDoing;

  it("reads rows from before several answers were allowed", () => {
    expect(row(null)).toEqual([]);
    expect(row("Resting")).toEqual(["Resting"]);
    expect(row("[draft] writing")).toEqual(["[draft] writing"]);
  });

  it.each([[[]], [["Resting"]], [["Eating", "Screens"]], [["[draft]"]], [['["a"]']]])("stores %j without loss", (labels) => {
    expect(row(serializeContextChoices(labels))).toEqual(labels);
  });
});
