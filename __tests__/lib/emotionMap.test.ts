import { describe, expect, it } from "vitest";
import { DEFAULT_EMOTIONS, type EmotionCategory, type EmotionEnergyBand } from "../../domain/entrySettings";
import {
    affectPointFromRatings,
    getDefaultEmotionPoint,
    resolveEmotionPoint,
} from "../../domain/emotionMap";
import { contextPhrase } from "../../domain/contextPhrases";

describe("emotion map points", () => {
    it("places every default emotion inside the square, each at its own spot", () => {
        const seen = new Set<string>();
        for (const emotion of DEFAULT_EMOTIONS) {
            const point = getDefaultEmotionPoint(emotion.name);
            expect(point, emotion.name).not.toBeNull();
            expect(Math.abs(point!.valence), emotion.name).toBeLessThanOrEqual(1);
            expect(Math.abs(point!.arousal), emotion.name).toBeLessThanOrEqual(1);
            const key = `${point!.valence},${point!.arousal}`;
            expect(seen.has(key), emotion.name).toBe(false);
            seen.add(key);
        }
    });

    it("matches built-in names regardless of case and spacing", () => {
        expect(getDefaultEmotionPoint("  happy ")).toEqual(getDefaultEmotionPoint("Happy"));
    });

    it("puts custom emotions at the centre of their category and energy band", () => {
        const valence: Record<EmotionCategory, number> = { negative: -0.6, neutral: 0, positive: 0.6 };
        const arousal: Record<EmotionEnergyBand, number> = { low: -0.6, neutral: 0, high: 0.6 };
        for (const category of ["negative", "neutral", "positive"] as const) {
            for (const energy of ["low", "neutral", "high"] as const) {
                expect(resolveEmotionPoint({ name: "Wistful", category, energy })).toEqual({
                    valence: valence[category],
                    arousal: arousal[energy],
                });
            }
        }
        // No band stored: the neutral band, as everywhere else in the app.
        expect(resolveEmotionPoint({ name: "Wistful", category: "negative" })).toEqual({
            valence: -0.6,
            arousal: 0,
        });
    });

    it("keeps a built-in emotion's own point even with an edited band", () => {
        expect(resolveEmotionPoint({ name: "Tired", category: "neutral", energy: "high" })).toEqual(
            getDefaultEmotionPoint("Tired")
        );
    });

    it("maps mood (lower is better) and energy onto the axes", () => {
        expect(affectPointFromRatings(0, 10)).toEqual({ valence: 1, arousal: 1 });
        expect(affectPointFromRatings(10, 0)).toEqual({ valence: -1, arousal: -1 });
        expect(affectPointFromRatings(5, 5)).toEqual({ valence: 0, arousal: 0 });
    });
});

describe("context phrases", () => {
    it("reads default tags as sentence parts", () => {
        expect(contextPhrase("at", "Home")).toBe("at home");
        expect(contextPhrase("at", "Commuting")).toBe("on the move");
        expect(contextPhrase("with", "Partner")).toBe("my partner");
        expect(contextPhrase("with", "Alone")).toBe("nobody");
        expect(contextPhrase("doing", "Chores")).toBe("doing chores");
    });

    it("falls back to the plain lowercase tag for custom tags", () => {
        expect(contextPhrase("at", "Gym")).toBe("gym");
        expect(contextPhrase("with", " My Dog ")).toBe("my dog");
        expect(contextPhrase("doing", "Friends")).toBe("friends");
    });

    it("looks a tag up only within its own line", () => {
        expect(contextPhrase("doing", "Home")).toBe("home");
    });

    it("treats names that match object properties as custom", () => {
        expect(getDefaultEmotionPoint("constructor")).toBeNull();
        expect(getDefaultEmotionPoint("__proto__")).toBeNull();
        const point = resolveEmotionPoint({ name: "constructor", category: "neutral" });
        expect(point).toEqual({ valence: 0, arousal: 0 });
        expect(contextPhrase("with", "constructor")).toBe("constructor");
        expect(contextPhrase("at", "toString")).toBe("tostring");
    });
});
