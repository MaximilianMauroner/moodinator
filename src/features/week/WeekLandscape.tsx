import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Pressable, StyleSheet, Text, View, type NativeScrollEvent, type NativeSyntheticEvent } from "react-native";
import { Ionicons } from "@expo/vector-icons";
import { useFocusEffect } from "expo-router";
import Animated, {
  Easing,
  FadeIn,
  FadeOut,
  useAnimatedScrollHandler,
  useAnimatedStyle,
  useSharedValue,
  withTiming,
} from "react-native-reanimated";
import Svg, { Path } from "react-native-svg";

import { Reveal } from "@/components/ui/Reveal";
import { useThemeColors } from "@/constants/colors";
import { motion } from "@/constants/motion";
import { typography } from "@/constants/typography";
import type { ForecastDay } from "@/features/history/forecast";
import { useReducedMotion } from "@/hooks/useReducedMotion";
import { haptics } from "@/lib/haptics";
import { DRAFT_LIFT, farHillPaths, LANDSCAPE, ridgeHeights } from "./landscapeGeometry";
import { LandscapeSky } from "./LandscapeSky";
import { SKY_HEADINGS, skyForMood, type Sky } from "./sky";
import type { WeekLandscapeState } from "./useWeekLandscape";
import { WeekPage } from "./WeekPage";
import { daysOfWeek, weekName, weekRange } from "./weeks";

/** The far hills cover this share of a swipe, which gives the scene its depth. */
const FAR_SPEED = 0.45;
const NO_DAYS: ForecastDay[] = [];
const LEVEL = ridgeHeights(Array.from({ length: 9 }, () => null));

function skyOf(day: ForecastDay, isToday: boolean, mood: number | null): Sky {
  if (mood !== null) return skyForMood(mood);
  if (day.average !== null) return skyForMood(Math.round(day.average));
  return isToday ? "question" : "none";
}

function WeekArrow({ icon, label, disabled, onPress }: {
  icon: "chevron-back" | "chevron-forward"; label: string; disabled: boolean; onPress: () => void;
}) {
  const { get } = useThemeColors();
  return (
    <Pressable accessibilityRole="button" accessibilityLabel={label} accessibilityState={{ disabled }}
      disabled={disabled} onPress={onPress} className="items-center justify-center active:opacity-60"
      style={{ width: 48, minHeight: 48, opacity: disabled ? 0.3 : 1 }}>
      <Ionicons name={icon} size={18} color={get("primary")} />
    </Pressable>
  );
}

type Props = {
  state: WeekLandscapeState;
  /** The mood being filled in. The week folds away and the sky shows this mood. */
  draftMood: number | null;
  /** The mood the sky shows. It runs ahead of the draft while a finger slides over the levels. */
  shownMood?: number | null;
};

/**
 * The past weeks as a landscape. Lighter days are peaks and heavier days are
 * valleys, under the weather of the chosen day. Swipe sideways for older weeks.
 */
