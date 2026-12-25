import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { exportMoods } from "../../db/moods/importExport";
import { getMoodsPaginated, getMoodsWithinRange } from "../../db/moods/repository";
import { createMockDb } from "./mockClient";

const db = createMockDb();
vi.mock("../../db/client", () => ({ getDb: vi.fn(async () => db) }));

const originalTimeZone = process.env.TZ;
const HOUR = 60 * 60 * 1000;
/** The chosen day on this phone, as the filters and exports pass it. */
const day = (date: number) => ({
  startDate: new Date(2026, 5, date).getTime(),
  endDate: new Date(2026, 5, date, 23, 59, 59, 999).getTime(),
});
const inHistory = async (date: number) =>
  (await getMoodsPaginated({ limit: 20, offset: 0, filters: day(date) })).data.map((entry) => entry.note);
const inRange = async (date: number) => (await getMoodsWithinRange(day(date))).map((entry) => entry.note);
const exported = async (date: number) =>
  (JSON.parse(await exportMoods(day(date))) as { note: string }[]).map((entry) => entry.note);

beforeEach(() => {
  process.env.TZ = "America/New_York";
  db.__reset();
});
afterEach(() => {
  vi.useRealTimers();
  if (originalTimeZone === undefined) delete process.env.TZ;
  else process.env.TZ = originalTimeZone;
});

it.each([["history filter", inHistory], ["reports", inRange], ["data export", exported]])(
  "finds an entry on the day it was recorded, not the day it has here: %s", async (_name, on) => {
    // 01:00 on June 10 in Tokyo is still June 9 in New York.
    db.__addMood({ note: "Tokyo", timestamp: Date.UTC(2026, 5, 9, 16), utc_offset_minutes: -540 });
    // 22:00 on June 10 in Honolulu is already June 11 in New York.
    db.__addMood({ note: "Honolulu", timestamp: Date.UTC(2026, 5, 11, 8), utc_offset_minutes: 600 });
    expect(await on(9)).toEqual([]);
    expect(await on(10)).toEqual(["Honolulu", "Tokyo"]);
    expect(await on(11)).toEqual([]);
  });

it("keeps both ends of the day and reads entries without an offset in this phone's zone", async () => {
  const { startDate, endDate } = day(10);
  for (const offset of [240, null]) {
    for (const [note, timestamp] of [["before", startDate - 1], ["first", startDate], ["last", endDate], ["after", endDate + 1]] as const) {
      db.__addMood({ note, timestamp, utc_offset_minutes: offset });
    }
  }
  expect(await inRange(10)).toEqual(["last", "last", "first", "first"]);
  expect(await inHistory(10)).toEqual(["last", "last", "first", "first"]);
});

it("counts the last seven days from the recorded day and never drops an entry just made elsewhere", async () => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date(2026, 5, 10, 12));
  const now = Date.now();
  // 00:30 on June 4, the first of the seven days, in Tokyo.
  db.__addMood({ note: "first day", timestamp: Date.UTC(2026, 5, 3, 15, 30), utc_offset_minutes: -540 });
  // An hour ago, where it was already June 11.
  db.__addMood({ note: "just now", timestamp: now - HOUR, utc_offset_minutes: -540 });
  db.__addMood({ note: "future", timestamp: now + HOUR, utc_offset_minutes: 240 });
  expect((await getMoodsWithinRange({ preset: "week" })).map((entry) => entry.note)).toEqual(["just now", "first day"]);
});
