/**
 * Pure layout for the feelings map: where the camera shows each emotion,
 * which emotions get a text label, and how labels move apart so none
 * overlap. The FeelingsMap component only renders the result.
 */
import type { AffectPoint } from "../../../domain/emotionMap";

/** Labels at the starting zoom. More words get one as the map zooms in. */
export const MAP_LABEL_COUNT = 14;

/** At zoom 1 the whole plane fits; the map opens a little closer, on you. */
export const MIN_ZOOM = 1;
export const START_ZOOM = 1.6;
export const MAX_ZOOM = 5;
/** At zoom 1 the plane fills this share of the map, so edge dots stay whole. */
const PLANE_FILL = 0.92;
/** How far past the plane's edge the camera may pan, in affect units. */
const PLANE_MARGIN = 0.08;

/** Where the map looks: the affect point at its centre, and how close. */
export type MapView = { center: AffectPoint; zoom: number };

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
    /** Centre of the dot or label in this view, in points from the map's top-left corner. */
    x: number;
    y: number;
    labelled: boolean;
    /** Distance from the view's centre, in affect units. 0 to about 2.8. */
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
    view: MapView;
    selected: ReadonlySet<string>;
    /** Side of the square map, in points. */
    size: number;
    labelSize: (name: string) => LabelSize;
    /** Defaults to labelCountAt(view.zoom). */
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

/** Points per affect unit on a map of side `size` at `zoom`. */
export function mapScale(size: number, zoom: number): number {
    "worklet";
    return (size / 2) * PLANE_FILL * zoom;
}

/** Screen x, in points from the map's left edge, of a valence. */
export function toScreenX(valence: number, centerValence: number, zoom: number, size: number): number {
    "worklet";
    return size / 2 + (valence - centerValence) * mapScale(size, zoom);
}

/** Screen y, in points from the map's top edge, of an arousal. */
export function toScreenY(arousal: number, centerArousal: number, zoom: number, size: number): number {
    "worklet";
    return size / 2 - (arousal - centerArousal) * mapScale(size, zoom);
}

export function clampZoom(zoom: number): number {
    "worklet";
    return Math.max(MIN_ZOOM, Math.min(MAX_ZOOM, zoom));
}

/** Farthest the centre may move from 0 on each axis at `zoom`, so the plane still fills the map. */
export function centerReach(zoom: number): number {
    "worklet";
    return Math.max(0, 1 + PLANE_MARGIN - 1 / (PLANE_FILL * zoom));
}

export function clampCenter(value: number, zoom: number): number {
    "worklet";
    const reach = centerReach(zoom);
    return Math.max(-reach, Math.min(reach, value));
}

/** A view of `point` at `zoom`, moved in where the plane would end. */
export function viewAround(point: AffectPoint, zoom: number): MapView {
    const z = clampZoom(zoom);
    return {
        center: { valence: clampCenter(point.valence, z), arousal: clampCenter(point.arousal, z) },
        zoom: z,
    };
}

/** The affect point under a touch at (x, y) points on a map of side `size`. */
export function affectPointAtTouch(x: number, y: number, size: number, view: MapView): AffectPoint {
    const scale = mapScale(size, view.zoom);
    return {
        valence: clamp(view.center.valence + (x - size / 2) / scale, -1, 1),
        arousal: clamp(view.center.arousal - (y - size / 2) / scale, -1, 1),
    };
}

/**
 * Labels for a view at `zoom`. The count grows with the area zoomed into, so
 * labels stay as dense on screen; the words in view run out first.
 */
export const labelCountAt = (zoom: number) =>
    Math.round(MAP_LABEL_COUNT * (zoom / START_ZOOM) ** 2);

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
        const room = Math.max(0, 1 - Math.max(Math.abs(valence), Math.abs(arousal)));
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
    view,
    selected,
    size,
    labelSize,
    labelCount = labelCountAt(view.zoom),
    youSize = 0,
}: FeelingsMapLayoutInput<T>): FeelingsMapLayout<T> {
    const { center, zoom } = view;
    const toX = (valence: number) => toScreenX(valence, center.valence, zoom, size);
    const toY = (arousal: number) => toScreenY(arousal, center.arousal, zoom, size);
    const inView = (x: number, y: number) => x >= 0 && x <= size && y >= 0 && y <= size;

    const placed: (T & Placement)[] = spreadTies(entries).map((entry) => ({
        ...entry,
        x: toX(entry.point.valence),
        y: toY(entry.point.arousal),
        labelled: false,
        distance: distanceBetween(entry.point, center),
    }));

    // Only words whose point is on screen get a label; the rest stay dots
    // until the map moves to them.
    const candidates = nearestFirst(
        placed.filter((entry) => inView(entry.x, entry.y)),
        center
    )
        .filter((entry, rank) => rank < labelCount || selected.has(entry.name))
        .map(({ name, x, y }) => {
            const { width, height } = labelSize(name);
            // Cut to the map, so a box always fits between the walls.
            const w = Math.min(width + LABEL_GAP, size - 2 * EDGE_INSET);
            const h = Math.min(height + LABEL_GAP, size - 2 * EDGE_INSET);
            return { name, x, y, homeX: x, homeY: y, w, h };
        });
    const you = { x: toX(me.valence), y: toY(me.arousal) };
    const marker =
        youSize > 0 && inView(you.x, you.y)
            ? [{ name: "", ...you, homeX: you.x, homeY: you.y, w: youSize, h: youSize }]
            : [];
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
