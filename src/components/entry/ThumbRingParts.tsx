import React, { memo, useEffect } from "react";
import { View } from "react-native";
import Animated, {
  Easing,
  useAnimatedProps,
  useAnimatedStyle,
  useSharedValue,
  withTiming,
} from "react-native-reanimated";
import Svg, { Circle, Defs, G, Line, Path, Text as SvgText, TextPath } from "react-native-svg";

import { effectColors } from "@/constants/colors";
import type { CheckInHand } from "@/lib/entrySettings";
import {
  GATE_ANGLE,
  GATE_HOLD_MS,
  RING_BOX,
  RING_END_ANGLE,
  RING_RADIUS,
  RING_START_ANGLE,
  RING_WIDTH,
  arcPath,
  energyAngle,
  moodAngle,
  ringPoint,
  type RingId,
} from "./thumbRings";

const LEVELS = Array.from({ length: 11 }, (_, level) => level);
const HALF_WIDTH = RING_WIDTH / 2;
const RINGS: readonly {
  id: RingId;
  name: string;
  topWord: string;
  bottomWord: string;
  angle: (level: number) => number;
}[] = [
  { id: "mood", name: "Mood", topWord: "Elated", bottomWord: "Emergency", angle: moodAngle },
  { id: "energy", name: "Energy", topWord: "Wired", bottomWord: "Drained", angle: energyAngle },
];

export type RingPalette = {
  text: string;
  muted: string;
  surface: string;
  mood: string;
  energy: string;
};

type RingArtProps = {
  mood: number;
  /** Null leaves the energy ring out. */
  energy: number | null;
  hand: CheckInHand;
  palette: RingPalette;
};

/** The bands, their ticks and their labels. The knobs are drawn above this. */
export const RingArt = memo(function RingArt({ mood, energy, hand, palette }: RingArtProps) {
  const right = hand === "right";
  const radial = (radius: number, angle: number, inner: number, outer: number) => {
    const from = ringPoint(radius + inner, angle, hand);
    const to = ringPoint(radius + outer, angle, hand);
    return { x1: from.x, y1: from.y, x2: to.x, y2: to.y };
  };

  return (
    <Svg
      width="100%"
      height="100%"
      viewBox={`0 0 ${RING_BOX.width} ${RING_BOX.height}`}
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
    >
      {RINGS.map((ring) => {
        const level = ring.id === "mood" ? mood : energy;
        if (level === null) return null;
        const radius = RING_RADIUS[ring.id];
        const angle = ring.angle(level);
        const top = ringPoint(radius, RING_END_ANGLE, hand);
        const bottom = ringPoint(radius, RING_START_ANGLE, hand);
        const namePath = `${ring.id}-name`;
        const nameRadius = radius + HALF_WIDTH + 8;
        return (
          <G key={ring.id}>
            <Path
              d={arcPath(radius, RING_START_ANGLE, RING_END_ANGLE, hand)}
              stroke={palette.text}
              strokeOpacity={0.09}
              strokeWidth={RING_WIDTH}
              strokeLinecap="round"
              fill="none"
            />
            {angle > RING_START_ANGLE && (
              <Path
                d={arcPath(radius, RING_START_ANGLE, angle, hand)}
                stroke={ring.id === "mood" ? palette.mood : palette.energy}
                strokeWidth={RING_WIDTH}
                strokeLinecap="round"
                fill="none"
              />
            )}
            {LEVELS.map((stop) => (
              <Line
                key={stop}
                {...radial(radius, ring.angle(stop), -6, 6)}
                stroke={palette.text}
                strokeOpacity={0.34}
                strokeWidth={2}
                strokeLinecap="round"
              />
            ))}
            {ring.id === "mood" && (
              <Line
                {...radial(radius, GATE_ANGLE, -HALF_WIDTH - 1, HALF_WIDTH + 1)}
                stroke={palette.surface}
                strokeWidth={5}
              />
            )}
            <SvgText
              x={right ? RING_BOX.width - 2 : 2}
              y={top.y - HALF_WIDTH - 9}
              textAnchor={right ? "end" : "start"}
              fontSize={11}
              letterSpacing={0.7}
              fill={palette.muted}
            >
              {ring.topWord.toUpperCase()}
            </SvgText>
            <SvgText
              x={bottom.x}
              y={bottom.y + HALF_WIDTH + 15}
              textAnchor="middle"
              fontSize={11}
              letterSpacing={0.7}
              fill={palette.muted}
            >
              {ring.bottomWord.toUpperCase()}
            </SvgText>
            <Defs>
              {/* Text runs left to right, so the left-hand path starts at the top. */}
              <Path
                id={namePath}
                d={right ? arcPath(nameRadius, 13, 70, hand) : arcPath(nameRadius, 70, 13, hand)}
              />
            </Defs>
            <SvgText
              fontSize={11}
              fontWeight="700"
              letterSpacing={1.5}
              fill={palette.text}
              textAnchor={right ? "start" : "end"}
            >
              <TextPath href={`#${namePath}`} startOffset={right ? "0%" : "100%"}>
                {ring.name.toUpperCase()}
              </TextPath>
            </SvgText>
          </G>
        );
      })}
    </Svg>
  );
});

