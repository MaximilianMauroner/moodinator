import React, { useEffect, useMemo, useRef, useState } from "react";
import { AccessibilityInfo, Text, View } from "react-native";
import { Gesture, GestureDetector } from "react-native-gesture-handler";
import { runOnJS, useSharedValue } from "react-native-reanimated";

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
  RING_END_ANGLE,
  RING_RADIUS,
  RING_START_ANGLE,
  RING_WIDTH,
  energyAngle,
  finishGateHold,
  levelAt,
  moodAngle,
  ringAt,
  ringPoint,
  startMoodSweep,
  stepEnergy,
  stepMood,
  sweepMood,
  type MoodGate,
  type RingId,
  type RingLevels,
} from "./thumbRings";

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

/**
 * Screen-reader frames must not overlap, or exploring by touch can focus the
 * wrong ring. The energy frame bounds the inner ring; with energy shown, the
 * mood frame is the strip of the outer ring above it.
 */
function accessibilityFrame(ring: RingId, hand: CheckInHand, scale: number, showEnergy: boolean) {
  const half = RING_WIDTH / 2;
  const bounds = (id: RingId) => {
    const top = ringPoint(RING_RADIUS[id], RING_END_ANGLE, hand);
    const bottom = ringPoint(RING_RADIUS[id], RING_START_ANGLE, hand);
    return {
      left: Math.min(top.x, bottom.x) - half,
      top: top.y - half,
      width: Math.abs(top.x - bottom.x) + RING_WIDTH,
      height: bottom.y - top.y + RING_WIDTH,
    };
  };
  const frame = bounds(ring);
  if (ring === "mood" && showEnergy) frame.height = bounds("energy").top - frame.top;
  return {
    position: "absolute" as const,
    left: frame.left * scale,
    top: frame.top * scale,
    width: frame.width * scale,
    height: frame.height * scale,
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

  const activeRing = useSharedValue<RingId | null>(null);
  const touchId = useSharedValue(-1);
  const lastLevel = useSharedValue(-1);
  const pan = useMemo(
    () =>
      Gesture.Pan()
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
          const ring = touch && scale > 0 ? ringAt(touch.x / scale, touch.y / scale, hand) : null;
          if (!touch || ring === null || (ring === "energy" && !showEnergy)) {
            manager.fail();
            return;
          }
          const level = levelAt(ring, touch.x / scale, touch.y / scale, hand);
          activeRing.value = ring;
          touchId.value = touch.id;
          lastLevel.value = level;
          manager.activate();
          runOnJS(start)(ring, level);
        })
        .onTouchesMove((event) => {
          "worklet";
          const ring = activeRing.value;
          if (ring === null) return;
          for (const touch of event.allTouches) {
            if (touch.id !== touchId.value) continue;
            const level = levelAt(ring, touch.x / scale, touch.y / scale, hand);
            if (level === lastLevel.value) return;
            lastLevel.value = level;
            runOnJS(move)(level);
          }
        })
        .onTouchesUp((event, manager) => {
          "worklet";
          if (activeRing.value === null) return;
          if (!event.changedTouches.some((touch) => touch.id === touchId.value)) return;
          activeRing.value = null;
          runOnJS(end)();
          manager.end();
        })
        .onFinalize(() => {
          "worklet";
          if (activeRing.value === null) return;
          activeRing.value = null;
          runOnJS(end)();
        }),
    [activeRing, end, hand, lastLevel, move, scale, showEnergy, start, touchId],
  );

  const moodKnob = ringPoint(RING_RADIUS.mood, moodAngle(mood), hand);
  const energyKnob = ringPoint(RING_RADIUS.energy, energyAngle(energy), hand);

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
              <RingArt mood={mood} energy={showEnergy ? energy : null} hand={hand} palette={palette} />
              {showEnergy && (
                <RingKnob
                  key={`energy-${hand}-${width}`}
                  x={energyKnob.x * scale}
                  y={energyKnob.y * scale}
                  scale={scale}
                  color={palette.energy}
                  palette={palette}
                  reducedMotion={reducedMotion}
                />
              )}
              <RingKnob
                key={`mood-${hand}-${width}`}
                x={moodKnob.x * scale}
                y={moodKnob.y * scale}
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
                style={accessibilityFrame("mood", hand, scale, showEnergy)}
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
                  style={accessibilityFrame("energy", hand, scale, true)}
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
