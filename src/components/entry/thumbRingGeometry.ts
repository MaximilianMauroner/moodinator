/**
 * Geometry and safety rules for the mood and energy rings.
 *
 * Both rings are quarter arcs around the lower corner under the thumb. All
 * geometry is in one design box; the view scales that box to its width.
 * Angles are in degrees from the bottom edge (0) to the side edge (90), so a
 * larger angle is always higher on the screen. Up a ring means a better mood
 * or more energy.
 */
import type { CheckInHand } from "@/lib/entrySettings";

export type RingId = "mood" | "energy";
export type RingLevels = { mood: number; energy: number };

export const RING_BOX = { width: 360, height: 376 } as const;
const CORNER = 360;
export const RING_RADIUS = { mood: 286, energy: 196 } as const;
export const RING_WIDTH = 56;
export const RING_START_ANGLE = 10;
export const RING_END_ANGLE = 80;
const SPAN = RING_END_ANGLE - RING_START_ANGLE;
const TOUCH_SLOP = 8;

const MAX_LEVEL = 10;
/** The worst mood a plain sweep can reach. Crisis and Emergency lie past the gate. */
export const GATE_MOOD = 8;
export const GATE_HOLD_MS = 450;
/** A step that follows another one sooner than this is a repeat and stops at the gate. */
export const GATE_STEP_PAUSE_MS = 700;
const GATE_GAP_STEPS = 0.5;
const MOOD_SLOTS = MAX_LEVEL + GATE_GAP_STEPS;

function clamp(value: number, min: number, max: number): number {
  "worklet";
  return Math.min(max, Math.max(min, value));
}

function moodSlot(mood: number): number {
  "worklet";
  return mood + (mood > GATE_MOOD ? GATE_GAP_STEPS : 0);
}

export function moodAngle(mood: number): number {
  "worklet";
  return RING_END_ANGLE - (SPAN * moodSlot(mood)) / MOOD_SLOTS;
}

export function energyAngle(energy: number): number {
  "worklet";
  return RING_START_ANGLE + (SPAN * energy) / MAX_LEVEL;
}

export const GATE_ANGLE = (moodAngle(GATE_MOOD) + moodAngle(GATE_MOOD + 1)) / 2;

export function moodAtAngle(angle: number): number {
  "worklet";
  const slot = ((RING_END_ANGLE - angle) / SPAN) * MOOD_SLOTS;
  let nearest = 0;
  for (let mood = 1; mood <= MAX_LEVEL; mood += 1) {
    if (Math.abs(moodSlot(mood) - slot) < Math.abs(moodSlot(nearest) - slot)) nearest = mood;
  }
  return nearest;
}

export function energyAtAngle(angle: number): number {
  "worklet";
  return clamp(Math.round(((angle - RING_START_ANGLE) / SPAN) * MAX_LEVEL), 0, MAX_LEVEL);
}

/** A point on a ring. The left hand mirrors the box, so its corner is the lower left. */
export function ringPoint(
  radius: number,
  angle: number,
  hand: CheckInHand,
): { x: number; y: number } {
  "worklet";
  const reach = radius * Math.cos((angle * Math.PI) / 180);
  return {
    x: hand === "right" ? CORNER - reach : reach,
    y: CORNER - radius * Math.sin((angle * Math.PI) / 180),
  };
}

/**
 * The screen-reader target of a ring: a ring-wide square on its knob. The rings
 * sit 90 apart, so the two squares never overlap and touch exploration
 * focuses the ring under the finger.
 */
export function knobFrame(
  ring: RingId,
  level: number,
  hand: CheckInHand,
): { left: number; top: number; size: number } {
  const angle = ring === "mood" ? moodAngle(level) : energyAngle(level);
  const knob = ringPoint(RING_RADIUS[ring], angle, hand);
  return { left: knob.x - RING_WIDTH / 2, top: knob.y - RING_WIDTH / 2, size: RING_WIDTH };
}

