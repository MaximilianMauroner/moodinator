import React, { useMemo } from "react";
import { Text, View } from "react-native";
import type { Emotion } from "@db/types";
import { useThemeColors } from "@/constants/colors";
import { typography } from "@/constants/typography";
import { haptics } from "@/lib/haptics";
import { CheckInChip } from "./CheckInChip";
import { CheckInSection } from "./CheckInSection";
import { MAX_CHECK_IN_FEELINGS } from "./calmCheckInDraft";
import { groupFeelings, type FeelingHistoryEntry } from "./feelingSuggestions";

type Props = {
  options: Emotion[];
  selected: Emotion[];
  mood: number;
  energy: number | null;
  /** Earlier entries, which put the feelings this person uses at this mood first. */
  history?: readonly FeelingHistoryEntry[];
  onChange: (emotions: Emotion[]) => void;
};

/** Every feeling at once: likely ones as large tiles, the rest grouped below in compact rows. */
export function CheckInFeelings({ options, selected, mood, energy, history, onChange }: Props) {
  const { get } = useThemeColors();
  const { likely, groups } = useMemo(
    () => groupFeelings(options, { mood, energy, history }),
    [energy, history, mood, options],
  );
  const full = selected.length >= MAX_CHECK_IN_FEELINGS;

  const chip = (emotion: Emotion, compact: boolean) => {
    const chosen = selected.some((other) => other.name === emotion.name);
    return (
      <CheckInChip tile compact={compact} key={emotion.name} label={emotion.name} selected={chosen}
        testID={`feeling-${emotion.name}`} disabled={!chosen && full}
        onPress={() => {
          haptics.tick();
          onChange(chosen ? selected.filter((other) => other.name !== emotion.name) : [...selected, emotion]);
        }} />
    );
  };

  return (
    <View>
      {/* Names the choices, since a chosen word can be scrolled out of view. */}
      <CheckInSection title="Feelings" value={selected.map((emotion) => emotion.name).join(", ")}
        action={`${selected.length} of ${MAX_CHECK_IN_FEELINGS}`} />
      <View className="flex-row flex-wrap gap-1.5">{likely.map((emotion) => chip(emotion, false))}</View>
      {groups.map(({ label, emotions }) => (
        <View key={label} testID={`feelings-${label}`} style={{ marginTop: 8 }}>
          <Text accessibilityRole="header" style={[typography.bodySm, { color: get("textMuted"), fontWeight: "600" }]}>
            {label}
          </Text>
          <View className="flex-row flex-wrap" style={{ columnGap: 6 }}>
            {emotions.map((emotion) => chip(emotion, true))}
          </View>
        </View>
      ))}
    </View>
  );
}
