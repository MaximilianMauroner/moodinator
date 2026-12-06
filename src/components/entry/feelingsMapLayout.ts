/**
 * Pure layout for the feelings map: which emotions get a text label, where
 * every emotion lands under the lens, and how labels move apart so none
 * overlap. The FeelingsMap component only renders the result.
 */
import type { AffectPoint } from "../../../domain/emotionMap";

/** Emotions nearest the focus that get a text label. Selected ones always do. */
export const MAP_LABEL_COUNT = 14;

// Fisheye lens. Near the focus, distances grow by (1 + LENS_STRENGTH); far
// away they shrink, so the whole plane still fits. LENS_RADIUS is the true
// distance that keeps its length.
const LENS_RADIUS = 2.2;
const LENS_STRENGTH = 0.5;
// Lensed points stay within -0.95 to 0.95, so edge dots are not cut off.
const LENS_EDGE = 0.95;

/** Space kept clear around each label, in points. */
const LABEL_GAP = 6;
/** Space between a label and the edge of the map, in points. */
const EDGE_INSET = 2;
const MAX_SEPARATION_PASSES = 80;
/** Grid step, in points, when searching for a free spot for a label. */
const SPOT_STEP = 6;
/**
 * Farthest an unselected label may sit from its own point, as a share of the
 * map side. Past this the label would point at the wrong place, so the word
 * stays a dot.
 */
const MAX_LABEL_SHIFT = 0.2;
/** Overlap smaller than this, in points, counts as touching. */
const OVERLAP_EPSILON = 0.01;
/**
 * Emotions that share a point, such as custom emotions in the same category
 * and energy band, fan out around it this far apart, in map units. Each then
 * has its own dot to tap, so every one can become the nearest.
 */
const TIE_SPREAD = 0.05;

/**
 * Widest a label may be on a map of side `size`, in points. Labels are cut
 * to this width so their box always fits inside the map.
 */
export const maxLabelWidth = (size: number) => Math.max(0, size - 2 * EDGE_INSET - LABEL_GAP);

export type LabelSize = { width: number; height: number };

export type MapEntry = { name: string; point: AffectPoint };

export type Placement = {
    /** Centre of the dot or label, in points from the map's top-left corner. */
    x: number;
    y: number;
    labelled: boolean;
    /** True distance from the focus, before the lens. 0 to about 2.8. */
    distance: number;
};

export type FeelingsMapLayout<T extends MapEntry = MapEntry> = {
    /** The input entries, in their order, each with its placement. */
    entries: (T & Placement)[];
    /** Centre of the "you" ring, in points. */
    you: { x: number; y: number };
};

export type FeelingsMapLayoutInput<T extends MapEntry = MapEntry> = {
    entries: readonly T[];
    /** The user's own mood and energy. */
    me: AffectPoint;
    /** Where the lens looks. Equal to `me` until the user taps elsewhere. */
    focus: AffectPoint;
    selected: ReadonlySet<string>;
    /** Side of the square map, in points. */
    size: number;
    labelSize: (name: string) => LabelSize;
    labelCount?: number;
    /** Side of the "you" marker, in points. Labels keep clear of it. */
    youSize?: number;
};

const clamp = (value: number, min: number, max: number) =>
    Math.max(min, Math.min(max, value));

const distanceBetween = (a: AffectPoint, b: AffectPoint) =>
    Math.hypot(a.valence - b.valence, a.arousal - b.arousal);

/** Entries by true distance from `focus`, nearest first, ties by name. */
export function nearestFirst<T extends MapEntry>(entries: readonly T[], focus: AffectPoint): T[] {
    return [...entries].sort(
        (a, b) =>
            distanceBetween(a.point, focus) - distanceBetween(b.point, focus) ||
            a.name.localeCompare(b.name)
    );
}

/** Moves a true point to where it shows under a lens centred on `focus`. */
export function lensPoint(point: AffectPoint, focus: AffectPoint): AffectPoint {
    const dx = point.valence - focus.valence;
    const dy = point.arousal - focus.arousal;
    const r = Math.hypot(dx, dy);
    const scale = r === 0 ? 0 : lensRadius(r) / r;
    return {
        valence: clamp(focus.valence + dx * scale, -LENS_EDGE, LENS_EDGE),
        arousal: clamp(focus.arousal + dy * scale, -LENS_EDGE, LENS_EDGE),
    };
}

/** Inverse of lensPoint: the true point under a spot on the lensed map. */
export function unlensPoint(point: AffectPoint, focus: AffectPoint): AffectPoint {
    const dx = point.valence - focus.valence;
    const dy = point.arousal - focus.arousal;
    const shown = Math.hypot(dx, dy);
    if (shown === 0) return focus;
    // The inverse has a pole at (1 + K) / K; stay just below it.
    const q = Math.min(shown / LENS_RADIUS, (LENS_STRENGTH + 1) / LENS_STRENGTH - 0.01);
    const r = (LENS_RADIUS * q) / (LENS_STRENGTH + 1 - LENS_STRENGTH * q);
    return {
        valence: clamp(focus.valence + (dx * r) / shown, -1, 1),
        arousal: clamp(focus.arousal + (dy * r) / shown, -1, 1),
    };
}