export function WeekLandscape({ state, draftMood, shownMood = draftMood }: Props) {
  const { days, today, week, weekCount, selected, ready, showWeek, selectDay } = state;
  const { get, isDark } = useThemeColors();
  const reducedMotion = useReducedMotion();
  const moving = !reducedMotion;
  const drafting = draftMood !== null;
  const [width, setWidth] = useState(0);
  const [focused, setFocused] = useState(false);
  const scrollRef = useRef<Animated.ScrollView>(null);
  /** The week the scroll view rests on or is travelling to. */
  const scrolledWeek = useRef(week);
  /** How far the view has moved back from this week, in dp. */
  const travelled = useSharedValue(0);
  const draft = useSharedValue(drafting ? 1 : 0);

  useFocusEffect(useCallback(() => {
    setFocused(true);
    return () => setFocused(false);
  }, []));

  useEffect(() => {
    const target = drafting ? 1 : 0;
    draft.value = moving
      ? withTiming(target, { duration: motion.duration.slow, easing: Easing.inOut(Easing.cubic) })
      : target;
  }, [draft, drafting, moving]);

  const offsetOf = useCallback((target: number) => (weekCount - 1 - target) * width, [weekCount, width]);
  useEffect(() => {
    const distance = Math.abs(scrolledWeek.current - week);
    if (distance === 0) return;
    scrolledWeek.current = week;
    // Only nearby weeks are drawn, so a longer trip jumps.
    scrollRef.current?.scrollTo({ x: offsetOf(week), animated: moving && distance === 1 });
  }, [moving, offsetOf, week]);

  const thisWeekX = offsetOf(0);
  const onScroll = useAnimatedScrollHandler((event) => {
    travelled.value = thisWeekX - event.contentOffset.x;
  }, [thisWeekX]);
  const settle = ({ nativeEvent }: NativeSyntheticEvent<NativeScrollEvent>) => {
    if (!width) return;
    const page = nativeEvent.contentOffset.x / width;
    // A drag that ends between pages still has momentum; that end reports the page.
    if (Math.abs(page - Math.round(page)) > 0.02) return;
    const target = weekCount - 1 - Math.round(page);
    if (target === scrolledWeek.current || target < 0 || target >= weekCount) return;
    scrolledWeek.current = target;
    haptics.tick();
    showWeek(target);
  };
  const step = (target: number) => {
    haptics.tick();
    showWeek(target);
  };
  const select = useCallback((day: ForecastDay) => {
    haptics.tick();
    selectDay(day);
  }, [selectDay]);

  const sky = skyOf(selected, selected.dayKey === today.dayKey, shownMood);
  const layerHeight = LANDSCAPE.height + DRAFT_LIFT.far;
  const [farthest, far] = useMemo(() => farHillPaths(width, layerHeight), [layerHeight, width]);
  const farStyle = useAnimatedStyle(() => {
    // The hills repeat every page, so wrapping by one page is invisible.
    const shift = width ? (((travelled.value * FAR_SPEED) % width) + width) % width : 0;
    return { transform: [{ translateX: shift - width }, { translateY: -DRAFT_LIFT.far * draft.value }] };
  }, [width]);
  const initialOffset = useMemo(() => ({ x: thisWeekX, y: 0 }), [thisWeekX]);
  const frame = useAnimatedStyle(() => ({
    height: LANDSCAPE.height + (LANDSCAPE.draftHeight - LANDSCAPE.height) * draft.value,
  }));

  // Oldest first, so the ridge can look one day past each edge of a page.
  const ridge = useMemo(() => ridgeHeights([...days].reverse().map((day) => day.average)), [days]);
  // Two weeks each way, so a quick second swipe or tap never flies past an empty page.
  const pages = [week + 2, week + 1, week, week - 1, week - 2].filter((page) => page >= 0 && page < weekCount);
  const shownDays = daysOfWeek(days, week);

  return (
    <View>
      <Animated.View
        testID={ready && width > 0 ? "week-landscape-ready" : undefined}
        onLayout={(event) => setWidth(event.nativeEvent.layout.width)}
        style={[{ overflow: "hidden", backgroundColor: get("primaryBg") }, frame]}
      >
        {/* Own layers, so a sky or heading that fades out stays behind the hills. */}
        <View pointerEvents="none" style={StyleSheet.absoluteFill}>
          <LandscapeSky sky={sky} active={focused && moving} moving={moving} />
        </View>
        {width > 0 && (
          <Animated.View pointerEvents="none" style={[styles.layer, farStyle]}>
            <Svg width={width * 2} height={layerHeight}>
              <Path d={farthest} fill={get("primary")} opacity={0.19} />
              <Path d={far} fill={get("primary")} opacity={0.24} />
            </Svg>
          </Animated.View>
        )}
        <View pointerEvents="none" style={StyleSheet.absoluteFill}>
          <Animated.View key={sky} style={styles.heading}
            // The old heading leaves first, so the two never overlap.
            entering={moving ? FadeIn.duration(motion.duration.normal).delay(motion.duration.fast) : undefined}
            exiting={moving ? FadeOut.duration(motion.duration.fast) : undefined}>
            <Text accessibilityRole="header" maxFontSizeMultiplier={1.3} style={[typography.titleMd, { color: get("text") }]}>
              {SKY_HEADINGS[sky]}
            </Text>
          </Animated.View>
        </View>
        {!ready && width > 0 && (
          // The same ground without signs, so nothing jumps when the entries arrive.
          <WeekPage days={NO_DAYS} heights={LEVEL} width={width} selectedKey={null} todayKey="" draft={draft}
            moving={false} onSelect={select} />
        )}
        {ready && width > 0 && (
          <Animated.ScrollView
            ref={scrollRef}
            horizontal
            pagingEnabled
            scrollEnabled={!drafting && weekCount > 1}
            showsHorizontalScrollIndicator={false}
            overScrollMode="never"
            scrollEventThrottle={16}
            onScroll={onScroll}
            onScrollEndDrag={settle}
            onMomentumScrollEnd={settle}
            contentOffset={initialOffset}
            onContentSizeChange={() => scrollRef.current?.scrollTo({ x: offsetOf(scrolledWeek.current), animated: false })}
            pointerEvents={drafting ? "none" : "auto"}
            accessibilityElementsHidden={drafting}
            importantForAccessibility={drafting ? "no-hide-descendants" : "auto"}
            style={StyleSheet.absoluteFill}
            contentContainerStyle={{ width: width * weekCount, height: LANDSCAPE.height }}
          >
            {pages.map((page) => {
              const end = days.length - page * 7;
              const heights = Array.from({ length: 9 }, (_, i) =>
                ridge[Math.max(0, Math.min(ridge.length - 1, end - 8 + i))]!);
              return (
                <View key={page} style={[styles.layer, { left: offsetOf(page), width, height: LANDSCAPE.height }]}
                  accessibilityElementsHidden={page !== week}
                  importantForAccessibility={page === week ? "auto" : "no-hide-descendants"}>
                  <WeekPage days={daysOfWeek(days, page)} heights={heights} width={width} todayKey={today.dayKey}
                    selectedKey={page === week ? selected.dayKey : null} draft={draft} moving={moving} onSelect={select} />
                </View>
              );
            })}
          </Animated.ScrollView>
        )}
      </Animated.View>
      <Reveal open={!drafting}>
        <View className="flex-row items-center justify-between">
          <WeekArrow icon="chevron-back" label="Earlier week" disabled={week >= weekCount - 1} onPress={() => step(week + 1)} />
          <Text accessibilityLiveRegion="polite" testID="week-label"
            style={[typography.bodySm, { flex: 1, textAlign: "center", color: get(isDark ? "textSubtle" : "textMuted") }]}>
            <Text style={{ color: get("text"), fontWeight: "600" }}>{weekName(week)}</Text>
            {` · ${weekRange(shownDays)}`}
          </Text>
          <WeekArrow icon="chevron-forward" label="Later week" disabled={week === 0} onPress={() => step(week - 1)} />
        </View>
      </Reveal>
    </View>
  );
}

const styles = StyleSheet.create({
  layer: { position: "absolute", top: 0, left: 0 },
  heading: { position: "absolute", top: 18, left: 18, width: "62%" },
});
