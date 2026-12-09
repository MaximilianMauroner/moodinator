import React from "react";
import { Text, View } from "react-native";

import { useThemeColors } from "@/constants/colors";
import { typography } from "@/constants/typography";
import type { WeekdayBucket, WeekdayComparison } from "../utils/weekdayComparison";

/** The largest font scale at which "Wednesdays" still fits on one line of the headline. */
const HEADLINE_MAX_FONT_SCALE = 2;

function countLabel(count: number): string {
  return `${count} ${count === 1 ? "entry" : "entries"}`;
}

function insufficientDataText(buckets: WeekdayBucket[]): string {
  return buckets.length === 0
    ? "Log entries on two different weekdays to compare them."
    : `All entries so far are on ${buckets[0].name}s. Log on another weekday to compare them.`;
}

function dayDetail(bucket: WeekdayBucket): string {
  return `an average of ${bucket.average.toFixed(1)} across ${countLabel(bucket.count)}`;
}

function weekendText({ weekendAverage, weekdayAverage, delta, trend }: WeekdayComparison): string {
  if (weekendAverage === null) {
    return "All entries are on weekdays, so there is no weekend average yet.";
  }
  if (weekdayAverage === null || delta === null) {
    return "All entries are on weekends, so there is no weekday average yet.";
  }
  const averages = `Weekends average ${weekendAverage.toFixed(1)} and weekdays ${weekdayAverage.toFixed(1)}.`;
  if (trend === "similar") {
    return `${averages} They are about the same.`;
  }
  const points = `${Math.abs(delta).toFixed(1)} points`;
  return `${averages} Weekends are ${points} ${trend === "better" ? "better" : "more difficult"}.`;
}

export function WeekdaySummary({ comparison }: { comparison: WeekdayComparison }) {
  const { get } = useThemeColors();
  const { buckets, bestDay, worstDay } = comparison;

  if (buckets.length < 2 || bestDay === null || worstDay === null) {
    return (
      <Text style={[typography.bodySm, { color: get("textSubtle"), marginBottom: 16 }]}>
        {insufficientDataText(buckets)}
      </Text>
    );
  }

  const allEqual = bestDay.weekday === worstDay.weekday;
  const headline = allEqual
    ? `Every logged weekday averages ${bestDay.average.toFixed(1)}`
    : `${bestDay.name}s are best, ${worstDay.name}s most difficult`;
  const spokenHeadline = allEqual
    ? `${headline}.`
    : `${bestDay.name}s are best, with ${dayDetail(bestDay)}. ${worstDay.name}s are most difficult, with ${dayDetail(worstDay)}.`;
  const weekend = weekendText(comparison);

  return (
    <View
      accessible
      accessibilityLabel={`${spokenHeadline} ${weekend} Lower ratings are better.`}
      style={{ marginBottom: 16 }}
    >
      {/* Android ignores maxFontSizeMultiplier for lineHeight, so the font sets it. */}
      <Text
        maxFontSizeMultiplier={HEADLINE_MAX_FONT_SCALE}
        style={[typography.titleMd, { color: get("text"), fontSize: 20, lineHeight: undefined }]}
      >
        {headline}
      </Text>
      <Text style={[typography.bodySm, { color: get("textSubtle"), marginTop: 4 }]}>{weekend}</Text>
    </View>
  );
}
