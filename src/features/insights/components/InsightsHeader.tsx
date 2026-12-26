import React, { useEffect, useMemo } from "react";
import { Pressable, StyleSheet, Text, View } from "react-native";
import { SettingsGearButton } from "@/components/ui/SettingsGearButton";
import Ionicons from "@expo/vector-icons/Ionicons";
import Animated, {
  Easing,
  useAnimatedStyle,
  useSharedValue,
  withDelay,
  withTiming,
} from "react-native-reanimated";
import { useColorScheme } from "@/hooks/useColorScheme";
import { typography } from "@/constants/typography";
import { colors, semanticToneColors } from "@/constants/colors";
import { motion } from "@/constants/motion";
import { getMoodHex } from "@/lib/moodPresentation";
import type { MoodEntry } from "@db/types";

const DOT_COUNT = 14;
const DOT_SIZE = 8;
const DOT_GAP = 6;
/** The largest font scale at which "Insights" still fits beside the two header buttons at 360dp. */
const TITLE_MAX_FONT_SCALE = 1.75;

interface InsightsHeaderProps {
  moods: MoodEntry[];
  totalEntries: number;
  onRefresh: () => void | Promise<void>;
}

interface RhythmDotProps {
  color: string;
  isData: boolean;
  index: number;
  visibleCount: number;
}

/** Recent data dots enter once when the data changes. */
function RhythmDot({ color, isData, index, visibleCount }: RhythmDotProps) {
  const entry = useSharedValue(0);

  useEffect(() => {
    if (!isData) {
      entry.value = 1;
      return;
    }
    // Stagger from the right so newer dots arrive first.
    const fromRight = visibleCount - 1 - index;
    const delay = Math.max(0, fromRight * 28);
    entry.value = 0;
    entry.value = withDelay(
      delay,
      withTiming(1, {
        duration: motion.duration.normal,
        easing: Easing.out(Easing.quad),
      })
    );
  }, [color, isData, visibleCount, index, entry]);

  const animatedStyle = useAnimatedStyle(() => ({
    opacity: isData ? entry.value : 0.55,
    transform: [{ translateX: isData ? (1 - entry.value) * 8 : 0 }],
  }));

  return (
    <Animated.View
      style={[
        styles.dot,
        { backgroundColor: color },
        animatedStyle,
      ]}
    />
  );
}

/**
 * Insights header carries a "reflection rhythm" — a strip of the most recent
 * mood entries rendered as soft colored beads. Newest on the right so it reads
 * like an unfolding timeline. The strip dims to paper when there's nothing to
 * show yet so the visual still anchors the page without lying about data.
 */
export function InsightsHeader({ moods, totalEntries, onRefresh }: InsightsHeaderProps) {
  const isDark = useColorScheme() === "dark";

  const recent = useMemo(() => {
    // Most recent first in the data; reverse to put newest on the right.
    const slice = moods.slice(0, DOT_COUNT);
    return slice.reverse();
  }, [moods]);

  const emptyDot = isDark ? "rgba(199, 216, 188, 0.10)" : "rgba(157, 134, 96, 0.14)";
  const titleColor = isDark ? colors.text.dark : colors.text.light;
  const subtitleColor = isDark ? colors.textSubtle.dark : colors.textMuted.light;
  const sage = isDark ? semanticToneColors.sage.dark : semanticToneColors.sage.light;

  const subtitle = useMemo(() => {
    if (totalEntries === 0) return "Tracked moods will gather here";
    if (totalEntries === 1) return "Your history · 1 entry";
    return `Your history · ${totalEntries} entries`;
  }, [totalEntries]);

  const slots = useMemo(() => {
    const filled = recent.length;
    const empty = Math.max(0, DOT_COUNT - filled);
    const items: {
      key: string;
      color: string;
      isData: boolean;
    }[] = [];
    for (let i = 0; i < empty; i++) {
      items.push({ key: `e${i}`, color: emptyDot, isData: false });
    }
    recent.forEach((entry, i) => {
      items.push({
        key: `m${entry.id ?? i}`,
        color: getMoodHex(entry.mood, isDark, entry.moodScale),
        isData: true,
      });
    });
    return items;
  }, [recent, emptyDot, isDark]);

  return (
    <View style={styles.container}>
      <View style={styles.rhythmRow} accessible accessibilityLabel="Recent mood rhythm">
        {slots.map((slot, index) => (
          <RhythmDot
            key={slot.key}
            color={slot.color}
            isData={slot.isData}
            index={index}
            visibleCount={slots.length}
          />
        ))}
      </View>

      <View style={styles.titleRow}>
        <View style={{ flex: 1, paddingRight: 12 }}>
          {/* Android scales lineHeight past maxFontSizeMultiplier, so the font sets it. */}
          <Text
            style={[typography.titleMd, { color: titleColor, lineHeight: undefined }]}
            maxFontSizeMultiplier={TITLE_MAX_FONT_SCALE}
            numberOfLines={1}
          >
            Insights
          </Text>
          <Text style={[typography.bodySm, { color: subtitleColor, marginTop: 2 }]}>
            {subtitle}
          </Text>
        </View>

        <Pressable
          onPress={onRefresh}
          className="active:opacity-70"
          style={[
            styles.refresh,
            {
              backgroundColor: sage.bg,
              borderColor: sage.border,
            },
          ]}
          accessibilityRole="button"
          accessibilityLabel="Refresh insights"
        >
          <Ionicons name="refresh" size={16} color={sage.fg} />
        </Pressable>
        <SettingsGearButton />
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    paddingHorizontal: 16,
    paddingTop: 10,
    paddingBottom: 12,
  },
  rhythmRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "flex-end",
    gap: DOT_GAP,
    marginBottom: 14,
    height: DOT_SIZE + 2,
  },
  dot: {
    width: DOT_SIZE,
    height: DOT_SIZE,
    borderRadius: DOT_SIZE / 2,
  },
  titleRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
  },
  refresh: {
    width: 48,
    height: 48,
    borderRadius: 12,
    borderWidth: 1,
    alignItems: "center",
    justifyContent: "center",
  },
});
