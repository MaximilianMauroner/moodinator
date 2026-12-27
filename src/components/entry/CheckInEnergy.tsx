import React, { useLayoutEffect, useRef } from "react";
import { Pressable, Text, View } from "react-native";
import { Gesture, GestureDetector } from "react-native-gesture-handler";
import { useThemeColors } from "@/constants/colors";
import { typography } from "@/constants/typography";
import { haptics } from "@/lib/haptics";
import { CheckInSection } from "./CheckInSection";
import { ENERGY_LABELS } from "./EnergySlider";

type Props = {
  value: number | null;
  onChange: (energy: number | null) => void;
  /** Adds − and + under the bars. */
  showButtons?: boolean;
};

const levels = Object.entries(ENERGY_LABELS);

export function CheckInEnergy({ value, onChange, showButtons }: Props) {
  const { get, isDark } = useThemeColors();
  const width = useRef(0);
  const caption = [typography.bodySm, { color: get("textMuted") }];
  /** The level chosen last. A gesture can report twice before `value` is rendered. */
  const chosen = useRef(value);
  useLayoutEffect(() => { chosen.current = value; });
  const select = (level: number | null) => {
    if (level !== chosen.current) haptics.tick();
    chosen.current = level;
    onChange(level);
  };

  const stepButton = (direction: -1 | 1) => {
    const decrease = direction === -1;
    const disabled = decrease ? value === null || value === 0 : value === levels.length - 1;
    return (
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={decrease ? "Decrease energy level" : "Increase energy level"}
        accessibilityValue={value === null ? undefined : { text: `${ENERGY_LABELS[value]}, ${value} of 10` }}
        accessibilityState={{ disabled }}
        disabled={disabled}
        className="min-h-[44px] min-w-[44px] items-center justify-center rounded-full"
        style={{ backgroundColor: get("surfaceAlt"), opacity: disabled ? 0.45 : 1 }}
        onPress={() => select(value === null ? 0 : value + direction)}
      >
        <Text style={{ color: get("primary"), fontSize: 22 }}>{decrease ? "−" : "+"}</Text>
      </Pressable>
    );
  };

  const levelUnder = (x: number) => {
    if (!width.current || !Number.isFinite(x)) return null;
    const index = Math.floor((x / width.current) * levels.length);
    return Math.max(0, Math.min(levels.length - 1, index));
  };

  // Leave vertical movement to Today's scroll view. A drag never toggles a level off.
  const pan = Gesture.Pan()
    .runOnJS(true)
    .activeOffsetX([-6, 6])
    .failOffsetY([-10, 10])
    .onUpdate(({ x }) => {
      const level = levelUnder(x);
      if (level !== null && level !== chosen.current) select(level);
    })
    // The finger can lift a little past the last move that was reported.
    .onEnd(({ x }, finished) => {
      const level = levelUnder(x);
      if (finished && level !== null) select(level);
    });

  return (
    <View>
      <CheckInSection
        title="Energy"
        value={value === null ? undefined : `${ENERGY_LABELS[value]} · ${value}/10`}
        action={value === null ? "Optional" : "Clear energy level"}
        clear
        actionTestID="energy-clear"
        onPress={value === null ? undefined : () => select(null)}
      />
      <GestureDetector gesture={pan}>
        <View className="flex-row" testID="check-in-energy-track"
          onLayout={(event) => { width.current = event.nativeEvent.layout.width; }}>
          {levels.map(([key, label]) => {
            const level = Number(key);
            const selected = value === level;
            const filled = value !== null && level <= value;
            return (
              <Pressable key={key} testID={`energy-level-${level}`} accessibilityRole="button"
                accessibilityLabel={`Energy level ${level}: ${label}`} accessibilityState={{ selected }}
                className="flex-1 items-center justify-end" style={{ minHeight: 44, paddingBottom: 5 }}
                onPress={() => select(selected ? null : level)}>
                <View pointerEvents="none" style={{
                  width: "82%", height: 10 + level * 2.8, borderRadius: 7,
                  backgroundColor: get(filled ? "primary" : "primaryMuted"),
                  opacity: filled ? 1 : isDark ? 0.32 : 0.45,
                  alignItems: "center", justifyContent: "center",
                }}>
                  {selected && (
                    <View style={{ width: 6, height: 6, borderRadius: 3, backgroundColor: get("onPrimary") }} />
                  )}
                </View>
              </Pressable>
            );
          })}
        </View>
      </GestureDetector>
      <View className="flex-row justify-between gap-1">
        <Text className="shrink" style={caption}>Drained</Text>
        <Text className="shrink text-right" style={caption}>Wired</Text>
      </View>
      {showButtons && (
        <View className="mt-1 flex-row justify-center gap-2">
          {stepButton(-1)}
          {stepButton(1)}
        </View>
      )}
    </View>
  );
}
