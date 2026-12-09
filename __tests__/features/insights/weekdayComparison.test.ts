import { afterEach, describe, expect, it } from "vitest";

import type { MoodEntry } from "@db/types";
import { createMockMoodEntry } from "../../db/mockClient";
import { calculateWeekdayComparison } from "../../../src/features/insights/utils/weekdayComparison";

const DAY = { sun: 6, mon: 7, tue: 8, wed: 9, thu: 10, fri: 11, sat: 12 } as const;

function on(day: keyof typeof DAY, moods: number[], overrides?: Partial<MoodEntry>): MoodEntry[] {
  return moods.map((mood) =>
    createMockMoodEntry({
      mood,
      timestamp: Date.UTC(2026, 8, DAY[day], 12),
      utcOffsetMinutes: 0,
      ...overrides,
    }),
  );
}

function repeat(mood: number, count: number): number[] {
  return Array.from({ length: count }, () => mood);
}

afterEach(() => {
  delete process.env.TZ;
});

describe("calculateWeekdayComparison", () => {
  it("returns an empty comparison for no entries", () => {
    expect(calculateWeekdayComparison([])).toEqual({
      buckets: [],
      bestDay: null,
      worstDay: null,
      weekendAverage: null,
      weekdayAverage: null,
      delta: null,
      trend: null,
    });
  });

  it("lists only populated weekdays, Sunday first", () => {
    const { buckets } = calculateWeekdayComparison([
      ...on("sat", [4]),
      ...on("wed", [2, 6]),
      ...on("sun", [8]),
    ]);

    expect(buckets).toEqual([
      { weekday: 0, name: "Sunday", count: 1, average: 8 },
      { weekday: 3, name: "Wednesday", count: 2, average: 4 },
      { weekday: 6, name: "Saturday", count: 1, average: 4 },
    ]);
  });

  it("uses the recorded weekday, not the UTC or device weekday", () => {
    process.env.TZ = "Pacific/Kiritimati";
    const timestamp = Date.parse("2026-09-07T01:30:00Z");
    expect(new Date(timestamp).getUTCDay()).toBe(1);
    expect(new Date(timestamp).getDay()).toBe(1);

    const recorded = createMockMoodEntry({ mood: 3, timestamp, utcOffsetMinutes: 120 });
    expect(calculateWeekdayComparison([recorded]).buckets.map((bucket) => bucket.name)).toEqual([
      "Sunday",
    ]);

    const legacy = createMockMoodEntry({ mood: 3, timestamp, utcOffsetMinutes: null });
    expect(calculateWeekdayComparison([legacy]).buckets.map((bucket) => bucket.name)).toEqual([
      "Monday",
    ]);
  });

  it("leaves out entries without a readable timestamp", () => {
    const readable = [...on("mon", [2]), ...on("sat", [4])];
    const unreadable = [Number.NaN, 0, Number.POSITIVE_INFINITY].map((timestamp) =>
      createMockMoodEntry({ mood: 10, timestamp, utcOffsetMinutes: 0 }),
    );

    expect(calculateWeekdayComparison([...unreadable, ...readable])).toEqual(
      calculateWeekdayComparison(readable),
    );
    expect(calculateWeekdayComparison(unreadable).buckets).toEqual([]);
  });

  it("puts legacy higher-is-better ratings on the current scale before averaging", () => {
    const legacyScale = { version: 2, min: 0, max: 10, lowerIsBetter: false } as const;
    const comparison = calculateWeekdayComparison([
      ...on("mon", [9], { moodScale: legacyScale }),
      ...on("mon", [3]),
      ...on("tue", [2], { moodScale: legacyScale }),
    ]);

    expect(comparison.buckets).toMatchObject([
      { name: "Monday", average: 2 },
      { name: "Tuesday", average: 8 },
    ]);
    expect(comparison.bestDay?.name).toBe("Monday");
    expect(comparison.worstDay?.name).toBe("Tuesday");
  });

  it("names the lowest average best and the highest most difficult", () => {
    const comparison = calculateWeekdayComparison([
      ...on("mon", [7]),
      ...on("wed", [1]),
      ...on("fri", [4]),
    ]);

    expect(comparison.bestDay).toEqual({ weekday: 3, name: "Wednesday", count: 1, average: 1 });
    expect(comparison.worstDay).toEqual({ weekday: 1, name: "Monday", count: 1, average: 7 });
  });

  it("breaks ties by entry count, then by the earlier weekday", () => {
    const comparison = calculateWeekdayComparison([
      ...on("mon", [3]),
      ...on("wed", [3, 3]),
      ...on("fri", [3, 3]),
      ...on("tue", [7]),
      ...on("thu", [7, 7, 7]),
      ...on("sat", [7, 7, 7]),
    ]);

    expect(comparison.bestDay?.name).toBe("Wednesday");
    expect(comparison.worstDay?.name).toBe("Thursday");
  });

  it("treats averages that round to the same value as a tie", () => {
    const comparison = calculateWeekdayComparison([
      ...on("tue", [3, 3, 3, 4]),
      ...on("thu", [3, 3, 4]),
    ]);

    expect(comparison.buckets.map((bucket) => bucket.average)).toEqual([3.3, 3.3]);
    expect(comparison.bestDay?.name).toBe("Tuesday");
    expect(comparison.worstDay?.name).toBe("Tuesday");
  });

  it("names one weekday as both best and most difficult when every average ties", () => {
    const byCount = calculateWeekdayComparison([
      ...on("sun", [4]),
      ...on("tue", [4, 4, 4]),
      ...on("fri", [4, 4]),
    ]);
    expect(byCount.bestDay?.name).toBe("Tuesday");
    expect(byCount.worstDay).toBe(byCount.bestDay);

    const byWeekday = calculateWeekdayComparison([
      ...on("fri", [4]),
      ...on("mon", [4]),
      ...on("sun", [4]),
    ]);
    expect(byWeekday.bestDay?.name).toBe("Sunday");
    expect(byWeekday.worstDay?.name).toBe("Sunday");
  });

  it("weights weekend and weekday averages by entries, not by days", () => {
    const comparison = calculateWeekdayComparison([
      ...on("sat", [2]),
      ...on("sun", [8, 8, 8]),
      ...on("mon", [4]),
      ...on("tue", [6, 6, 6]),
    ]);

    expect(comparison.weekendAverage).toBe(6.5);
    expect(comparison.weekdayAverage).toBe(5.5);
    expect(comparison.delta).toBe(1);
    expect(comparison.trend).toBe("worse");
  });

  it("reports no delta or trend when only one side of the week has entries", () => {
    expect(calculateWeekdayComparison([...on("sat", [2]), ...on("sun", [4])])).toMatchObject({
      weekendAverage: 3,
      weekdayAverage: null,
      delta: null,
      trend: null,
    });
    expect(calculateWeekdayComparison([...on("mon", [2]), ...on("fri", [4])])).toMatchObject({
      weekendAverage: null,
      weekdayAverage: 3,
      delta: null,
      trend: null,
    });
  });

  it("rounds the delta to one decimal and reads a lower weekend rating as better", () => {
    const close = calculateWeekdayComparison([
      ...on("sat", [...repeat(4, 7), ...repeat(5, 3)]),
      ...on("mon", [...repeat(4, 8), ...repeat(5, 2)]),
    ]);
    expect(close).toMatchObject({ weekendAverage: 4.3, weekdayAverage: 4.2, delta: 0.1, trend: "similar" });

    const better = calculateWeekdayComparison([...on("sun", [2, 3]), ...on("wed", [4, 4, 5])]);
    expect(better).toMatchObject({ weekendAverage: 2.5, weekdayAverage: 4.3, delta: -1.8, trend: "better" });

    const worse = calculateWeekdayComparison([...on("sun", [4, 5]), ...on("wed", [4, 4, 5])]);
    expect(worse).toMatchObject({ weekendAverage: 4.5, weekdayAverage: 4.3, delta: 0.2, trend: "worse" });
  });
});
