import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { exportMoods } from "../../db/moods/importExport";
import { getMoodsPaginated, getMoodsWithinRange } from "../../db/moods/repository";
import { datePresetRange, startOfDay, type DatePresetId } from "../../src/features/history/filterModel";
import { endOfLocalDay } from "../../src/lib/localDay";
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

describe("where the clock changes at midnight", () => {
  // Santiago skips 00:00-01:00 on 6 September and repeats 23:00-24:00 on 4 April.
  beforeEach(() => { process.env.TZ = "America/Santiago"; });
  const add = (note: string, iso: string, offset: number | null) =>
    db.__addMood({ note, timestamp: Date.parse(iso), utc_offset_minutes: offset });
  const on = async (month: number, date: number) => {
    const local = new Date(2026, month - 1, date);
    const range = { startDate: startOfDay(local), endDate: endOfLocalDay(local) };
    const history = (await getMoodsPaginated({ limit: 20, offset: 0, filters: range })).data.map((entry) => entry.note);
    expect((await getMoodsWithinRange(range)).map((entry) => entry.note)).toEqual(history);
    return history;
  };

  it("finds an entry recorded in the hour this phone skipped", async () => {
    add("last on the 5th", "2026-09-06T03:59:59.999Z", 240);
    add("half past midnight", "2026-09-06T04:30:00Z", 240);
    add("last on the 6th", "2026-09-07T03:59:59.999Z", 240);
    add("first on the 7th", "2026-09-07T04:00:00Z", 240);
    expect(await on(9, 5)).toEqual(["last on the 5th"]);
    expect(await on(9, 6)).toEqual(["last on the 6th", "half past midnight"]);
    expect(await on(9, 7)).toEqual(["first on the 7th"]);
  });

  it("finds entries from both runs of the hour that happens twice", async () => {
    add("first 23:30", "2026-04-05T02:30:00Z", 180);
    add("second 23:30", "2026-04-05T03:30:00Z", 240);
    add("first on the 5th", "2026-04-05T04:00:00Z", 240);
    expect(await on(4, 4)).toEqual(["second 23:30", "first 23:30"]);
    expect(await on(4, 5)).toEqual(["first on the 5th"]);
  });

  it("counts the second run of the last hour for entries without an offset", async () => {
    add("first 23:30", "2026-04-05T02:30:00Z", null);
    add("second 23:30", "2026-04-05T03:30:00Z", null);
    add("first on the 5th", "2026-04-05T04:00:00Z", null);
    expect(await on(4, 4)).toEqual(["second 23:30", "first 23:30"]);
    expect(await on(4, 5)).toEqual(["first on the 5th"]);
  });

  it("ends the day at midnight when its last hour is skipped", async () => {
    // Nuuk goes from 22:59 on 28 March straight to 00:00 on the 29th.
    process.env.TZ = "America/Nuuk";
    add("23:30 on the 28th in Tokyo", "2026-03-28T14:30:00Z", -540);
    add("00:30 on the 29th in Tokyo", "2026-03-28T15:30:00Z", -540);
    add("22:30 here", "2026-03-29T00:30:00Z", 120);
    add("no offset, 22:59 here", "2026-03-29T00:59:59.999Z", null);
    add("no offset, 00:00 here", "2026-03-29T01:00:00Z", null);
    expect(await on(3, 28)).toEqual(["no offset, 22:59 here", "22:30 here", "23:30 on the 28th in Tokyo"]);
    expect(await on(3, 29)).toEqual(["no offset, 00:00 here", "00:30 on the 29th in Tokyo"]);
  });

  it("leaves an ordinary day in Vienna as it was", async () => {
    process.env.TZ = "Europe/Vienna";
    const local = new Date(2026, 5, 10);
    expect([startOfDay(local), endOfLocalDay(local)])
      .toEqual([Date.parse("2026-06-09T22:00:00Z"), Date.parse("2026-06-10T21:59:59.999Z")]);
    for (const offset of [-120, null]) {
      add("before", "2026-06-09T21:59:59.999Z", offset);
      add("first", "2026-06-09T22:00:00Z", offset);
      add("last", "2026-06-10T21:59:59.999Z", offset);
      add("after", "2026-06-10T22:00:00Z", offset);
    }
    expect(await on(6, 10)).toEqual(["last", "last", "first", "first"]);
  });

  it("compares entries without an offset by their time, as before", async () => {
    add("before", "2026-09-06T03:59:59.999Z", null);
    add("first", "2026-09-06T04:00:00Z", null);
    expect(await on(9, 6)).toEqual(["first"]);
  });

  it("starts the last seven days at midnight, also when today is the day of the change", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date(2026, 8, 6, 12));
    add("before", "2026-08-31T03:59:00Z", 240);
    add("first day, 00:30", "2026-08-31T04:30:00Z", 240);
    expect((await getMoodsWithinRange({ preset: "week" })).map((entry) => entry.note)).toEqual(["first day, 00:30"]);
  });
});

it("still takes bounds in the middle of a day", async () => {
  const at = (hour: number, minute = 0) => new Date(2026, 5, 10, hour, minute).getTime();
  // Recorded at 09:59, 10:00, 12:30 and 12:31 on June 10 in Tokyo.
  for (const [hour, minute] of [[9, 59], [10, 0], [12, 30], [12, 31]]) {
    db.__addMood({ note: `${hour}:${minute}`, timestamp: Date.UTC(2026, 5, 10, hour! - 9, minute), utc_offset_minutes: -540 });
  }
  expect((await getMoodsWithinRange({ startDate: at(10), endDate: at(12, 30) })).map((entry) => entry.note)).toEqual(["12:30", "10:0"]);
});

describe("relative choices in History", () => {
  const shown = async (filters: ReturnType<typeof datePresetRange>) =>
    (await getMoodsPaginated({ limit: 20, offset: 0, filters })).data.map((entry) => entry.note);
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ["Date"] });
    const noon = new Date(2026, 5, 10, 12).getTime();
    vi.setSystemTime(noon);
    // Made an hour ago, where it was already June 11.
    db.__addMood({ note: "just now", timestamp: noon - HOUR, utc_offset_minutes: -540 });
  });

  it.each([["7d", 6], ["30d", 29], ["90d", 89]] as [DatePresetId, number][])(
    "%s shows an entry just made in another time zone and starts on the recorded day", async (preset, daysBack) => {
      // 00:30 on the first day in Tokyo, and 23:30 the day before.
      const first = Date.UTC(2026, 5, 10 - daysBack, 0, 30) - 9 * HOUR;
      db.__addMood({ note: "first day", timestamp: first, utc_offset_minutes: -540 });
      db.__addMood({ note: "too old", timestamp: first - HOUR, utc_offset_minutes: -540 });
      expect(await shown(datePresetRange(preset, new Date()))).toEqual(["just now", "first day"]);
    });

  it("agrees with the weekly and monthly export", async () => {
    for (const [preset, range] of [["7d", "week"], ["30d", "month"]] as const) {
      const exportedNotes = (JSON.parse(await exportMoods({ preset: range })) as { note: string }[]).map((entry) => entry.note);
      expect(await shown(datePresetRange(preset, new Date()))).toEqual(exportedNotes);
    }
  });

  it("uses the recorded day at both ends for hand-picked dates", async () => {
    expect(await shown({ startDate: day(4).startDate, endDate: day(10).endDate })).toEqual([]);
    expect(await shown({ startDate: day(4).startDate, endDate: day(11).endDate })).toEqual(["just now"]);
  });
});
