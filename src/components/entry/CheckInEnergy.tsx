import React, { useRef } from "react";
import { Pressable, Text, View } from "react-native";
import { Gesture, GestureDetector } from "react-native-gesture-handler";
import { useThemeColors } from "@/constants/colors";
import { typography } from "@/constants/typography";
import { haptics } from "@/lib/haptics";
import { ENERGY_LABELS } from "./EnergySlider";

type Props = {
  value: number | null;
  onChange: (energy: number | null) => void;
};

const levels = Object.entries(ENERGY_LABELS);

export function CheckInEnergy({ value, onChange }: Props) {
  const { get } = useThemeColors();
  const width = useRef(0);
  const caption = [typography.bodySm, { color: get("textMuted") }];
  const select = (level: number | null) => {
    haptics.tick();
    onChange(level);
  };

  // Leave vertical movement to Today's scroll view. A drag never toggles a level off.
  const pan = Gesture.Pan()
    .runOnJS(true)
    .activeOffsetX([-6, 6])
    .failOffsetY([-10, 10])
    .onUpdate(({ x }) => {
      if (!width.current) return;
      const index = Math.floor((x / width.current) * levels.length);
      const level = Math.max(0, Math.min(levels.length - 1, index));
      if (level !== value) select(level);
    });

  return (
    <View className="mt-2">
      <View className="flex-row items-center justify-between min-h-11">
        <Text style={[typography.bodyMd, { color: get("text"), fontWeight: "600" }]}>Energy</Text>
        {value === null ? (
          <Text style={caption}>Optional</Text>
        ) : (
          <Pressable accessibilityRole="button" accessibilityLabel="Clear energy level"
            testID="energy-clear" className="min-h-11 justify-center" onPress={() => select(null)}>
            <Text style={[typography.bodySm, { color: get("primary"), fontWeight: "600" }]}>Clear energy</Text>
          </Pressable>
        )}
      </View>
      <GestureDetector gesture={pan}>
        <View className="flex-row" testID="check-in-energy-track"
          onLayout={(event) => { width.current = event.nativeEvent.layout.width; }}>
          {levels.map(([key, label]) => {
            const level = Number(key);
            const selected = value === level;
            const size = selected ? 18 : 7;
            return (
              <Pressable key={key} testID={`energy-level-${level}`} accessibilityRole="button"
                accessibilityLabel={`Energy level ${level}: ${label}`} accessibilityState={{ selected }}
                className="flex-1 min-h-11 items-center justify-center"
                onPress={() => select(selected ? null : level)}>
                <View style={{
                  width: size, height: size, borderRadius: 10,
                  backgroundColor: get(value !== null && level <= value ? "primary" : "textSubtle"),
                  opacity: value !== null && level <= value ? 1 : 0.6,
                }} />
              </Pressable>
            );
          })}
        </View>
      </GestureDetector>
      <View className="flex-row justify-between flex-wrap gap-1">
        <Text style={caption}>Drained</Text>
        {value !== null && (
          <Text style={[typography.bodySm, { color: get("text"), fontWeight: "600" }]}>
            {ENERGY_LABELS[value]} · {value}/10
          </Text>
        )}
        <Text style={caption}>Wired</Text>
      </View>
    </View>
  );
}