function lensRadius(r: number): number {
    const n = r / LENS_RADIUS;
    return (LENS_RADIUS * (LENS_STRENGTH + 1) * n) / (LENS_STRENGTH * n + 1);
}

/** The true point under a touch at (x, y) points on a map of side `size`. */
export function affectPointAtTouch(
    x: number,
    y: number,
    size: number,
    focus: AffectPoint
): AffectPoint {
    return unlensPoint(
        { valence: (x / size) * 2 - 1, arousal: 1 - (y / size) * 2 },
        focus
    );
}

/** A label box. (x, y) is its centre; (homeX, homeY) is where its point is drawn. */
type Box = { name: string; x: number; y: number; homeX: number; homeY: number; w: number; h: number };

/** How far two boxes overlap on each axis, with b centred at (x, y). */
function overlapOf(a: Box, b: Box, x = b.x, y = b.y) {
    return {
        x: (a.w + b.w) / 2 - Math.abs(a.x - x),
        y: (a.h + b.h) / 2 - Math.abs(a.y - y),
    };
}

const isOverlap = (o: { x: number; y: number }) =>
    o.x > OVERLAP_EPSILON && o.y > OVERLAP_EPSILON;

/** Whether `box`, centred at (x, y), would overlap any placed box. */
const clashes = (placed: readonly Box[], box: Box, x: number, y: number) =>
    placed.some((other) => isOverlap(overlapOf(other, box, x, y)));

/**
 * Pushes overlapping boxes apart pair by pair, along the axis that needs less
 * travel, and keeps each box inside the square. Sideways pushes win ties by a
 * wide margin, so a word stays at its own energy level where it can.
 */
function separate(start: readonly Box[], size: number): Box[] {
    const boxes = start.map((box) => ({
        ...box,
        x: clamp(box.x, box.w / 2 + EDGE_INSET, size - box.w / 2 - EDGE_INSET),
        y: clamp(box.y, box.h / 2 + EDGE_INSET, size - box.h / 2 - EDGE_INSET),
    }));

    // Free space between a box and the wall it would move toward.
    const room = (box: Box, axis: "x" | "y", direction: number) => {
        const half = (axis === "x" ? box.w : box.h) / 2 + EDGE_INSET;
        return direction < 0 ? box[axis] - half : size - half - box[axis];
    };

    // Moves a and b apart by `amount` along one axis, half each, unless one
    // is near a wall; then the other moves further. False if both are stuck.
    const push = (a: Box, b: Box, axis: "x" | "y", amount: number) => {
        const away = a[axis] < b[axis] ? -1 : 1;
        const roomA = room(a, axis, away);
        const roomB = room(b, axis, -away);
        if (roomA + roomB < amount) return false;
        const moveB = Math.min(amount - Math.min(amount / 2, roomA), roomB);
        a[axis] += away * (amount - moveB);
        b[axis] -= away * moveB;
        return true;
    };

    for (let pass = 0; pass < MAX_SEPARATION_PASSES; pass++) {
        let moved = false;
        for (let i = 0; i < boxes.length; i++) {
            for (let j = i + 1; j < boxes.length; j++) {
                const a = boxes[i];
                const b = boxes[j];
                const o = overlapOf(a, b);
                if (!isOverlap(o)) continue;
                const sideways = o.x * 0.6 < o.y;
                moved =
                    (sideways
                        ? push(a, b, "x", o.x) || push(a, b, "y", o.y)
                        : push(a, b, "y", o.y) || push(a, b, "x", o.x)) || moved;
            }
        }
        if (!moved) break;
    }
    return boxes;
}


/**
 * The free spot nearest the box's own point, within `limit` points of it.
 * Searches square rings outward from the point and stops once a ring lies
 * farther out than the best spot so far.
 */
function nearestFreeSpot(
    box: Box,
    placed: readonly Box[],
    size: number,
    limit: number
): { x: number; y: number } | null {
    const best = { x: 0, y: 0, shift: limit, found: false };
    const xMin = box.w / 2 + EDGE_INSET;
    const xMax = size - box.w / 2 - EDGE_INSET;
    const yMin = box.h / 2 + EDGE_INSET;
    const yMax = size - box.h / 2 - EDGE_INSET;
    const consider = (dx: number, dy: number) => {
        // Spots past a wall move onto it, so exact edge positions are tried too.
        const x = clamp(box.homeX + dx, xMin, xMax);
        const y = clamp(box.homeY + dy, yMin, yMax);
        const shift = Math.hypot(x - box.homeX, y - box.homeY);
        if (shift > best.shift || clashes(placed, box, x, y)) return;
        Object.assign(best, { x, y, shift, found: true });
    };
    for (let ring = 0; ring <= Math.min(best.shift, size); ring += SPOT_STEP) {
        if (ring === 0) consider(0, 0);
        for (let along = -ring; along <= ring; along += SPOT_STEP) {
            consider(along, -ring);
            consider(along, ring);
            consider(-ring, along);
            consider(ring, along);
        }
    }
    return best.found ? { x: best.x, y: best.y } : null;
}