const AnimatedCircle = Animated.createAnimatedComponent(Circle);
const KNOB_BOX = 72;
const KNOB_RADIUS = 24;
const HOLD_RADIUS = 32;
const HOLD_LENGTH = 2 * Math.PI * HOLD_RADIUS;

type RingKnobProps = {
  /** Centre of the knob, in points. */
  x: number;
  y: number;
  scale: number;
  color: string;
  palette: RingPalette;
  reducedMotion: boolean;
  /** When the thumb began to wait at the gate, as `Date.now()`. Null when it does not wait. */
  holdStartedAt?: number | null;
};

export function RingKnob({ x, y, scale, color, palette, reducedMotion, holdStartedAt = null }: RingKnobProps) {
  const left = useSharedValue(x);
  const top = useSharedValue(y);
  const hold = useSharedValue(0);

  useEffect(() => {
    left.value = reducedMotion ? x : withTiming(x, { duration: 100 });
    top.value = reducedMotion ? y : withTiming(y, { duration: 100 });
  }, [left, reducedMotion, top, x, y]);
  useEffect(() => {
    if (holdStartedAt === null || reducedMotion) return;
    const waited = Math.min(GATE_HOLD_MS, Date.now() - holdStartedAt);
    hold.value = waited / GATE_HOLD_MS;
    hold.value = withTiming(1, { duration: GATE_HOLD_MS - waited, easing: Easing.linear });
  }, [hold, holdStartedAt, reducedMotion]);

  const position = useAnimatedStyle(() => ({
    transform: [{ translateX: left.value }, { translateY: top.value }],
  }));
  const holdProgress = useAnimatedProps(() => ({
    strokeDashoffset: HOLD_LENGTH * (1 - hold.value),
  }));
  const box = KNOB_BOX * scale;

  return (
    <Animated.View
      pointerEvents="none"
      style={[
        {
          position: "absolute",
          left: -box / 2,
          top: -box / 2,
          width: box,
          height: box,
          alignItems: "center",
          justifyContent: "center",
        },
        position,
      ]}
    >
      {holdStartedAt !== null && (
        <Svg
          width={box}
          height={box}
          viewBox={`${-KNOB_BOX / 2} ${-KNOB_BOX / 2} ${KNOB_BOX} ${KNOB_BOX}`}
          style={{ position: "absolute" }}
        >
          {reducedMotion ? (
            <Circle
              r={HOLD_RADIUS}
              stroke={palette.text}
              strokeWidth={4}
              strokeLinecap="round"
              strokeDasharray={[5, 7]}
              fill="none"
            />
          ) : (
            <AnimatedCircle
              r={HOLD_RADIUS}
              stroke={palette.text}
              strokeWidth={4}
              strokeLinecap="round"
              strokeDasharray={[HOLD_LENGTH, HOLD_LENGTH]}
              animatedProps={holdProgress}
              fill="none"
              transform="rotate(-90)"
            />
          )}
        </Svg>
      )}
      <View
        style={{
          width: KNOB_RADIUS * 2 * scale,
          height: KNOB_RADIUS * 2 * scale,
          borderRadius: KNOB_RADIUS * scale,
          borderWidth: 2.5 * scale,
          borderColor: palette.text,
          backgroundColor: palette.surface,
          alignItems: "center",
          justifyContent: "center",
          shadowColor: effectColors.shadow.black,
          shadowOffset: { width: 0, height: 2 },
          shadowOpacity: 0.28,
          shadowRadius: 3,
          elevation: 3,
        }}
      >
        <View
          style={{
            width: 14 * scale,
            height: 14 * scale,
            borderRadius: 7 * scale,
            backgroundColor: color,
          }}
        />
      </View>
    </Animated.View>
  );
}
