import React, { memo, useEffect, useMemo, useRef } from "react";
import { Pressable, StyleSheet, View } from "react-native";
import Ionicons from "@expo/vector-icons/Ionicons";
import Animated, {
  Easing,
  interpolateColor,
  useAnimatedProps,
  useAnimatedStyle,
  useSharedValue,
  withDelay,
  withSequence,
  withSpring,
  withTiming,
  type SharedValue,
} from "react-native-reanimated";
import Svg, { Path } from "react-native-svg";

import { useThemeColors } from "@/constants/colors";
import { motion, springs, staggerDelay } from "@/constants/motion";
import { getMoodWeatherColor, getMoodWeatherIcon } from "@/constants/moodWeather";
import { typography } from "@/constants/typography";
import { forecastDayLabel, type ForecastDay } from "@/features/history/forecast";
import { bankPaths, DRAFT_LIFT, LANDSCAPE, RIDGE_BELOW_SIGN, ridgePath, signY } from "./landscapeGeometry";

const AnimatedPath = Animated.createAnimatedComponent(Path);
const SIGN = LANDSCAPE.signSize;
/** Signs overshoot a little when they land: they are the playful part of the scene. */
const POP = { damping: 11, stiffness: 260 } as const;
const settle = { duration: motion.duration.reveal, easing: Easing.inOut(Easing.cubic) };

/** The hill that follows the mood. It rises from level ground, and glides when an entry changes the week. */
function MoodRidge({ heights, width, moving }: { heights: number[]; width: number; moving: boolean }) {
  const { get, isDark } = useThemeColors();
  const level = () => heights.map(() => signY(5) + RIDGE_BELOW_SIGN);
  const from = useSharedValue(moving ? level() : heights);
  const to = useSharedValue(moving ? level() : heights);
  const progress = useSharedValue(1);
  const shape = heights.join();
  const drawn = useRef(moving ? "" : shape);

  useEffect(() => {
    if (drawn.current === shape) return;
    drawn.current = shape;
    const next = shape.split(",").map(Number);
    if (!moving) {
      from.value = next;
      to.value = next;
      return;
    }
    const t = progress.value;
    const start = from.value;
    from.value = to.value.map((y, i) => start[i]! + (y - start[i]!) * t);
    to.value = next;
    progress.value = 0;
    progress.value = withTiming(1, settle);
  }, [from, moving, progress, shape, to]);

  const animatedProps = useAnimatedProps(() => ({
    d: ridgePath(
      to.value.map((y, i) => from.value[i]! + (y - from.value[i]!) * progress.value),
      width,
      LANDSCAPE.height + DRAFT_LIFT.bank,
    ),
  }), [width]);
  return <AnimatedPath animatedProps={animatedProps} fill={get("primary")} opacity={isDark ? 0.34 : 0.46} />;
}

function DaySign({ day, y, column, width, selected, isToday, moving, onSelect }: {
  day: ForecastDay;
  y: number;
  column: number;
  width: number;
  selected: boolean;
  isToday: boolean;
  moving: boolean;
  onSelect: (day: ForecastDay) => void;
}) {
  const { get, isDark } = useThemeColors();
  const level = day.average === null ? null : Math.round(day.average);
  const top = useSharedValue(y);
  const landed = useSharedValue(moving ? 0 : 1);
  const chosen = useSharedValue(selected ? 1 : 0);
  const pop = useSharedValue(1);
  const count = useRef(day.entries.length);

  useEffect(() => {
    landed.value = moving ? withDelay(staggerDelay(column), withSpring(1, POP)) : 1;
  }, [column, landed, moving]);
  useEffect(() => {
    chosen.value = moving ? withTiming(selected ? 1 : 0, { duration: motion.duration.normal }) : selected ? 1 : 0;
  }, [chosen, moving, selected]);
  useEffect(() => {
    top.value = moving ? withTiming(y, settle) : y;
  }, [moving, top, y]);
  useEffect(() => {
    const added = day.entries.length > count.current;
    count.current = day.entries.length;
    if (added && moving) {
      pop.value = withSequence(withTiming(1.28, { duration: motion.duration.normal }), withSpring(1, POP));
    }
  }, [day.entries.length, moving, pop]);

  const sign = useAnimatedStyle(() => ({
    opacity: Math.min(1, landed.value),
    transform: [
      { translateY: top.value - SIGN / 2 + (1 - landed.value) * 14 },
      { scale: (0.6 + landed.value * 0.4) * pop.value * (1 + chosen.value * 0.04) },
    ],
  }));
  const ring = useAnimatedStyle(() => ({
    opacity: chosen.value,
    transform: [{ scale: 0.8 + chosen.value * 0.2 }],
  }));
  const [text, muted, onPrimary] = [get("text"), get("textMuted"), get("onPrimary")];
  const name = useAnimatedStyle(() => ({ color: interpolateColor(chosen.value, [0, 1], [text, onPrimary]) }));
  const date = useAnimatedStyle(() => ({ color: interpolateColor(chosen.value, [0, 1], [muted, onPrimary]) }));

  return (
    <Pressable
      testID={`week-day-${day.dayKey}`}
      accessibilityRole="button"
      accessibilityState={{ selected }}
      accessibilityLabel={isToday ? `Today, ${forecastDayLabel(day)}` : forecastDayLabel(day)}
      accessibilityHint="Shows the check-ins of this day"
      onPress={() => onSelect(day)}
      style={{ position: "absolute", top: 0, bottom: 0, left: column * width, width, alignItems: "center" }}
    >
      <Animated.View style={[styles.sign, sign]}>
        <Animated.View style={[styles.ring, { borderColor: get("primary") }, ring]} />
        {level === null ? (
          <View style={[styles.empty, { backgroundColor: get("surface"), borderColor: get("textSubtle") }]} />
        ) : (
          <View style={[styles.face, { backgroundColor: get("surface") }]}>
            <Ionicons name={getMoodWeatherIcon(level)} size={23} color={getMoodWeatherColor(level, isDark)} />
          </View>
        )}
      </Animated.View>
      <View style={styles.label}>
        {/* The full date is repeated at full text size below the hills. */}
        <Animated.Text numberOfLines={1} maxFontSizeMultiplier={1.2} style={[typography.bodySm, styles.name, name]}>
          {isToday ? "Today" : day.date.toLocaleDateString([], { weekday: "short" })}
        </Animated.Text>
        <Animated.Text numberOfLines={1} maxFontSizeMultiplier={1.2} style={[typography.bodySm, styles.date, date]}>
          {day.date.getDate()}
        </Animated.Text>
      </View>
    </Pressable>
  );
}