export function arcPath(radius: number, from: number, to: number, hand: CheckInHand): string {
  "worklet";
  const start = ringPoint(radius, from, hand);
  const end = ringPoint(radius, to, hand);
  const sweep = (hand === "right") === to > from ? 1 : 0;
  return `M ${start.x.toFixed(1)} ${start.y.toFixed(1)} A ${radius} ${radius} 0 0 ${sweep} ${end.x.toFixed(1)} ${end.y.toFixed(1)}`;
}

function touchAngle(x: number, y: number, hand: CheckInHand): number {
  "worklet";
  const reach = hand === "right" ? CORNER - x : x;
  return (Math.atan2(CORNER - y, reach) * 180) / Math.PI;
}

/** The angle a touch points at, held between the ends of the rings. */
export function ringAngleAt(x: number, y: number, hand: CheckInHand): number {
  "worklet";
  return clamp(touchAngle(x, y, hand), RING_START_ANGLE, RING_END_ANGLE);
}

/**
 * The ring whose band is under a touch, or null. A touch anywhere else is not
 * ours, so the screen behind can scroll or page.
 */
export function ringAt(x: number, y: number, hand: CheckInHand): RingId | null {
  "worklet";
  const angle = touchAngle(x, y, hand);
  const rings: RingId[] = ["mood", "energy"];
  for (const ring of rings) {
    const nearestOnArc = ringPoint(RING_RADIUS[ring], clamp(angle, RING_START_ANGLE, RING_END_ANGLE), hand);
    if (Math.hypot(x - nearestOnArc.x, y - nearestOnArc.y) <= RING_WIDTH / 2 + TOUCH_SLOP) return ring;
  }
  return null;
}

/** The level a touch points at on a ring. Touches past an end give that end's level. */
export function levelAt(ring: RingId, x: number, y: number, hand: CheckInHand): number {
  "worklet";
  const angle = touchAngle(x, y, hand);
  return ring === "mood" ? moodAtAngle(angle) : energyAtAngle(angle);
}

/** Where a mood sweep stands at the gate before Crisis. */
export type MoodGate = {
  /** True once a hold has opened the gate. Crisis and Emergency then follow the thumb. */
  open: boolean;
  /** The level under the thumb while it waits at the closed gate. */
  waiting: number | null;
};

/** The gate when a thumb lands. It starts open only if the mood is already past it. */
export function startMoodSweep(mood: number): MoodGate {
  return { open: mood > GATE_MOOD, waiting: null };
}

/**
 * Moves a sweep to the level under the thumb. Past a closed gate the mood
 * stays at Overwhelmed and the level waits for the hold. Coming back to a
 * safe level closes the gate again.
 */
export function sweepMood(gate: MoodGate, level: number): { gate: MoodGate; mood: number } {
  if (level <= GATE_MOOD) return { gate: { open: false, waiting: null }, mood: level };
  if (gate.open) return { gate, mood: level };
  return { gate: { open: false, waiting: level }, mood: GATE_MOOD };
}

/** Opens the gate after the hold and gives the level that was waiting, if any. */
export function finishGateHold(gate: MoodGate): { gate: MoodGate; mood: number } | null {
  if (gate.waiting === null) return null;
  return { gate: { open: true, waiting: null }, mood: gate.waiting };
}

/**
 * One accessibility or key step on the mood ring. A step toward a worse mood
 * that follows another step too soon stops at the gate, so a held key or a
 * run of quick swipes cannot reach Crisis.
 */
export function stepMood(
  mood: number,
  direction: "better" | "worse",
  msSinceLastStep: number,
): { mood: number; blocked: boolean } {
  if (direction === "worse" && mood === GATE_MOOD && msSinceLastStep < GATE_STEP_PAUSE_MS) {
    return { mood, blocked: true };
  }
  return { mood: clamp(mood + (direction === "worse" ? 1 : -1), 0, MAX_LEVEL), blocked: false };
}

export function stepEnergy(energy: number, direction: "more" | "less"): number {
  return clamp(energy + (direction === "more" ? 1 : -1), 0, MAX_LEVEL);
}
