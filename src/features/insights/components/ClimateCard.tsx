import React from "react";
import { Text, View, useWindowDimensions } from "react-native";
import Ionicons from "@expo/vector-icons/Ionicons";

import { SurfaceCard } from "@/components/ui/SurfaceCard";
import { useThemeColors } from "@/constants/colors";
import { getMoodRatingLabel } from "@/constants/moodScaleInterpretation";
import {
  getMoodWeatherColor,
  getMoodWeatherGroup,
  getMoodWeatherIcon,
  type MoodWeatherGroup,
} from "@/constants/moodWeather";
import { typography } from "@/constants/typography";
import type { DaypartMean } from "../utils/rhythm";

const GROUP_WORDS: Record<MoodWeatherGroup, string> = {
  clear: "clear",
  cloudy: "cloudy",
  rain: "rainy",
};

/** Above this font scale, four daypart columns break words mid-word, so each daypart gets a row. */
const DAYPART_ROWS_FONT_SCALE = 1.3;

function countLabel(count: number): string {
  return `${count} ${count === 1 ? "entry" : "entries"}`;
}

type ClimateCardProps = {
  averageMood: number;
  entryCount: number;
  dayparts: DaypartMean[];
};

/**
 * The range read as a climate: the average rating shown as weather, then the
 * average by time of day. Averages only; it names no most-common condition.
 */
export function ClimateCard({ averageMood, entryCount, dayparts }: ClimateCardProps) {
  const { get, isDark } = useThemeColors();
  const rows = useWindowDimensions().fontScale > DAYPART_ROWS_FONT_SCALE;
  const level = Math.round(averageMood);
  const summary = `Average: ${GROUP_WORDS[getMoodWeatherGroup(level)]}, ${getMoodRatingLabel(level)} ${level}`;

  return (
    <SurfaceCard tone="sage" style={{ marginBottom: 12 }}>
      <Text style={[typography.eyebrow, { color: get("textSubtle") }]}>Your climate</Text>
      <View className="mt-2 flex-row items-center" style={{ gap: 12 }}>
        <Ionicons name={getMoodWeatherIcon(level)} size={40} color={getMoodWeatherColor(level, isDark)} />
        <View style={{ flex: 1 }}>
          <Text style={[typography.titleMd, { color: get("text"), fontSize: 20, lineHeight: 26 }]}>
            {summary}
          </Text>
          <Text style={[typography.bodySm, { color: get("textSubtle") }]}>
            Average of {countLabel(entryCount)}
          </Text>
        </View>
      </View>
      <View className={rows ? "mt-4" : "mt-4 flex-row"} style={rows ? { gap: 12 } : undefined} accessible accessibilityLabel={dayparts
        .map((part) => part.mean === null
          ? `${part.daypart}: no entries`
          : `${part.daypart}: average ${getMoodRatingLabel(part.mean)} ${Math.round(part.mean)}, ${countLabel(part.count)}`)
        .join(", ")}
      >
        {dayparts.map((part) => {
          const partLevel = part.mean === null ? null : Math.round(part.mean);
          const detail = partLevel === null ? "No entries" : `${getMoodRatingLabel(partLevel)} ${partLevel}`;
          const icon = partLevel === null ? (
            <Text style={{ color: get("textSubtle"), width: 28, height: 28, lineHeight: 28, textAlign: "center" }}>–</Text>
          ) : (
            <Ionicons name={getMoodWeatherIcon(partLevel)} size={28} color={getMoodWeatherColor(partLevel, isDark)} />
          );
          const name = (
            <Text style={[typography.bodySm, { color: get("text"), fontWeight: "600" }]}>{part.daypart}</Text>
          );
          if (rows) {
            return (
              <View key={part.daypart} className="flex-row items-center" style={{ gap: 12 }}>
                {icon}
                <View style={{ flex: 1 }}>
                  {name}
                  <Text style={[typography.bodySm, { color: get("textSubtle") }]}>
                    {partLevel === null ? detail : `${detail} · ${countLabel(part.count)}`}
                  </Text>
                </View>
              </View>
            );
          }
          return (
            <View key={part.daypart} className="flex-1 items-center" style={{ gap: 3 }}>
              {icon}
              {name}
              <Text style={[typography.bodySm, { color: get("textSubtle") }]}>{detail}</Text>
              {partLevel === null ? null : (
                <Text style={[typography.bodySm, { color: get("textSubtle") }]}>{countLabel(part.count)}</Text>
              )}
            </View>
          );
        })}
      </View>
    </SurfaceCard>
  );
}
