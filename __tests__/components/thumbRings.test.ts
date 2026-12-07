import { describe, expect, it } from "vitest";
import {
  GATE_ANGLE,
  GATE_HOLD_MS,
  GATE_MOOD,
  GATE_STEP_PAUSE_MS,
  RING_BOX,
  RING_END_ANGLE,
  RING_RADIUS,
  RING_START_ANGLE,
  RING_WIDTH,
  arcPath,
  energyAngle,
  energyAtAngle,
  finishGateHold,
  knobFrame,
  levelAt,
  moodAngle,
  moodAtAngle,
  ringAt,
  ringPoint,
  startMoodSweep,
  stepEnergy,
  stepMood,
  sweepMood,
} from "@/components/entry/thumbRingGeometry";

const LEVELS = Array.from({ length: 11 }, (_, level) => level);

describe("ring mapping", () => {
  it("puts the best mood and the most energy at the top end of each ring", () => {
    expect(moodAngle(0)).toBe(RING_END_ANGLE);
    expect(moodAngle(10)).toBe(RING_START_ANGLE);
    expect(energyAngle(10)).toBe(RING_END_ANGLE);
    expect(energyAngle(0)).toBe(RING_START_ANGLE);
  });

  it("maps every level to an angle and back", () => {
    for (const level of LEVELS) {
      expect(moodAtAngle(moodAngle(level))).toBe(level);
      expect(energyAtAngle(energyAngle(level))).toBe(level);
    }
  });

  it("keeps the end levels for angles past either end", () => {
    expect(moodAtAngle(90)).toBe(0);
    expect(moodAtAngle(0)).toBe(10);
    expect(energyAtAngle(90)).toBe(10);
    expect(energyAtAngle(0)).toBe(0);
  });

  it("leaves more travel across the gate than between other moods", () => {
    const step = moodAngle(0) - moodAngle(1);
    expect(moodAngle(GATE_MOOD) - moodAngle(GATE_MOOD + 1)).toBeCloseTo(step * 1.5);
    expect(moodAngle(GATE_MOOD + 1) - moodAngle(GATE_MOOD + 2)).toBeCloseTo(step);
    expect(moodAtAngle(GATE_ANGLE + 0.1)).toBe(GATE_MOOD);
    expect(moodAtAngle(GATE_ANGLE - 0.1)).toBe(GATE_MOOD + 1);
  });
});

describe("hand mirror", () => {
  it("mirrors every ring point across the box and keeps its height", () => {
    for (const angle of [RING_START_ANGLE, 45, RING_END_ANGLE]) {
      const right = ringPoint(RING_RADIUS.mood, angle, "right");
      const left = ringPoint(RING_RADIUS.mood, angle, "left");
      expect(left.x).toBeCloseTo(RING_BOX.width - right.x);
      expect(left.y).toBeCloseTo(right.y);
    }
  });

  it("reads the same level from mirrored touches", () => {
    for (const level of LEVELS) {
      const right = ringPoint(RING_RADIUS.mood, moodAngle(level), "right");
      const left = ringPoint(RING_RADIUS.mood, moodAngle(level), "left");
      expect(levelAt("mood", right.x, right.y, "right")).toBe(level);
      expect(levelAt("mood", left.x, left.y, "left")).toBe(level);
      const energy = ringPoint(RING_RADIUS.energy, energyAngle(level), "left");
      expect(ringAt(energy.x, energy.y, "left")).toBe("energy");
      expect(levelAt("energy", energy.x, energy.y, "left")).toBe(level);
    }
  });

  it("draws the left-hand arc the other way around", () => {
    expect(arcPath(RING_RADIUS.energy, 10, 80, "right")).toBe("M 167.0 326.0 A 196 196 0 0 1 326.0 167.0");
    expect(arcPath(RING_RADIUS.energy, 10, 80, "left")).toBe("M 193.0 326.0 A 196 196 0 0 0 34.0 167.0");
  });
});

describe("ring hit test", () => {
  it("takes touches on a band and on its round ends", () => {
    const onMood = ringPoint(RING_RADIUS.mood, 45, "right");
    const onEnergy = ringPoint(RING_RADIUS.energy, 45, "right");
    expect(ringAt(onMood.x, onMood.y, "right")).toBe("mood");
    expect(ringAt(onEnergy.x, onEnergy.y, "right")).toBe("energy");
    const cap = ringPoint(RING_RADIUS.mood, RING_START_ANGLE, "right");
    expect(ringAt(cap.x, cap.y + RING_WIDTH / 2, "right")).toBe("mood");
  });

  it("leaves every other touch to the screen behind", () => {
    const between = ringPoint((RING_RADIUS.mood + RING_RADIUS.energy) / 2, 45, "right");
    const inside = ringPoint(RING_RADIUS.energy - 60, 45, "right");
    const pastEnd = ringPoint(RING_RADIUS.mood, 0, "right");
    expect(ringAt(between.x, between.y, "right")).toBeNull();
    expect(ringAt(inside.x, inside.y, "right")).toBeNull();
    expect(ringAt(pastEnd.x, pastEnd.y, "right")).toBeNull();
    expect(ringAt(10, 10, "right")).toBeNull();
    const rightOnly = ringPoint(RING_RADIUS.mood, 20, "right");
    expect(ringAt(rightOnly.x, rightOnly.y, "left")).toBeNull();
  });
});

