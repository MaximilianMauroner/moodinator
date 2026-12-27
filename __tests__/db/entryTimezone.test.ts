import { vi } from "vitest";
import { createMockDb } from "./mockClient";
import { getEntryLocalDayKey, getEntryLocalHour, getEntryLocalWeekday } from "../../src/lib/entryTimezone";
import { calculateStreak } from "../../src/features/insights/utils/streaks";
import {
  insertMoodEntry,
  updateMoodEntry,
  updateMoodTimestamp,
  getAllMoods,
  getMoodsByMonth,
  getMoodHistorySummary,
} from "../../db/moods/repository";
import { exportMoods, importMoods, importOldBackup } from "../../db/moods/importExport";
import { normalizeLegacyTimestamps } from "../../db/moods/migrations";

const db = createMockDb();
vi.mock("../../db/client", () => ({ getDb: vi.fn(async () => db) }));
beforeEach(() => db.__reset());

it("retains the captured day and hour across travel and DST offsets", () => {
  const timestamp = Date.parse("2026-03-29T23:30:00Z");
  expect(getEntryLocalDayKey({ timestamp, utcOffsetMinutes: -120 })).toBe("2026-03-30");
  expect(getEntryLocalHour({ timestamp, utcOffsetMinutes: -120 })).toBe(1);
  expect(getEntryLocalWeekday({ timestamp, utcOffsetMinutes: -120 })).toBe(1);
  expect(getEntryLocalDayKey({ timestamp, utcOffsetMinutes: 420 })).toBe("2026-03-29");
  expect(getEntryLocalHour({ timestamp, utcOffsetMinutes: 420 })).toBe(16);
});

it("keeps an explicitly supplied recorded offset when a wall time is changed", async () => {
  const original = await insertMoodEntry({
    mood: 2,
    timestamp: Date.parse("2026-03-31T12:00:56.789Z"),
    utcOffsetMinutes: -120,
  });

  const changed = await updateMoodTimestamp(
    original.id,
    Date.parse("2026-04-01T03:30:56.789Z"),
    -120,
  );

  expect(changed?.timestamp).toBe(Date.parse("2026-04-01T03:30:56.789Z"));
  expect(changed?.utcOffsetMinutes).toBe(-120);
});

it("uses device local time for legacy records", () => {
  const date = new Date(2026, 2, 29, 23, 30);
  expect(getEntryLocalDayKey({ timestamp: date.getTime() })).toBe("2026-03-29");
  expect(getEntryLocalHour({ timestamp: date.getTime(), utcOffsetMinutes: null })).toBe(23);
});

it("captures new offsets, preserves note edits, recaptures explicit timestamp edits", async () => {
  const timestamp = Date.parse("2026-03-29T23:30:00Z");
  const fresh = await insertMoodEntry({ mood: 2, timestamp });
  expect(fresh.utcOffsetMinutes).toBe(new Date(timestamp).getTimezoneOffset());
  const travel = await insertMoodEntry({ mood: 2, timestamp, utcOffsetMinutes: -120 });
  expect((await updateMoodEntry(travel.id, { note: "Changed" }))?.utcOffsetMinutes).toBe(-120);
  expect((await updateMoodEntry(travel.id, { note: "Same time", timestamp }))?.utcOffsetMinutes).toBe(-120);
  expect((await updateMoodEntry(travel.id, { timestamp: timestamp + 1000 }))?.utcOffsetMinutes)
    .toBe(new Date(timestamp + 1000).getTimezoneOffset());
});

it("roundtrips recorded and unknown offsets through exports and old-backup imports", async () => {
  const data = JSON.stringify([
    { mood: 2, timestamp: 1705320000000, utcOffsetMinutes: -345 },
    { mood: 7, timestamp: 1705320001000 },
  ]);
  await importMoods(data);
  const exported = await exportMoods();
  await importMoods(exported);
  expect(await exportMoods()).toBe(exported);
  db.__reset();
  await importOldBackup(exported);
  expect(await exportMoods()).toBe(exported);
  expect(db.__getMoods().map(row => row.utc_offset_minutes).sort()).toEqual([-345, null]);
});

it("calendar and summary include cross-boundary entries by captured local date", async () => {
  await insertMoodEntry({ mood: 2, timestamp: Date.parse("2026-03-31T23:30:00Z"), utcOffsetMinutes: -120 });
  await insertMoodEntry({ mood: 3, timestamp: Date.parse("2026-04-01T00:30:00Z"), utcOffsetMinutes: -120 });
  expect((await getMoodsByMonth(2026, 2)).size).toBe(0);
  expect((await getMoodsByMonth(2026, 3)).get(1)).toHaveLength(2);
  const summary = await getMoodHistorySummary();
  expect(summary.totalCount).toBe(2);
  expect(summary.days).toHaveLength(1);
  expect(getEntryLocalDayKey(summary.days[0])).toBe("2026-04-01");
});

it("formats clock labels using the saved offset and the user's locale", async () => {
  const { getEntryLocalTimeLabel } = await import("../../src/lib/entryTimezone");
  const timestamp = Date.parse("2026-03-29T23:30:00Z");
  expect(getEntryLocalTimeLabel({ timestamp, utcOffsetMinutes: -120 })).toBe(
    new Intl.DateTimeFormat(undefined, { hour: "numeric", minute: "2-digit", timeZone: "UTC" })
      .format(new Date("2026-03-30T01:30:00Z"))
  );
});

