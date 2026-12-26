import React, { useEffect, useMemo, useRef, useState } from "react";
import { AccessibilityInfo, Text, View } from "react-native";
import { Gesture, GestureDetector } from "react-native-gesture-handler";
import { runOnJS, useSharedValue, withTiming } from "react-native-reanimated";

import { useThemeColors } from "@/constants/colors";
import { getMoodRatingLabel, getMoodRatingScaleItem } from "@/constants/moodScaleInterpretation";
import { typography } from "@/constants/typography";
import { useReducedMotion } from "@/hooks/useReducedMotion";
import type { CheckInHand } from "@/lib/entrySettings";
import { haptics } from "@/lib/haptics";
import { ENERGY_LABELS } from "./EnergySlider";
import { RingArt, RingKnob, type RingPalette } from "./ThumbRingParts";
import {
  GATE_HOLD_MS,
  GATE_MOOD,
  RING_BOX,
  RING_RADIUS,
  energyAngle,
  finishGateHold,
  knobFrame,
  levelAt,
  moodAngle,
  ringAngleAt,
  ringAt,
  startMoodSweep,
  stepEnergy,
  stepMood,
  sweepMood,
  type MoodGate,
  type RingId,
  type RingLevels,
} from "./thumbRingGeometry";

type ThumbRingsProps = {
  levels: RingLevels;
  /** False leaves the energy ring out. */
  showEnergy?: boolean;
  /** The rings sit in the lower corner on this side. */
  hand: CheckInHand;
  onChange: (levels: RingLevels) => void;
};

const GATE_LABEL = getMoodRatingLabel(GATE_MOOD);
const HINTS = {
  hold: `Hold here for a moment to go past ${GATE_LABEL}.`,
  step: `Pause, then repeat to go past ${GATE_LABEL}.`,
};
type Hint = keyof typeof HINTS;
const HINT_LINGER_MS = 2600;
const MAX_BOX_WIDTH = 420;
const BOX_RATIO = RING_BOX.width / RING_BOX.height;
/** A knob settles on its level this fast after the thumb lifts or a level changes elsewhere. */
const SETTLE = { duration: 120 } as const;
const GATE_FLOOR = moodAngle(GATE_MOOD);

type Timer = ReturnType<typeof setTimeout>;

