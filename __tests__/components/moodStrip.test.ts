import { expect, it, vi } from "vitest";
import { levelAt, levelCentre, MOOD_LEVELS, MOOD_ZONES } from "@/components/entry/moodStrip";
import { skyForMood } from "@/features/week/sky";

vi.mock("@/hooks/useColorScheme", () => ({ useColorScheme: () => "light" }));

const LEVELS = Array.from({ length: 11 }, (_, level) => level);

it("holds every level once, from worst to best, with one kind of weather per word", () => {
  expect(MOOD_LEVELS).toEqual([...LEVELS].reverse());
  const skies = MOOD_ZONES.map((zone) => new Set(zone.levels.map(skyForMood)));
  expect(skies.map((sky) => sky.size)).toEqual([1, 1, 1, 1, 1]);
  for (const zone of MOOD_ZONES) expect(zone.levels).toContain(zone.sign);
  expect(new Set(skies.flatMap((sky) => [...sky])).size).toBe(5);
});

it.each([288, 326, 700])("finds each level under a finger on a %i wide strip", (width) => {
  for (const level of LEVELS) expect(levelAt(levelCentre(level, width), width)).toBe(level);
  expect(levelAt(-40, width)).toBe(10);
  expect(levelAt(width + 40, width)).toBe(0);
});
