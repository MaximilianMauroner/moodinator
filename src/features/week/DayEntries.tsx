import React from "react";
import { Pressable, Text, View } from "react-native";
import Animated, { FadeInDown } from "react-native-reanimated";
import type { MoodEntry } from "@db/types";

import { EntryRow } from "@/components/home/TodayOverview";
import { useThemeColors } from "@/constants/colors";
import { motion } from "@/constants/motion";
import { typography } from "@/constants/typography";
import type { ForecastDay } from "@/features/history/forecast";
import { useReducedMotion } from "@/hooks/useReducedMotion";

type Props = {
  day: ForecastDay;
  isToday: boolean;
  onOpen: (entry: MoodEntry) => void;
  onShowToday: () => void;
};

/** The check-ins of the day chosen in the landscape, newest first. */
export function DayEntries({ day, isToday, onOpen, onShowToday }: Props) {
  const { get } = useThemeColors();
  const reducedMotion = useReducedMotion();
  const entries = [...day.entries].reverse();
  const date = day.date.toLocaleDateString([], { weekday: "long", month: "short", day: "numeric" });
  // An empty today already shows its question in the landscape.
  if (isToday && entries.length === 0) return null;
  return (
    <Animated.View key={day.dayKey}
      entering={reducedMotion ? undefined : FadeInDown.duration(motion.duration.normal)}>
      <View className="flex-row flex-wrap items-center justify-between gap-x-3" style={{ minHeight: 44 }}>
        <Text accessibilityRole="header" style={[typography.eyebrow, { color: get("textSubtle") }]}>
          {isToday ? "Today" : date}
        </Text>
        {!isToday && (
          <Pressable accessibilityRole="button" onPress={onShowToday} className="justify-center active:opacity-60"
            style={{ minHeight: 44 }}>
            <Text style={[typography.bodySm, { color: get("primary"), fontWeight: "600" }]}>Back to today</Text>
          </Pressable>
        )}
      </View>
      <View style={{ backgroundColor: get("surface"), borderRadius: 20, paddingHorizontal: 16, paddingVertical: 4 }}>
        {entries.map((entry, index) => (
          <EntryRow key={entry.id} entry={entry} last={index === entries.length - 1} onOpen={onOpen} />
        ))}
        {entries.length === 0 && (
          <Text style={[typography.bodySm, { color: get("textSubtle"), paddingVertical: 12 }]}>
            No check-ins on this day.
          </Text>
        )}
      </View>
    </Animated.View>
  );
}