function useRingSweep(levels: RingLevels, onChange: (levels: RingLevels) => void) {
  const [dragging, setDragging] = useState(false);
  const [holdStartedAt, setHoldStartedAt] = useState<number | null>(null);
  const [hint, setHint] = useState<Hint | null>(null);
  const latest = useRef(levels);
  const emit = useRef(onChange);
  const sweep = useRef<{ ring: RingId; gate: MoodGate } | null>(null);
  const holdTimer = useRef<Timer | null>(null);
  const hintTimer = useRef<Timer | null>(null);
  const lastStepAt = useRef(0);

  useEffect(() => {
    emit.current = onChange;
    // During a sweep the swept ring's props lag behind what this hook has
    // already emitted, so only the other ring takes new values, such as the
    // last entry arriving from history.
    const active = sweep.current;
    latest.current = active ? { ...levels, [active.ring]: latest.current[active.ring] } : levels;
  });
  useEffect(
    () => () => {
      if (holdTimer.current) clearTimeout(holdTimer.current);
      if (hintTimer.current) clearTimeout(hintTimer.current);
    },
    [],
  );

  const actions = useMemo(() => {
    const set = (next: Partial<RingLevels>): boolean => {
      const merged = { ...latest.current, ...next };
      if (merged.mood === latest.current.mood && merged.energy === latest.current.energy) return false;
      latest.current = merged;
      emit.current(merged);
      return true;
    };
    const showHint = (next: Hint | null) => {
      if (hintTimer.current) clearTimeout(hintTimer.current);
      hintTimer.current = null;
      setHint(next);
    };
    const fadeHintLater = () => {
      hintTimer.current = setTimeout(() => setHint(null), HINT_LINGER_MS);
    };
    const stopHold = () => {
      if (holdTimer.current) clearTimeout(holdTimer.current);
      holdTimer.current = null;
      setHoldStartedAt(null);
    };
    const openGate = () => {
      holdTimer.current = null;
      setHoldStartedAt(null);
      const held = sweep.current && finishGateHold(sweep.current.gate);
      if (!sweep.current || !held) return;
      sweep.current.gate = held.gate;
      showHint(null);
      set({ mood: held.mood });
      haptics.tap();
    };
    const move = (level: number) => {
      const active = sweep.current;
      if (!active) return;
      if (active.ring === "energy") {
        if (set({ energy: level })) haptics.tick();
        return;
      }
      const next = sweepMood(active.gate, level);
      active.gate = next.gate;
      const changed = set({ mood: next.mood });
      if (next.gate.waiting === null) {
        stopHold();
        showHint(null);
        if (changed) haptics.tick();
        return;
      }
      if (holdTimer.current) return;
      haptics.tap();
      showHint("hold");
      setHoldStartedAt(Date.now());
      holdTimer.current = setTimeout(openGate, GATE_HOLD_MS);
    };

    return {
      start(ring: RingId, level: number) {
        showHint(null);
        sweep.current = { ring, gate: startMoodSweep(latest.current.mood) };
        setDragging(true);
        move(level);
      },
      move,
      end() {
        if (!sweep.current) return;
        sweep.current = null;
        stopHold();
        setDragging(false);
        fadeHintLater();
      },
      step(ring: RingId, action: string) {
        if (action !== "increment" && action !== "decrement") return;
        const up = action === "increment";
        showHint(null);
        if (ring === "energy") {
          if (set({ energy: stepEnergy(latest.current.energy, up ? "more" : "less") })) haptics.tick();
          return;
        }
        const now = Date.now();
        const next = stepMood(latest.current.mood, up ? "better" : "worse", now - lastStepAt.current);
        lastStepAt.current = now;
        if (next.blocked) {
          haptics.tap();
          showHint("step");
          fadeHintLater();
          AccessibilityInfo.announceForAccessibility(HINTS.step);
          return;
        }
        if (set({ mood: next.mood })) haptics.tick();
      },
    };
  }, []);

  return { ...actions, dragging, holdStartedAt, hint };
}

function accessibilityFrame(ring: RingId, level: number, hand: CheckInHand, scale: number) {
  const { left, top, size } = knobFrame(ring, level, hand);
  return {
    position: "absolute" as const,
    left: left * scale,
    top: top * scale,
    width: size * scale,
    height: size * scale,
  };
}

/**
 * Mood and energy as two quarter rings around the lower corner under the
 * thumb. The outer ring is mood and the inner ring is energy; up a ring is a
 * better mood or more energy. Only touches on a band are taken, so a swipe
 * anywhere else reaches the screen behind.
 */
