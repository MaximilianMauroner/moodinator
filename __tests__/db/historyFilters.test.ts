import { vi } from "vitest";
import { createMockDb } from "./mockClient";
import {
  getMoodsPaginated,
  getMoodsWithinRange,
  getAllMoods,
  getContextTagsFromMoods,
  getHistoryContextChoicesFromMoods,
} from "../../db/moods/repository";
import type { MoodHistoryFilters } from "../../db/moods/repository";
import { LEGACY_HIGHER_IS_BETTER_MOOD_SCALE_SNAPSHOT } from "../../domain/moodScale";
const db = createMockDb();
vi.mock("../../db/client", () => ({ getDb: vi.fn(async () => db) }));
beforeEach(() => db.__reset());
const query = (filters: MoodHistoryFilters = {}) => getMoodsPaginated({ limit: 20, offset: 0, filters });

it("combines note, interpreted mood, emotion, context and inclusive dates", async () => {
  const matching = db.__addMood({ mood: 2, note: "WORK feels hard", timestamp: 2000,
    emotions: '[{"name":"Tired","category":"negative"}]', context_tags: '["Work","Home"]',
    mood_scale_json: JSON.stringify(LEGACY_HIGHER_IS_BETTER_MOOD_SCALE_SNAPSHOT) });
  db.__addMood({ mood: 2, note: "work", timestamp: 2000, emotions: '["Tired"]', context_tags: '["Work"]' });
  db.__addMood({ mood: 8, note: "work", timestamp: 3000, emotions: '["Tired"]', context_tags: '["Work"]' });
  expect((await query({ text: "feels" })).total).toBe(1);
  expect((await query({ minMood: 7 })).total).toBe(2);
  expect((await query({ maxMood: 3 })).total).toBe(1);
  expect((await query({ emotions: ["tired"] })).total).toBe(3);
  expect((await query({ contexts: ["home"] })).total).toBe(1);
  expect((await query({ startDate: 2000, endDate: 2000 })).total).toBe(2);
  const result = await query({ text: "work", minMood: 7, maxMood: 9, emotions: ["tired"], contexts: ["Work", "Home"], startDate: 2000, endDate: 2000 });
  expect(result.data.map(entry => entry.id)).toEqual([matching.id]);
  expect(result.hasMore).toBe(false);
  expect((await query({ contexts: ["Missing"] })).data).toEqual([]);
});

it("escapes wildcard and escape characters as literal note substrings", async () => {
  db.__addMood({ note: "100%_\\ Complete" });
  db.__addMood({ note: "100something Complete" });
  expect((await query({ text: "%_\\ cOmP" })).total).toBe(1);
  expect((await query({ text: "' OR 1=1 --" })).total).toBe(0);
});

it("uses current interpretation for corrupt or unsupported scale snapshots", async () => {
  db.__addMood({ mood: 8, mood_scale_json: "broken" });
  db.__addMood({ mood: 8, mood_scale_json: '{"version":3,"min":0,"max":10,"lowerIsBetter":false}' });
  expect((await query({ minMood: 7 })).total).toBe(2);
});

it("orders equal timestamps by id across pages and matches full-range totals", async () => {
  for (let i = 0; i < 100; i++) db.__addMood({ timestamp: 1000 + Math.floor(i / 2) });
  const first = await getMoodsPaginated({ limit: 13, offset: 0 });
  const second = await getMoodsPaginated({ limit: 13, offset: 13 });
  expect(first.total).toBe(100);
  expect(first.hasMore).toBe(true);
  expect([...first.data, ...second.data].map(entry => entry.id)).toEqual((await getAllMoods()).slice(0, 26).map(entry => entry.id));
  const range = await getMoodsWithinRange({ startDate: 1010, endDate: 1020 });
  expect(range).toEqual((await getAllMoods()).filter(entry => entry.timestamp >= 1010 && entry.timestamp <= 1020));
  expect((await query({ startDate: 1010, endDate: 1020 })).total).toBe(range.length);
});

it("filters history by With and Doing tags without polluting Where-only getContextTagsFromMoods", async () => {
  const withJson = db.__addMood({
    context_tags: "[]",
    context_with: '["Family","Partner"]',
    context_doing: '["Walking","Talking"]',
  });
  const withPlain = db.__addMood({
    context_tags: "[]",
    context_with: "Friends",
    context_doing: "Cooking",
  });

  // getContextTagsFromMoods stays scoped to Where (context_tags) for preset sync.
  expect(await getContextTagsFromMoods()).toEqual([]);

  // History context choices include Where, With, and Doing (both JSON arrays and plain strings).
  const choices = await getHistoryContextChoicesFromMoods();
  expect(choices).toEqual(
    expect.arrayContaining(["Family", "Partner", "Walking", "Talking", "Friends", "Cooking"])
  );

  // Filtering by With or Doing matches the entries case-insensitively.
  expect((await query({ contexts: ["family"] })).data.map((e) => e.id)).toEqual([withJson.id]);
  expect((await query({ contexts: ["walking"] })).data.map((e) => e.id)).toEqual([withJson.id]);
  expect((await query({ contexts: ["friends"] })).data.map((e) => e.id)).toEqual([withPlain.id]);
  expect((await query({ contexts: ["cooking"] })).data.map((e) => e.id)).toEqual([withPlain.id]);

  const paddedWhere = db.__addMood({ context_tags: '[" Home "]' });
  expect((await query({ contexts: ["Home"] })).data.map((e) => e.id)).toEqual([paddedWhere.id]);
});

it("matches non-ASCII case variants for a single Context or Emotion filter chip", async () => {
  const withPlainUpper = db.__addMood({ context_with: "Ärztin" });
  const withListLower = db.__addMood({ context_with: '["ärztin"]' });
  const doingPlainUpper = db.__addMood({ context_doing: "Üben" });
  const doingListLower = db.__addMood({ context_doing: '["üben"]' });
  const whereUpper = db.__addMood({ context_tags: '["Büro"]' });
  const whereLower = db.__addMood({ context_tags: '["büro"]' });
  const emotionObjUpper = db.__addMood({ emotions: '[{"name":"Ärger","category":"negative"}]' });
  const emotionStrLower = db.__addMood({ emotions: '["ärger"]' });

  expect((await query({ contexts: ["ärztin"] })).data.map((e) => e.id).sort((a, b) => a - b)).toEqual(
    [withPlainUpper.id, withListLower.id]
  );
  expect((await query({ contexts: ["üben"] })).data.map((e) => e.id).sort((a, b) => a - b)).toEqual(
    [doingPlainUpper.id, doingListLower.id]
  );
  expect((await query({ contexts: ["büro"] })).data.map((e) => e.id).sort((a, b) => a - b)).toEqual(
    [whereUpper.id, whereLower.id]
  );
  expect((await query({ emotions: ["ärger"] })).data.map((e) => e.id).sort((a, b) => a - b)).toEqual(
    [emotionObjUpper.id, emotionStrLower.id]
  );
});