/**
 * Pairwise separation can stall when labels crowd a corner or the text is
 * large. Keep its result where it is clean. Place selected labels first, then
 * the rest nearest first; move a label that clashes, or has drifted too far
 * from its point, to the nearest free spot. Failing that, the word stays a
 * dot. A selected word keeps its label wherever it ends up.
 */
function settle(
    boxes: readonly Box[],
    pinned: ReadonlySet<string>,
    size: number,
    obstacles: readonly Box[]
): Box[] {
    const order = [...boxes].sort(
        (a, b) => Number(pinned.has(b.name)) - Number(pinned.has(a.name))
    );
    const taken: Box[] = [...obstacles];
    for (const box of order) {
        const limit = pinned.has(box.name) ? Infinity : MAX_LABEL_SHIFT * size;
        const shift = Math.hypot(box.x - box.homeX, box.y - box.homeY);
        const clean = shift <= limit && !clashes(taken, box, box.x, box.y);
        if (clean) {
            taken.push(box);
            continue;
        }
        const spot = nearestFreeSpot(box, taken, size, limit);
        if (spot) taken.push({ ...box, ...spot });
        else if (pinned.has(box.name)) taken.push(box);
    }
    return taken.slice(obstacles.length);
}

/** Fans out entries that share a point, in name order, on a small spiral. */
function spreadTies<T extends MapEntry>(entries: readonly T[]): T[] {
    const groups = new Map<string, T[]>();
    for (const entry of entries) {
        const key = `${entry.point.valence},${entry.point.arousal}`;
        groups.set(key, [...(groups.get(key) ?? []), entry]);
    }
    const spread = new Map<T, AffectPoint>();
    for (const group of groups.values()) {
        if (group.length < 2) continue;
        // A large group near an edge shrinks to fit, so no dot is pushed onto
        // the edge where it would land on another.
        const { valence, arousal } = group[0].point;
        const room = Math.max(0, LENS_EDGE - Math.max(Math.abs(valence), Math.abs(arousal)));
        const step = Math.min(TIE_SPREAD, room / Math.sqrt(group.length));
        [...group]
            .sort((a, b) => a.name.localeCompare(b.name))
            .forEach((entry, k) => {
                // Sunflower spiral: even spacing for any group size.
                const r = step * Math.sqrt(k + 0.5);
                const angle = k * 2.39996;
                spread.set(entry, {
                    valence: clamp(entry.point.valence + r * Math.cos(angle), -1, 1),
                    arousal: clamp(entry.point.arousal + r * Math.sin(angle), -1, 1),
                });
            });
    }
    return entries.map((entry) => {
        const point = spread.get(entry);
        return point ? { ...entry, point } : entry;
    });
}

export function layoutFeelingsMap<T extends MapEntry>({
    entries,
    me,
    focus,
    selected,
    size,
    labelSize,
    labelCount = MAP_LABEL_COUNT,
    youSize = 0,
}: FeelingsMapLayoutInput<T>): FeelingsMapLayout<T> {
    const toX = (valence: number) => ((valence + 1) / 2) * size;
    const toY = (arousal: number) => ((1 - arousal) / 2) * size;

    const placed: (T & Placement)[] = spreadTies(entries).map((entry) => {
        const shown = lensPoint(entry.point, focus);
        return {
            ...entry,
            x: toX(shown.valence),
            y: toY(shown.arousal),
            labelled: false,
            distance: distanceBetween(entry.point, focus),
        };
    });

    const candidates = nearestFirst(placed, focus)
        .filter((entry, rank) => rank < labelCount || selected.has(entry.name))
        .map(({ name, x, y }) => {
            const { width, height } = labelSize(name);
            // Cut to the map, so a box always fits between the walls.
            const w = Math.min(width + LABEL_GAP, size - 2 * EDGE_INSET);
            const h = Math.min(height + LABEL_GAP, size - 2 * EDGE_INSET);
            return { name, x, y, homeX: x, homeY: y, w, h };
        });
    const shownMe = lensPoint(me, focus);
    const you = { x: toX(shownMe.valence), y: toY(shownMe.arousal) };
    const marker = youSize > 0 ? [{ name: "", ...you, homeX: you.x, homeY: you.y, w: youSize, h: youSize }] : [];
    const boxes = settle(separate(candidates, size), selected, size, marker);

    const labelled = new Map(boxes.map((box) => [box.name, box]));
    return {
        entries: placed.map((entry) => {
            const box = labelled.get(entry.name);
            return box ? { ...entry, x: box.x, y: box.y, labelled: true } : entry;
        }),
        you,
    };
}