export function ThumbRings({ levels, showEnergy = true, hand, onChange }: ThumbRingsProps) {
  const { isDark, get, colors } = useThemeColors();
  const reducedMotion = useReducedMotion();
  const [area, setArea] = useState({ width: 0, height: 0 });
  const { start, move, end, step, dragging, holdStartedAt, hint } = useRingSweep(levels, onChange);

  const width = Math.min(area.width, area.height * BOX_RATIO);
  const scale = width / RING_BOX.width;
  const right = hand === "right";
  const { mood, energy } = levels;
  const moodItem = getMoodRatingScaleItem(mood);
  const energyLabel = `${ENERGY_LABELS[energy]} energy`;
  const palette: RingPalette = {
    text: get("text"),
    muted: get("textMuted"),
    surface: get("surface"),
    mood: colors.moodGradient[mood] ?? get("textMuted"),
    energy: colors.energySegmentColors[isDark ? "dark" : "light"][energy] ?? get("textMuted"),
  };

  // The knobs and fills follow the thumb on the UI thread. React only hears
  // about whole level changes, so a sweep never waits for a render.
  const moodAt = useSharedValue(moodAngle(mood));
  const energyAt = useSharedValue(energyAngle(energy));
  const shownMood = useSharedValue(mood);
  const gateOpen = useSharedValue(false);
  const moodFinger = useSharedValue(moodAngle(mood));
  const scaleNow = useSharedValue(scale);
  const activeRing = useSharedValue<RingId | null>(null);
  const touchId = useSharedValue(-1);
  const lastLevel = useSharedValue(-1);

  useEffect(() => {
    scaleNow.value = scale;
  }, [scale, scaleNow]);
  useEffect(() => {
    shownMood.value = mood;
    if (dragging && activeRing.value === "mood") {
      // The hold opened the gate: the knob catches up with the thumb.
      if (mood > GATE_MOOD && !gateOpen.value) {
        gateOpen.value = true;
        moodAt.value = reducedMotion ? moodFinger.value : withTiming(moodFinger.value, SETTLE);
      }
      return;
    }
    moodAt.value = reducedMotion ? moodAngle(mood) : withTiming(moodAngle(mood), SETTLE);
  }, [activeRing, dragging, gateOpen, mood, moodAt, moodFinger, reducedMotion, shownMood]);
  useEffect(() => {
    if (dragging && activeRing.value === "energy") return;
    energyAt.value = reducedMotion ? energyAngle(energy) : withTiming(energyAngle(energy), SETTLE);
  }, [activeRing, dragging, energy, energyAt, reducedMotion]);

  const pan = useMemo(() => {
    const follow = (ring: RingId, x: number, y: number, level: number) => {
      "worklet";
      const angle = ringAngleAt(x, y, hand);
      if (ring === "energy") {
        energyAt.value = angle;
        return;
      }
      moodFinger.value = angle;
      if (level <= GATE_MOOD) gateOpen.value = false;
      // A closed gate holds the knob at the last safe mood.
      moodAt.value = gateOpen.value ? angle : Math.max(angle, GATE_FLOOR);
    };
    return Gesture.Pan()
      .manualActivation(true)
      .onTouchesDown((event, manager) => {
        "worklet";
        // A second finger ends the sweep, so it cannot keep the gesture
        // alive after the first finger lifts and let the hold finish.
        if (activeRing.value !== null) {
          activeRing.value = null;
          runOnJS(end)();
          manager.end();
          return;
        }
        const touch = event.changedTouches[0];
        const scaleValue = scaleNow.value;
        const x = touch ? touch.x / scaleValue : 0;
        const y = touch ? touch.y / scaleValue : 0;
        const ring = touch && scaleValue > 0 ? ringAt(x, y, hand) : null;
        if (!touch || ring === null || (ring === "energy" && !showEnergy)) {
          manager.fail();
          return;
        }
        const level = levelAt(ring, x, y, hand);
        activeRing.value = ring;
        touchId.value = touch.id;
        lastLevel.value = level;
        gateOpen.value = shownMood.value > GATE_MOOD;
        follow(ring, x, y, level);
        manager.activate();
        runOnJS(start)(ring, level);
      })
      .onTouchesMove((event) => {
        "worklet";
        const ring = activeRing.value;
        if (ring === null) return;
        for (const touch of event.allTouches) {
          if (touch.id !== touchId.value) continue;
          const x = touch.x / scaleNow.value;
          const y = touch.y / scaleNow.value;
          const level = levelAt(ring, x, y, hand);
          follow(ring, x, y, level);
          if (level === lastLevel.value) return;
          lastLevel.value = level;
          runOnJS(move)(level);
        }
      })
      .onTouchesUp((event, manager) => {
        "worklet";
        const ring = activeRing.value;
        if (ring === null) return;
        const touch = event.changedTouches.find((changed) => changed.id === touchId.value);
        if (!touch) return;
        // The finger can lift a little past the last move that was reported.
        // Without a usable position the last level stays.
        const x = touch.x / scaleNow.value;
        const y = touch.y / scaleNow.value;
        const usable = scaleNow.value > 0 && Number.isFinite(x) && Number.isFinite(y);
        const level = usable ? levelAt(ring, x, y, hand) : lastLevel.value;
        if (level !== lastLevel.value) {
          follow(ring, x, y, level);
          lastLevel.value = level;
          runOnJS(move)(level);
        }
        activeRing.value = null;
        runOnJS(end)();
        manager.end();
      })
      .onFinalize(() => {
        "worklet";
        if (activeRing.value === null) return;
        activeRing.value = null;
        runOnJS(end)();
      });
  }, [
    activeRing,
    end,
    energyAt,
    gateOpen,
    hand,
    lastLevel,
    move,
    moodAt,
    moodFinger,
    scaleNow,
    showEnergy,
    shownMood,
    start,
    touchId,
  ]);

  return (
    <View
      onLayout={(event) => {
        const { width: nextWidth, height: nextHeight } = event.nativeEvent.layout;
        setArea((previous) =>
          previous.width === nextWidth && previous.height === nextHeight
            ? previous
            : { width: nextWidth, height: nextHeight },
        );
      }}
      style={{
        width: "100%",
        maxWidth: MAX_BOX_WIDTH,
        aspectRatio: BOX_RATIO,
        flexShrink: 1,
        alignSelf: right ? "flex-end" : "flex-start",
      }}
    >
      {width > 0 && (
        <View
          style={{
            position: "absolute",
            bottom: 0,
            [right ? "right" : "left"]: 0,
            width,
            height: width / BOX_RATIO,
          }}
        >
          <GestureDetector gesture={pan}>
            <View collapsable={false} style={{ flex: 1 }}>
              <RingArt
                showEnergy={showEnergy}
                hand={hand}
                palette={palette}
                moodAt={moodAt}
                energyAt={energyAt}
              />
              {showEnergy && (
                <RingKnob
                  radius={RING_RADIUS.energy}
                  angle={energyAt}
                  hand={hand}
                  scale={scale}
                  color={palette.energy}
                  palette={palette}
                  reducedMotion={reducedMotion}
                />
              )}
              <RingKnob
                radius={RING_RADIUS.mood}
                angle={moodAt}
                hand={hand}
                scale={scale}
                color={palette.mood}
                palette={palette}
                reducedMotion={reducedMotion}
                holdStartedAt={holdStartedAt}
              />
              <View
                testID="check-in-mood-ring"
                accessible
                accessibilityRole="adjustable"
                accessibilityLabel="Mood"
                accessibilityHint="Increase for a better mood, decrease for a worse one."
                accessibilityValue={{ text: moodItem.label }}
                accessibilityActions={[{ name: "increment" }, { name: "decrement" }]}
                onAccessibilityAction={(event) => step("mood", event.nativeEvent.actionName)}
                style={accessibilityFrame("mood", mood, hand, scale)}
              />
              {showEnergy && (
                <View
                  testID="check-in-energy-ring"
                  accessible
                  accessibilityRole="adjustable"
                  accessibilityLabel="Energy"
                  accessibilityHint="Increase for more energy, decrease for less."
                  accessibilityValue={{ text: energyLabel }}
                  accessibilityActions={[{ name: "increment" }, { name: "decrement" }]}
                  onAccessibilityAction={(event) => step("energy", event.nativeEvent.actionName)}
                  style={accessibilityFrame("energy", energy, hand, scale)}
                />
              )}
            </View>
          </GestureDetector>
          <View
            pointerEvents="none"
            style={{
              position: "absolute",
              top: 0,
              [right ? "left" : "right"]: 2,
              maxWidth: 178 * scale,
              alignItems: right ? "flex-start" : "flex-end",
            }}
          >
            <View style={{ borderBottomWidth: 4, borderBottomColor: palette.mood, paddingBottom: 2 }}>
              <Text
                testID="check-in-mood-level"
                numberOfLines={1}
                adjustsFontSizeToFit
                maxFontSizeMultiplier={1.3}
                style={[typography.titleMd, { color: palette.text }]}
              >
                {moodItem.label}
              </Text>
            </View>
            {showEnergy && (
              <Text
                testID="check-in-energy-level"
                numberOfLines={1}
                adjustsFontSizeToFit
                maxFontSizeMultiplier={1.3}
                style={[typography.bodyMd, { color: palette.muted, marginTop: 2 }]}
              >
                {energyLabel}
              </Text>
            )}
            <Text
              testID="check-in-level-note"
              maxFontSizeMultiplier={1.3}
              style={[
                typography.bodySm,
                {
                  minHeight: 36,
                  textAlign: right ? "left" : "right",
                  color: hint ? palette.text : palette.muted,
                  fontWeight: hint ? "600" : "400",
                },
              ]}
            >
              {hint ? HINTS[hint] : dragging ? "" : moodItem.description}
            </Text>
          </View>
        </View>
      )}
    </View>
  );
}