describe("gate before Crisis", () => {
  it("stops a sweep at Overwhelmed and keeps the level under the thumb waiting", () => {
    let state = sweepMood(startMoodSweep(4), 6);
    expect(state).toEqual({ gate: { open: false, waiting: null }, mood: 6 });
    state = sweepMood(state.gate, 10);
    expect(state).toEqual({ gate: { open: false, waiting: 10 }, mood: GATE_MOOD });
    state = sweepMood(state.gate, 9);
    expect(state).toEqual({ gate: { open: false, waiting: 9 }, mood: GATE_MOOD });
  });

  it("does not select Crisis from a touch that lifts before the hold ends", () => {
    const tap = sweepMood(startMoodSweep(2), 9);
    expect(tap.mood).toBe(GATE_MOOD);
    expect(startMoodSweep(tap.mood)).toEqual({ open: false, waiting: null });
  });

  it("opens after the hold and then follows the thumb", () => {
    const waiting = sweepMood(startMoodSweep(7), 9);
    const held = finishGateHold(waiting.gate);
    expect(held).toEqual({ gate: { open: true, waiting: null }, mood: 9 });
    expect(sweepMood(held!.gate, 10).mood).toBe(10);
  });

  it("closes again when the thumb comes back to a safe mood", () => {
    const held = finishGateHold(sweepMood(startMoodSweep(7), 10).gate)!;
    const back = sweepMood(held.gate, 8);
    expect(back).toEqual({ gate: { open: false, waiting: null }, mood: 8 });
    expect(sweepMood(back.gate, 9).mood).toBe(GATE_MOOD);
  });

  it("has nothing to open when the thumb left the gate before the hold ended", () => {
    const left = sweepMood(sweepMood(startMoodSweep(7), 9).gate, 7);
    expect(finishGateHold(left.gate)).toBeNull();
  });

  it("starts open when the mood is already past the gate", () => {
    expect(startMoodSweep(9)).toEqual({ open: true, waiting: null });
    expect(sweepMood(startMoodSweep(9), 10).mood).toBe(10);
  });

  it("holds long enough to stop a passing thumb", () => {
    expect(GATE_HOLD_MS).toBeGreaterThanOrEqual(400);
  });
});

describe("accessibility steps", () => {
  it("moves one level at a time and stays on the scale", () => {
    expect(stepMood(4, "better", Infinity)).toEqual({ mood: 3, blocked: false });
    expect(stepMood(4, "worse", 0)).toEqual({ mood: 5, blocked: false });
    expect(stepMood(0, "better", Infinity).mood).toBe(0);
    expect(stepMood(10, "worse", Infinity).mood).toBe(10);
    expect(stepEnergy(10, "more")).toBe(10);
    expect(stepEnergy(0, "less")).toBe(0);
    expect(stepEnergy(5, "more")).toBe(6);
  });

  it("stops repeated steps at the gate and lets a separate step through", () => {
    expect(stepMood(7, "worse", 50)).toEqual({ mood: GATE_MOOD, blocked: false });
    expect(stepMood(GATE_MOOD, "worse", 50)).toEqual({ mood: GATE_MOOD, blocked: true });
    expect(stepMood(GATE_MOOD, "worse", GATE_STEP_PAUSE_MS - 1).blocked).toBe(true);
    expect(stepMood(GATE_MOOD, "worse", GATE_STEP_PAUSE_MS)).toEqual({ mood: 9, blocked: false });
    expect(stepMood(GATE_MOOD, "better", 0)).toEqual({ mood: 7, blocked: false });
    expect(stepMood(9, "worse", 0)).toEqual({ mood: 10, blocked: false });
  });
});

describe("screen-reader frames", () => {
  const levels = Array.from({ length: 11 }, (_, level) => level);

  it("sits on its own ring at every level and never overlaps the other ring's frame", () => {
    for (const hand of ["left", "right"] as const) {
      for (const mood of levels) {
        const moodFrame = knobFrame("mood", mood, hand);
        const center = (frame: typeof moodFrame) => [frame.left + frame.size / 2, frame.top + frame.size / 2] as const;
        expect(ringAt(...center(moodFrame), hand)).toBe("mood");
        for (const energy of levels) {
          const energyFrame = knobFrame("energy", energy, hand);
          expect(ringAt(...center(energyFrame), hand)).toBe("energy");
          const apart =
            moodFrame.left + moodFrame.size <= energyFrame.left ||
            energyFrame.left + energyFrame.size <= moodFrame.left ||
            moodFrame.top + moodFrame.size <= energyFrame.top ||
            energyFrame.top + energyFrame.size <= moodFrame.top;
          expect(apart, `${hand} mood ${mood} energy ${energy}`).toBe(true);
        }
      }
    }
  });
});
