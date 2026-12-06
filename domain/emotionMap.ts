/**
 * Where each emotion sits on the feelings map: the affect circumplex, with
 * valence (unpleasant to pleasant) across and arousal (drained to charged) up.
 * Both axes run from -1 to 1.
 */
import {
    resolveEmotionEnergyBand,
    type Emotion,
    type EmotionCategory,
    type EmotionEnergyBand,
} from "./entrySettings";

export type AffectPoint = {
    /** -1 is unpleasant, 1 is pleasant. */
    valence: number;
    /** -1 is drained, 1 is charged. */
    arousal: number;
};

// Hand-placed on Russell's (1980) circumplex so the 40 defaults spread across
// the square. Keys are lowercase names. Every DEFAULT_EMOTIONS entry has a
// point; the emotionMap test asserts that stays true.
const DEFAULT_EMOTION_POINTS: Record<string, readonly [valence: number, arousal: number]> = {
    // Positive
    excited: [0.7, 0.85],
    energetic: [0.55, 0.95],
    inspired: [0.8, 0.6],
    motivated: [0.45, 0.7],
    amused: [0.75, 0.35],
    happy: [0.9, 0.2],
    proud: [0.6, 0.25],
    confident: [0.35, 0.4],
    affectionate: [0.7, 0],
    loved: [0.95, -0.05],
    awe: [0.3, 0.15],
    grateful: [0.8, -0.3],
    hopeful: [0.45, -0.12],
    content: [0.65, -0.55],
    relaxed: [0.4, -0.8],

    // Neutral
    surprised: [0.05, 0.85],
    curious: [0.15, 0.45],
    confused: [-0.1, 0.2],
    bored: [-0.15, -0.6],
    tired: [0, -0.88],

    // Negative
    angry: [-0.8, 0.88],
    fearful: [-0.6, 0.75],
    overwhelmed: [-0.35, 0.95],
    stressed: [-0.35, 0.68],
    anxious: [-0.2, 0.55],
    frustrated: [-0.7, 0.55],
    embarrassed: [-0.25, 0.35],
    irritable: [-0.5, 0.32],
    jealous: [-0.62, 0.12],
    disgusted: [-0.88, 0.28],
    insecure: [-0.32, 0.05],
    ashamed: [-0.72, -0.08],
    guilty: [-0.48, -0.18],
    hurt: [-0.78, -0.3],
    disappointed: [-0.42, -0.4],
    lonely: [-0.6, -0.58],
    sad: [-0.85, -0.5],
    grieving: [-0.9, -0.75],
    hopeless: [-0.65, -0.85],
    numb: [-0.3, -0.95],
};

// Custom emotions have no hand-placed point. They sit in the middle of the
// cell their category and energy band describe, on a 3 x 3 grid.
const CATEGORY_VALENCE: Record<EmotionCategory, number> = {
    negative: -0.6,
    neutral: 0,
    positive: 0.6,
};

const BAND_AROUSAL: Record<EmotionEnergyBand, number> = {
    low: -0.6,
    neutral: 0,
    high: 0.6,
};

/** The hand-placed point for a built-in emotion name, or null for custom names. */
export function getDefaultEmotionPoint(name: string): AffectPoint | null {
    const key = name.trim().toLowerCase();
    // Own keys only: a custom name such as "constructor" is not a built-in.
    const point = Object.prototype.hasOwnProperty.call(DEFAULT_EMOTION_POINTS, key)
        ? DEFAULT_EMOTION_POINTS[key]
        : null;
    return point ? { valence: point[0], arousal: point[1] } : null;
}

export function resolveEmotionPoint(
    emotion: Pick<Emotion, "name" | "category" | "energy">
): AffectPoint {
    return (
        getDefaultEmotionPoint(emotion.name) ?? {
            valence: CATEGORY_VALENCE[emotion.category],
            arousal: BAND_AROUSAL[resolveEmotionEnergyBand(emotion)],
        }
    );
}

const clampUnit = (value: number) => Math.max(-1, Math.min(1, value));

/**
 * Places a mood (0 best to 10 worst) and energy (0 drained to 10 wired) rating
 * on the map. Mood 5 and energy 5 is the centre.
 */
export function affectPointFromRatings(mood: number, energy: number): AffectPoint {
    return {
        valence: clampUnit(1 - mood / 5),
        arousal: clampUnit(energy / 5 - 1),
    };
}
