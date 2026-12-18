import React from "react";
import { Pressable, Text } from "react-native";
import { useThemeColors } from "@/constants/colors";
import { typography } from "@/constants/typography";

type Props = {
  label: string;
  tile?: boolean;
  /** Tile colours, sized to the label instead of a third of the row. */
  fit?: boolean;
  selected?: boolean;
  disabled?: boolean;
  onPress: () => void;
};

export function CheckInChip({
  label,
  tile = false,
  fit = false,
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
      className={tile ? "items-center justify-center px-2 active:opacity-70" : "justify-center rounded-xl px-3"}
      style={{
        minHeight: 44,
        ...(tile && { borderRadius: 14, ...(fit ? { paddingHorizontal: 14 } : { flexGrow: 1, flexBasis: "30%" as const }) }),
        borderWidth: tile ? 0 : 1,
        borderColor: get(selected ? "primary" : "border"),
        backgroundColor: get(tile ? (selected ? "primary" : "primaryBg") : (selected ? "primaryBg" : "surfaceAlt")),
        opacity: disabled ? 0.35 : 1,
      }}
    >
      <Text
        style={[
          typography.bodySm,
          { color: get(tile && selected ? "onPrimary" : "text"), textAlign: "center", fontWeight: selected ? "700" : "400" },
        ]}
      >
        {label}
      </Text>
    </Pressable>
  );
}
