import { describe, expect, it } from "vitest";
import { DEFAULT_EMOTIONS } from "../../domain/entrySettings";
import {
    affectPointFromRatings,
    resolveEmotionPoint,
    type AffectPoint,
} from "../../domain/emotionMap";
import {
    MAP_LABEL_COUNT,
    affectPointAtTouch,
    layoutFeelingsMap,
    START_ZOOM,
    MAX_ZOOM,
    clampCenter,
    mapScale,
    toScreenX,
    toScreenY,
    viewAround,
    type MapView,
    type FeelingsMapLayout,
    type LabelSize,
    type MapEntry,
} from "@/components/entry/feelingsMapLayout";

const entries: MapEntry[] = DEFAULT_EMOTIONS.map((emotion) => ({
    name: emotion.name,
    point: resolveEmotionPoint(emotion),
}));

/** Roughly a 13 pt pill: 10 pt padding each side, 5 pt top and bottom. */
const pillSize = (scale: number) => (name: string): LabelSize => ({
    width: (20 + 7.4 * name.length) * scale,
    height: 26 * scale,
});

function labelBoxes(layout: FeelingsMapLayout, size: (name: string) => LabelSize) {
    return layout.entries
        .filter((entry) => entry.labelled)
        .map((entry) => ({ ...entry, ...size(entry.name) }));
}

function overlappingPairs(layout: FeelingsMapLayout, size: (name: string) => LabelSize) {
    const boxes = labelBoxes(layout, size);
    const pairs: string[] = [];
    for (let i = 0; i < boxes.length; i++) {
        for (let j = i + 1; j < boxes.length; j++) {
            const a = boxes[i];
            const b = boxes[j];
            const ox = (a.width + b.width) / 2 - Math.abs(a.x - b.x);
            const oy = (a.height + b.height) / 2 - Math.abs(a.y - b.y);
            if (ox > 0 && oy > 0) pairs.push(`${a.name}/${b.name}`);
        }
    }
    return pairs;
}

const labelledNames = (layout: FeelingsMapLayout) =>
    layout.entries.filter((entry) => entry.labelled).map((entry) => entry.name);

const RATINGS = [0, 2, 4, 5, 6, 8, 10];
const SELECTIONS: string[][] = [[], ["Hopeless", "Excited", "Tired"], ["Angry", "Relaxed"]];

/** Where an entry's own point is drawn, before labels move apart. */
function homeOf(name: string, view: MapView, side: number) {
    const { point } = entries.find((entry) => entry.name === name)!;
    return {
        x: toScreenX(point.valence, view.center.valence, view.zoom, side),
        y: toScreenY(point.arousal, view.center.arousal, view.zoom, side),
    };
}

/** The map as it opens, centred on `point`. */
const at = (point: AffectPoint, zoom = START_ZOOM) => viewAround(point, zoom);