/** Marks the chosen weekday and slides between days. */
function DayPill({ column, width, moving }: { column: number; width: number; moving: boolean }) {
  const { get } = useThemeColors();
  const x = useSharedValue(column * width);
  useEffect(() => {
    x.value = moving ? withSpring(column * width, springs.gentle) : column * width;
  }, [column, moving, width, x]);
  const style = useAnimatedStyle(() => ({ transform: [{ translateX: x.value }] }));
  return (
    <Animated.View pointerEvents="none"
      style={[styles.pill, { width: width - 4, backgroundColor: get("primary") }, style]} />
  );
}

type WeekPageProps = {
  /** Seven days, oldest first. */
  days: ForecastDay[];
  /** Ridge heights of these days with one neighbour on each side. */
  heights: number[];
  width: number;
  selectedKey: string | null;
  todayKey: string;
  /** 0 shows the week, 1 shows only the hills behind a check-in. */
  draft: SharedValue<number>;
  moving: boolean;
  onSelect: (day: ForecastDay) => void;
};

/** One week of the landscape: the mood ridge, the front bank and a sign for each day. */
export const WeekPage = memo(function WeekPage({
  days, heights, width, selectedKey, todayKey, draft, moving, onSelect,
}: WeekPageProps) {
  const { get, isDark } = useThemeColors();
  const layerHeight = LANDSCAPE.height + DRAFT_LIFT.bank;
  const front = useMemo(() => bankPaths(width, layerHeight), [layerHeight, width]);
  const dayWidth = width / 7;
  const selectedColumn = days.findIndex((day) => day.dayKey === selectedKey);

  const ridge = useAnimatedStyle(() => ({ transform: [{ translateY: -DRAFT_LIFT.ridge * draft.value }] }));
  const bank = useAnimatedStyle(() => ({ transform: [{ translateY: -DRAFT_LIFT.bank * draft.value }] }));
  const week = useAnimatedStyle(() => ({
    opacity: Math.max(0, 1 - draft.value * 2),
    transform: [{ translateY: -DRAFT_LIFT.ridge * draft.value }],
  }));

  return (
    <>
      <Animated.View pointerEvents="none" style={[styles.layer, ridge]}>
        <Svg width={width} height={layerHeight}><MoodRidge heights={heights} width={width} moving={moving} /></Svg>
      </Animated.View>
      <Animated.View pointerEvents="none" style={[styles.layer, bank]}>
        <Svg width={width} height={layerHeight}>
          <Path d={front.bank} fill={get("primary")} opacity={isDark ? 0.5 : 0.8} />
          <Path d={front.surface} fill={get("surface")} />
        </Svg>
      </Animated.View>
      <Animated.View style={[StyleSheet.absoluteFill, { height: LANDSCAPE.height }, week]}>
        {selectedColumn >= 0 && <DayPill column={selectedColumn} width={dayWidth} moving={moving} />}
        {days.map((day, column) => (
          <DaySign key={day.dayKey} day={day} y={heights[column + 1]! - RIDGE_BELOW_SIGN} column={column} width={dayWidth}
            selected={day.dayKey === selectedKey} isToday={day.dayKey === todayKey} moving={moving} onSelect={onSelect} />
        ))}
      </Animated.View>
    </>
  );
});

const styles = StyleSheet.create({
  layer: { position: "absolute", top: 0, left: 0 },
  sign: { position: "absolute", top: 0, width: SIGN, height: SIGN, alignItems: "center", justifyContent: "center" },
  face: { width: SIGN, height: SIGN, borderRadius: SIGN / 2, alignItems: "center", justifyContent: "center" },
  empty: { width: 14, height: 14, borderRadius: 7, borderWidth: 1.5, borderStyle: "dashed" },
  ring: { position: "absolute", width: SIGN + 6, height: SIGN + 6, borderRadius: SIGN / 2 + 3, borderWidth: 2.5 },
  label: { position: "absolute", bottom: 3, height: 36, justifyContent: "center", alignItems: "center" },
  name: { fontSize: 12, lineHeight: 15, fontWeight: "600" },
  date: { fontSize: 12, lineHeight: 15 },
  pill: { position: "absolute", bottom: 3, left: 2, height: 36, borderRadius: 12 },
});
