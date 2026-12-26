import { describe, expect, it, vi } from "vitest";

vi.mock("@expo/vector-icons/Ionicons", () => ({ default: "Ionicons" }));
vi.mock("react-native", () => ({ useColorScheme: () => "light" }));

import type { MoodEntry } from "@db/types";
import { buildForecastDays } from "@/features/history/forecast";
import { farHillPaths, ridgeHeights, ridgePath, signY } from "@/features/week/landscapeGeometry";
import { skyForMood } from "@/features/week/sky";
import { countWeeks, daysOfWeek, defaultDay } from "@/features/week/weeks";

const TODAY = new Date(2026, 11, 17, 18);
function entry(daysAgo: number, mood = 4): MoodEntry {
  return {
    id: daysAgo + 1, mood, timestamp: new Date(2026, 11, 17 - daysAgo, 12).getTime(), utcOffsetMinutes: null,
    emotions: [], contextTags: [], energy: null, note: null, basedOnEntryId: null,
    moodScale: { version: 1, min: 0, max: 10, lowerIsBetter: true },
  };
}

describe("weeks", () => {
  it("reaches back to the week of the first entry", () => {
    expect(countWeeks([], TODAY)).toBe(1);
    expect(countWeeks([entry(6)], TODAY)).toBe(1);
    expect(countWeeks([entry(7)], TODAY)).toBe(2);
    expect(countWeeks([entry(0), entry(20), entry(3)], TODAY)).toBe(3);
  });

  it("ignores unreadable dates and entries dated after today", () => {
    expect(countWeeks([{ timestamp: 0, utcOffsetMinutes: null }, entry(-5)], TODAY)).toBe(1);
  });

  it("ends each week on today's weekday, oldest first", () => {
    const days = buildForecastDays([entry(0), entry(9)], TODAY, 14);
    expect(daysOfWeek(days, 0).map((day) => day.dayKey)).toEqual([
      "2026-12-11", "2026-12-12", "2026-12-13", "2026-12-14", "2026-12-15", "2026-12-16", "2026-12-17",
    ]);
    expect(daysOfWeek(days, 1).at(-1)?.dayKey).toBe("2026-12-10");
  });

  it("opens on today even when empty, and earlier weeks on their latest day with entries", () => {
    const days = buildForecastDays([entry(2), entry(9), entry(12)], TODAY, 21);
    expect(defaultDay(daysOfWeek(days, 0), 0)?.dayKey).toBe("2026-12-17");
    expect(defaultDay(daysOfWeek(days, 1), 1)?.dayKey).toBe("2026-12-08");
    expect(defaultDay(daysOfWeek(days, 2), 2)?.dayKey).toBe("2026-12-03");
  });
});

describe("mood ridge", () => {
  it("puts lighter days higher and runs level through missed days", () => {
    expect(signY(1)).toBeLessThan(signY(8));
    const [sunny, missed, rainy, after] = ridgeHeights([2, null, 6, null]);
    expect(sunny).toBeLessThan(rainy!);
    expect(missed).toBeCloseTo((sunny! + rainy!) / 2);
    expect(after).toBe(rainy);
    expect(new Set(ridgeHeights([null, null])).size).toBe(1);
  });

  it("joins neighbouring pages at the same height", () => {
    // The last day of one page is the first neighbour of the next page.
    const all = ridgeHeights([4, 2, 3, 5, 5, 6, 4, 3, 1, 2, 5, 7, 8, 6, 4, 3]);
    const left = ridgePath(all.slice(0, 9), 350, 300);
    const right = ridgePath(all.slice(7, 16), 350, 300);
    const lastCurve = left.split("C").at(-1)!.split("V")[0]!.split(" ").map(Number);
    const firstCurve = right.split("C")[1]!.split(" ").map(Number);
    expect(lastCurve[0]! - 350).toBe(firstCurve[0]);
    expect([lastCurve[1], lastCurve[3], lastCurve[5]]).toEqual([firstCurve[1], firstCurve[3], firstCurve[5]]);
    expect(right.startsWith(`M-25 ${all[7]}`)).toBe(true);
  });

  it("repeats the far hills every page, so the depth effect has no seam", () => {
    for (const path of farHillPaths(360, 300)) {
      const y = path.slice(1).split("V")[0]!.split("L").map((point) => Number(point.split(" ")[1]));
      expect(y[0]).toBe(y[60]);
      expect(y[17]).toBe(y[77]);
    }
  });
});

it("maps every rating to a sky", () => {
  expect(Array.from({ length: 11 }, (_, mood) => skyForMood(mood))).toEqual([
    "sunny", "sunny", "partly", "partly", "cloudy", "cloudy", "rain", "rain", "storm", "storm", "storm",
  ]);
});