it("handles legacy text and ISO timestamps in getMoodHistorySummary and streaks", async () => {
  const day1 = "2026-06-08T12:00:00.000Z";
  const day2 = "2026-06-09 12:00:00";
  const day3Ms = Date.UTC(2026, 5, 10, 12);
  await db.runAsync(
    "INSERT INTO moods (mood, timestamp, utc_offset_minutes) VALUES (?, ?, ?);",
    3, day1, 0
  );
  await db.runAsync(
    "INSERT INTO moods (mood, timestamp, utc_offset_minutes) VALUES (?, ?, ?);",
    4, day2, 0
  );
  await db.runAsync(
    "INSERT INTO moods (mood, timestamp, utc_offset_minutes) VALUES (?, ?, ?);",
    2, String(day3Ms), 0
  );

  const summary = await getMoodHistorySummary();

  expect(summary.totalCount).toBe(3);
  expect(summary.oldestTimestamp).toBe(Date.UTC(2026, 5, 8, 12));
  expect(summary.days).toHaveLength(3);
  expect(summary.days.every((d) => typeof d.timestamp === "number" && Number.isFinite(d.timestamp))).toBe(true);
  expect(summary.days.map((d) => getEntryLocalDayKey(d)).sort()).toEqual([
    "2026-06-08",
    "2026-06-09",
    "2026-06-10",
  ]);
  expect(calculateStreak(summary.days).longest).toBe(3);

  const firstPass = await normalizeLegacyTimestamps(db as never);
  expect(firstPass.normalized).toBe(2);
  const secondPass = await normalizeLegacyTimestamps(db as never);
  expect(secondPass.normalized).toBe(0);
  expect((await getMoodHistorySummary()).oldestTimestamp).toBe(Date.UTC(2026, 5, 8, 12));
});

it("normalizes readable text timestamps on startup while leaving unreadable text untouched", async () => {
  const isoMs = Date.UTC(2026, 5, 8, 12);
  const sqliteUtcMs = Date.UTC(2026, 5, 9, 12);
  const numericMs = Date.UTC(2026, 5, 10, 12);

  await db.runAsync("INSERT INTO moods (mood, timestamp) VALUES (?, ?);", 2, "2026-06-08T12:00:00.000Z");
  await db.runAsync("INSERT INTO moods (mood, timestamp) VALUES (?, ?);", 3, "2026-06-09 12:00:00");
  await db.runAsync("INSERT INTO moods (mood, timestamp) VALUES (?, ?);", 4, String(numericMs));
  await db.runAsync("INSERT INTO moods (mood, timestamp) VALUES (?, ?);", 5, "not-a-timestamp");

  const firstPass = await normalizeLegacyTimestamps(db as never);
  expect(firstPass.normalized).toBe(2);

  const afterFirst = await db.getAllAsync<{ timestamp: unknown; t: string }>(
    "SELECT timestamp, typeof(timestamp) AS t FROM moods ORDER BY id ASC;"
  );
  expect(afterFirst).toEqual([
    { timestamp: isoMs, t: "integer" },
    { timestamp: sqliteUtcMs, t: "integer" },
    { timestamp: numericMs, t: "integer" },
    { timestamp: "not-a-timestamp", t: "text" },
  ]);

  const secondPass = await normalizeLegacyTimestamps(db as never);
  expect(secondPass.normalized).toBe(0);
  const afterSecond = await db.getAllAsync<{ timestamp: unknown; t: string }>(
    "SELECT timestamp, typeof(timestamp) AS t FROM moods ORDER BY id ASC;"
  );
  expect(afterSecond).toEqual(afterFirst);
});

it("excludes unreadable timestamps from history summary oldestTimestamp, days, and streaks while keeping them visible and exportable", async () => {
  const validMs = Date.UTC(2026, 5, 10, 12);
  await db.runAsync(
    "INSERT INTO moods (mood, timestamp, utc_offset_minutes) VALUES (?, ?, ?);",
    3, validMs, 0
  );
  await db.runAsync("INSERT INTO moods (mood, timestamp) VALUES (?, ?);", 4, "corrupt");
  await db.runAsync("INSERT INTO moods (mood, timestamp) VALUES (?, ?);", 5, "");
  await db.runAsync("INSERT INTO moods (mood, timestamp) VALUES (?, ?);", 6, "not-a-timestamp");
  await db.runAsync("INSERT INTO moods (mood, timestamp) VALUES (?, ?);", 7, null);
  await db.runAsync("INSERT INTO moods (mood, timestamp) VALUES (?, ?);", 8, "2026-02-31 12:00:00");
  await db.runAsync("INSERT INTO moods (mood, timestamp) VALUES (?, ?);", 9, "2026-02-31T12:00:00.000Z");

  const summary = await getMoodHistorySummary();

  expect(summary.oldestTimestamp).toBe(validMs);
  expect(summary.days).toHaveLength(1);
  expect(summary.days[0].timestamp).toBe(validMs);
  expect(calculateStreak(summary.days).longest).toBe(1);

  expect(await getAllMoods()).toHaveLength(7);
  expect(JSON.parse(await exportMoods())).toHaveLength(7);
});
