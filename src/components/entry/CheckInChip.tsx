import React from "react";
import { Pressable, Text } from "react-native";
import { useThemeColors } from "@/constants/colors";
import { typography } from "@/constants/typography";

type Props = {
  label: string;
  pill?: boolean;
  selected?: boolean;
  disabled?: boolean;
  onPress: () => void;
};

export function CheckInChip({
  label,
  pill = false,
  selected = false,
  disabled = false,
  onPress,
}: Props) {
  const { get } = useThemeColors();
  return (
    <Pressable
      onPress={onPress}
      disabled={disabled}
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ selected, disabled }}
      className={pill ? "items-center justify-center rounded-full px-2" : "justify-center rounded-xl px-3"}
      style={{
        minHeight: 44,
        ...(pill && { flexGrow: 1, flexBasis: "30%" as const }),
        borderWidth: 1,
        borderColor: get(selected ? "primary" : "border"),
        backgroundColor: get(pill ? (selected ? "primary" : "surface") : (selected ? "primaryBg" : "surfaceAlt")),
        opacity: disabled ? 0.35 : 1,
      }}
    >
      <Text
        style={[
          typography.bodySm,
          { color: get(pill && selected ? "onPrimary" : "text"), textAlign: "center", fontWeight: selected ? "700" : "400" },
        ]}
      >
        {label}
      </Text>
    </Pressable>
  );
}
