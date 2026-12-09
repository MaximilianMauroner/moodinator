import React from "react";
import { Text, View } from "react-native";

import { SurfaceCard } from "@/components/ui/SurfaceCard";
import { useThemeColors } from "@/constants/colors";
import { getMoodRatingSeverity } from "@/constants/moodScaleInterpretation";
import { typography } from "@/constants/typography";
import { getMoodHex } from "@/lib/moodPresentation";
import type { WeekdayBucket, WeekdayComparison } from "../utils/weekdayComparison";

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

type WeekdaySummaryCardProps = {
  comparison: WeekdayComparison;
};

export function WeekdaySummaryCard({ comparison }: WeekdaySummaryCardProps) {
  const { get, isDark } = useThemeColors();
  const { buckets, bestDay, worstDay } = comparison;
  const eyebrow = (
    <Text style={[typography.eyebrow, { color: get("textSubtle") }]}>Your week</Text>
  );

  if (buckets.length < 2 || bestDay === null || worstDay === null) {
    const message = insufficientDataText(buckets);
    return (
      <SurfaceCard tone="sage" style={{ marginBottom: 12 }}>
        <View accessible accessibilityLabel={`Your week. ${message}`}>
          {eyebrow}
          <Text style={[typography.bodyMd, { color: get("textMuted"), marginTop: 8 }]}>{message}</Text>
        </View>
      </SurfaceCard>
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
    <SurfaceCard tone="sage" style={{ marginBottom: 12 }}>
      <View
        accessible
        accessibilityLabel={`Your week. ${spokenHeadline} ${weekend} Lower ratings are better.`}
      >
        {eyebrow}
        <Text
          style={[typography.titleMd, { color: get("text"), fontSize: 20, lineHeight: 26, marginTop: 8 }]}
        >
          {headline}
        </Text>
        <Text style={[typography.bodySm, { color: get("textSubtle"), marginTop: 4 }]}>{weekend}</Text>
      </View>
      <View className="mt-4" style={{ gap: 8 }}>
        {buckets.map((bucket) => (
          <View
            key={bucket.weekday}
            className="flex-row items-center"
            style={{ gap: 8 }}
            accessible
            accessibilityLabel={`${bucket.name}: average ${bucket.average.toFixed(1)}, ${countLabel(bucket.count)}`}
          >
            <Text style={[typography.bodySm, { color: get("text"), fontWeight: "600", minWidth: 36 }]}>
              {bucket.name.slice(0, 3)}
            </Text>
            <View className="flex-1 h-2 rounded-full bg-paper-200 dark:bg-paper-800">
              <View
                style={{
                  height: 8,
                  borderRadius: 4,
                  width: `${getMoodRatingSeverity(bucket.average) * 100}%`,
                  backgroundColor: getMoodHex(bucket.average, isDark),
                }}
              />
            </View>
            <Text
              style={[
                typography.bodySm,
                { color: get("text"), fontVariant: ["tabular-nums"], minWidth: 30, textAlign: "right" },
              ]}
            >
              {bucket.average.toFixed(1)}
            </Text>
            <Text style={[typography.bodySm, { color: get("textSubtle"), minWidth: 64, textAlign: "right" }]}>
              {countLabel(bucket.count)}
            </Text>
          </View>
        ))}
      </View>
      <Text style={[typography.bodySm, { color: get("textSubtle"), marginTop: 12 }]}>
        Mean rating · lower is better
      </Text>
    </SurfaceCard>
  );
}
