import { expect, it, vi } from "vitest";
import { DEFAULT_EMOTIONS, type Emotion } from "../../domain/entrySettings";
import {
  FEELING_SUGGESTION_COUNT,
  groupFeelings,
  suggestFeelings,
  type FeelingHistoryEntry,
} from "@/components/entry/feelingSuggestions";
import { CURRENT_MOOD_SCALE_SNAPSHOT } from "../../domain/moodScale";

vi.mock("@/hooks/useColorScheme", () => ({ useColorScheme: () => "light" }));

const names = (emotions: Emotion[]) => emotions.map((emotion) => emotion.name);
const pick = (...wanted: string[]) =>
  wanted.map((name) => DEFAULT_EMOTIONS.find((emotion) => emotion.name === name)!);
const suggest = (mood: number, energy: number | null = null, history: FeelingHistoryEntry[] = []) =>
  names(suggestFeelings(DEFAULT_EMOTIONS, { mood, energy, history }));
const entry = (mood: number, energy: number | null, ...emotions: string[]): FeelingHistoryEntry =>
  ({ mood, energy, emotions: pick(...emotions), moodScale: CURRENT_MOOD_SCALE_SNAPSHOT });

it("offers only feelings on the side of the chosen mood at either end", () => {
  const category = (name: string) => pick(name)[0]!.category;
  for (const mood of [0, 1, 2]) for (const name of suggest(mood)) expect(category(name)).toBe("positive");
  for (const mood of [8, 9, 10]) for (const name of suggest(mood)) expect(category(name)).toBe("negative");
  expect(suggest(1)[0]).toBe("Happy");
  expect(suggest(8)).toEqual(expect.arrayContaining(["Sad", "Angry"]));
});

it("follows energy once it is answered", () => {
  expect(suggest(8, 9)).toEqual(expect.arrayContaining(["Angry", "Fearful", "Overwhelmed"]));
  expect(suggest(8, 9)).not.toContain("Lonely");
  expect(suggest(8, 1)).toEqual(expect.arrayContaining(["Sad", "Lonely", "Hopeless"]));
  expect(suggest(8, 1)).not.toContain("Angry");
});

it("puts feelings chosen at a similar mood first, and leaves other moods alone", () => {
  const history = Array.from({ length: 4 }, () => entry(7, null, "Guilty", "Numb"));
  expect(suggest(7)[0]).not.toBe("Guilty");
  expect(suggest(7, null, history).slice(0, 2).sort()).toEqual(["Guilty", "Numb"]);
  expect(suggest(1, null, history)).toEqual(suggest(1));
});

it("reads old entries on their own mood scale", () => {
  const legacy: FeelingHistoryEntry = {
    ...entry(3, null, "Guilty"), moodScale: { version: 2, min: 0, max: 10, lowerIsBetter: false },
  };
  expect(suggest(7, null, [legacy, legacy, legacy])[0]).toBe("Guilty");
});

it("learns custom feelings and offers short lists whole", () => {
  const custom: Emotion = { name: "Wistful", category: "neutral" };
  const history = [1, 2, 3].map(() => ({ ...entry(5, 3), emotions: [custom] }));
  expect(suggestFeelings([...DEFAULT_EMOTIONS, custom], { mood: 5, energy: 3, history })[0]).toBe(custom);
  expect(suggestFeelings([custom], { mood: 0, energy: null })).toEqual([custom]);
  expect(suggest(5)).toHaveLength(FEELING_SUGGESTION_COUNT);
});

it("lists every feeling exactly once, starting on the side of the mood", () => {
  for (const mood of [1, 8]) {
    const { likely, groups } = groupFeelings(DEFAULT_EMOTIONS, { mood, energy: null });
    const all = [...likely, ...groups.flatMap((group) => group.emotions)];
    expect(names(all).sort()).toEqual(names(DEFAULT_EMOTIONS).sort());
    expect(groups.map((group) => group.label)).toEqual(
      mood === 1 ? ["Positive", "Neutral", "Negative"] : ["Negative", "Neutral", "Positive"]);
    for (const { emotions } of groups) expect(names(emotions)).toEqual(names(emotions).sort());
  }
  expect(groupFeelings(pick("Happy"), { mood: 1, energy: null }).groups).toEqual([]);
});