describe("feelings map layout", () => {
    it("never overlaps labels, keeps them inside the square and near their own point", () => {
        // One assertion at the end: per-label expect calls make this sweep slow.
        const problems: string[] = [];
        for (const side of [361, 300]) {
            for (const scale of [1, 1.3, 2]) {
                const size = pillSize(scale);
                for (const mood of RATINGS) {
                    for (const energy of RATINGS) {
                        for (const picked of SELECTIONS) {
                          for (const zoom of [1, START_ZOOM, MAX_ZOOM]) {
                            const me = affectPointFromRatings(mood, energy);
                            const view = at(me, zoom);
                            const layout = layoutFeelingsMap({
                                entries,
                                me,
                                view,
                                selected: new Set(picked),
                                size: side,
                                labelSize: size,
                            });
                            const where = `side ${side}, scale ${scale}, mood ${mood}, energy ${energy}, zoom ${zoom}`;
                            for (const pair of overlappingPairs(layout, size)) {
                                problems.push(`${where}: ${pair} overlap`);
                            }
                            for (const box of labelBoxes(layout, size)) {
                                const inside =
                                    box.x - box.width / 2 >= 0 &&
                                    box.x + box.width / 2 <= side &&
                                    box.y - box.height / 2 >= 0 &&
                                    box.y + box.height / 2 <= side;
                                if (!inside) problems.push(`${where}: ${box.name} outside`);
                                if (picked.includes(box.name)) continue;
                                const home = homeOf(box.name, view, side);
                                if (Math.hypot(box.x - home.x, box.y - home.y) > side / 5 + 1e-6) {
                                    problems.push(`${where}: ${box.name} far from its point`);
                                }
                            }
                            const labelled = labelledNames(layout);
                            for (const name of picked) {
                                const home = homeOf(name, view, side);
                                const onScreen = home.x >= 0 && home.x <= side && home.y >= 0 && home.y <= side;
                                if (onScreen && !labelled.includes(name)) problems.push(`${where}: ${name} unlabelled`);
                            }
                          }
                        }
                    }
                }
            }
        }
        expect(problems).toEqual([]);
    });

    it("labels the 14 emotions nearest the centre, plus every selected one on screen", () => {
        const me = affectPointFromRatings(1, 9); // pleasant and charged
        const layout = layoutFeelingsMap({
            entries,
            me,
            view: at(me),
            selected: new Set(["Anxious"]),
            size: 361,
            labelSize: pillSize(1),
        });
        const labelled = labelledNames(layout);

        expect(labelled).toHaveLength(MAP_LABEL_COUNT + 1);
        expect(labelled).toEqual(expect.arrayContaining(["Excited", "Energetic", "Inspired", "Anxious"]));
        expect(labelled).not.toContain("Grieving");
        expect(labelled).not.toContain("Numb");

        const nearestUnlabelled = Math.min(
            ...layout.entries.filter((e) => !e.labelled).map((e) => e.distance)
        );
        const farthestNearLabel = Math.max(
            ...layout.entries
                .filter((e) => e.labelled && e.name !== "Anxious")
                .map((e) => e.distance)
        );
        expect(farthestNearLabel).toBeLessThanOrEqual(nearestUnlabelled);
    });

    it("moves the labels with the focus", () => {
        const me = affectPointFromRatings(1, 9);
        const focus = resolveEmotionPoint({ name: "Sad", category: "negative" });
        const layout = layoutFeelingsMap({
            entries,
            me,
            view: at(focus),
            selected: new Set(),
            size: 361,
            labelSize: pillSize(1),
        });

        expect(labelledNames(layout)).toEqual(expect.arrayContaining(["Sad", "Grieving", "Lonely"]));
        expect(labelledNames(layout)).not.toContain("Excited");
    });

    it("drops far labels, never selected ones, when large text cannot fit", () => {
        const me = affectPointFromRatings(5, 5);
        const huge = pillSize(3);
        const layout = layoutFeelingsMap({
            entries,
            me,
            view: at(me),
            selected: new Set(["Anxious", "Hopeful"]),
            size: 300,
            labelSize: huge,
        });

        expect(overlappingPairs(layout, huge)).toEqual([]);
        expect(labelledNames(layout).length).toBeLessThan(MAP_LABEL_COUNT + 2);
        expect(labelledNames(layout)).toEqual(expect.arrayContaining(["Anxious", "Hopeful"]));
    });

    it("places a custom emotion at its category and energy band", () => {
        const custom = { name: "Restless", category: "negative" as const, energy: "high" as const };
        const me = affectPointFromRatings(5, 5);
        const layout = layoutFeelingsMap({
            entries: [{ name: custom.name, point: resolveEmotionPoint(custom) }],
            me,
            view: at(me),
            selected: new Set(),
            size: 200,
            labelSize: pillSize(1),
        });
        const [placed] = layout.entries;

        // Unpleasant (left half) and charged (top half).
        expect(placed.x).toBeLessThan(100);
        expect(placed.y).toBeLessThan(100);
    });
});

describe("feelings map camera", () => {
    const side = 361;

    it("reads a tap on the you ring as the user's own point, at any zoom", () => {
        const me = affectPointFromRatings(3, 7);
        for (const zoom of [1, START_ZOOM, MAX_ZOOM]) {
            const view = at({ valence: 0.3, arousal: -0.2 }, zoom);
            const layout = layoutFeelingsMap({
                entries,
                me,
                view,
                selected: new Set(),
                size: side,
                labelSize: pillSize(1),
            });
            const tapped = affectPointAtTouch(layout.you.x, layout.you.y, side, view);
            expect(tapped.valence).toBeCloseTo(me.valence, 6);
            expect(tapped.arousal).toBeCloseTo(me.arousal, 6);
        }
    });

    it("stops a pan just past the plane's edge", () => {
        for (const zoom of [1, START_ZOOM, MAX_ZOOM]) {
            const center = clampCenter(5, zoom);
            // The plane's right edge (valence 1) stays on screen, with only a
            // narrow strip of empty map beyond it.
            const right = toScreenX(1, center, zoom, side);
            expect(right).toBeLessThanOrEqual(side);
            expect(right).toBeGreaterThan(side - mapScale(side, zoom) * 0.1);
        }
    });

    it("labels more words as the map zooms in", () => {
        const me = affectPointFromRatings(5, 5);
        const count = (zoom: number) =>
            labelledNames(
                layoutFeelingsMap({
                    entries,
                    me,
                    view: at(me, zoom),
                    selected: new Set(),
                    size: side,
                    labelSize: pillSize(1),
                })
            ).length;
        expect(count(1)).toBeLessThan(count(START_ZOOM));
    });

    it("labels every word on screen once zoomed in close", () => {
        const excited = resolveEmotionPoint({ name: "Excited", category: "positive" });
        const view = at(excited, 3);
        const layout = layoutFeelingsMap({
            entries,
            me: excited,
            view,
            selected: new Set(),
            size: side,
            labelSize: pillSize(1),
        });
        const onScreen = layout.entries.filter(({ name }) => {
            const home = homeOf(name, view, side);
            return home.x >= 0 && home.x <= side && home.y >= 0 && home.y <= side;
        });
        expect(onScreen.length).toBeGreaterThan(3);
        expect(onScreen.filter((entry) => !entry.labelled).map((entry) => entry.name)).toEqual([]);
    });

    it("labels only words whose point is on screen", () => {
        const corner = { valence: 0.8, arousal: 0.8 };
        const layout = layoutFeelingsMap({
            entries,
            me: corner,
            view: at(corner, MAX_ZOOM),
            selected: new Set(["Hopeless"]),
            size: side,
            labelSize: pillSize(1),
        });
        expect(labelledNames(layout)).not.toContain("Hopeless");
        for (const entry of layout.entries.filter((e) => e.labelled)) {
            const home = homeOf(entry.name, at(corner, MAX_ZOOM), side);
            expect(home.x >= 0 && home.x <= side && home.y >= 0 && home.y <= side, entry.name).toBe(true);
        }
    });
});

describe("feelings map edge cases", () => {
    const me = affectPointFromRatings(5, 5);
    const base = { me, view: at(me), selected: new Set<string>(), size: 361, labelSize: pillSize(1) };

    it("lets every custom emotion in a crowded cell become the nearest, by tapping its dot", () => {
        const crowd: MapEntry[] = Array.from({ length: 15 }, (_, i) => ({
            name: `Custom ${String(i).padStart(2, "0")}`,
            point: { valence: 0, arousal: 0 },
        }));
        const dots = layoutFeelingsMap({ ...base, entries: crowd }).entries;

        expect(new Set(dots.map((dot) => `${dot.point.valence},${dot.point.arousal}`)).size).toBe(15);
        for (const dot of dots) {
            const looked = layoutFeelingsMap({ ...base, entries: crowd, view: at(dot.point) });
            expect(labelledNames(looked), dot.name).toContain(dot.name);
        }
    });

    it("keeps labels clear of the you marker", () => {
        const youSize = 30;
        const neutral: MapEntry = { name: "Steady", point: { valence: 0, arousal: 0 } };
        for (const mood of RATINGS) {
            for (const energy of RATINGS) {
                const here = affectPointFromRatings(mood, energy);
                const layout = layoutFeelingsMap({
                    ...base,
                    entries: [...entries, neutral],
                    me: here,
                    view: at(here),
                    youSize,
                });
                for (const label of labelBoxes(layout, pillSize(1))) {
                    const ox = (label.width + youSize) / 2 - Math.abs(label.x - layout.you.x);
                    const oy = (label.height + youSize) / 2 - Math.abs(label.y - layout.you.y);
                    expect(ox > 0.01 && oy > 0.01, `${label.name} at ${mood}/${energy}`).toBe(false);
                }
            }
        }
    });

    it("keeps a selected label wider than the map inside it", () => {
        // Unselected, a label this far from its point stays a dot.
        const layout = layoutFeelingsMap({
            ...base,
            selected: new Set(["Long"]),
            size: 300,
            entries: [{ name: "Long", point: { valence: 0.6, arousal: 0 } }],
            labelSize: () => ({ width: 300, height: 26 }),
        });
        const [label] = layout.entries;
        expect(label.labelled).toBe(true);
        // The component cuts the label to maxLabelWidth, so the box is the map minus its insets.
        expect(label.x - 296 / 2).toBeGreaterThanOrEqual(0);
        expect(label.x + 296 / 2).toBeLessThanOrEqual(300);
    });

    it("labels a long custom emotion once its dot is tapped", () => {
        const long: MapEntry = { name: "Long", point: { valence: 0.6, arousal: 0 } };
        const layout = layoutFeelingsMap({
            ...base,
            entries: [...entries, long],
            view: at(long.point),
            // FeelingsMap wraps long names onto two lines at half the map.
            labelSize: (name) => (name === "Long" ? { width: 361 / 2, height: 42 } : pillSize(1)(name)),
        });
        expect(labelledNames(layout)).toContain("Long");
    });

    it("keeps a wide selected label clear of the you marker", () => {
        const youSize = 30;
        const layout = layoutFeelingsMap({
            ...base,
            entries: [{ name: "Long", point: { valence: 0.6, arousal: 0 } }],
            selected: new Set(["Long"]),
            labelSize: () => ({ width: 349, height: 26 }),
            youSize,
        });
        const [label] = layout.entries;
        const ox = (349 + youSize) / 2 - Math.abs(label.x - layout.you.x);
        const oy = (26 + youSize) / 2 - Math.abs(label.y - layout.you.y);
        expect(ox > 0.01 && oy > 0.01).toBe(false);
    });

    it("gives each of 60 custom emotions in a corner cell its own dot", () => {
        const crowd: MapEntry[] = Array.from({ length: 60 }, (_, i) => ({
            name: `Custom ${String(i).padStart(2, "0")}`,
            point: { valence: 0.6, arousal: 0.6 },
        }));
        for (const mood of RATINGS) {
            for (const energy of RATINGS) {
                const here = affectPointFromRatings(mood, energy);
                const layout = layoutFeelingsMap({ ...base, size: 300, entries: crowd, me: here, view: at(here) });
                const dots = layout.entries.filter((entry) => !entry.labelled);
                const spots = dots.map((entry) => `${entry.x.toFixed(1)},${entry.y.toFixed(1)}`);
                expect(new Set(spots).size, `${mood}/${energy}`).toBe(dots.length);
            }
        }
    });
});

