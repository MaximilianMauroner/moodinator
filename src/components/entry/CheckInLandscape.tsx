import React from "react";
import { Text, View } from "react-native";
import Svg, { Circle, Path } from "react-native-svg";
import { useThemeColors } from "@/constants/colors";
import { typography } from "@/constants/typography";

// A single silhouette keeps the tree line cheap to draw when the mood changes.
const trees = Array.from({ length: 92 }, (_, i) => {
  const x = i * 4.5;
  const h = Math.round(6 + Math.sin(i * 9) ** 2 * 15 + Math.max(0, x - 330) * 0.25);
  const y = Math.round(136 - 16 * Math.cos(x / 78) ** 2);
  return `M${x} ${y - h}l-4 ${h}h8Z`;
}).join("");

export function CheckInLandscape({ mood }: { mood: number | null }) {
  const { get, isDark } = useThemeColors();
  const cloud = (mood ?? 3) / 10;
  return (
    <View style={{ backgroundColor: get("primaryBg"), minHeight: 126, padding: 18, paddingBottom: 48 }}>
      <View pointerEvents="none" style={{ position: "absolute", inset: 0 }} aria-hidden>
        <Svg width="100%" height="100%" viewBox="0 0 400 140" preserveAspectRatio="none">
          <Circle cx="320" cy={41 + cloud * 34} r="40" fill={get(isDark ? "primary" : "surface")} opacity={isDark ? 0.1 : 0.55} />
          <Circle cx="320" cy={41 + cloud * 34} r="27" fill={get(isDark ? "primary" : "surface")} />
          <Path fill={get("primaryMuted")} opacity={cloud * 0.65}
            d="M225 72q8-11 24-9 12-20 33-4 16-3 27 13ZM304 48q8-11 24-9 12-20 33-4 16-3 27 13Z" />
          <Path fill={get("primary")} opacity={0.16 + cloud * 0.12}
            d="M0 112Q45 77 90 98T189 97Q246 61 306 88T400 66V140H0Z" />
          <Path fill={get("primary")} opacity={0.34}
            d="M0 95Q52 92 111 112T261 106Q333 69 400 79V140H0Z" />
          <Path fill={get("primary")} opacity={0.52}
            d="M0 114Q67 96 157 116T320 112L400 94V140H0Z" />
          <Path fill={get("primary")} opacity={isDark ? 0.5 : 0.8}
            d={trees + "M0 119Q94 118 129 136L260 136Q300 115 400 121V140H0Z"} />
          <Path fill={get("surface")} d="M0 128Q95 144 185 131T400 132V140H0Z" />
        </Svg>
      </View>
      <Text accessibilityRole="header" style={[typography.titleMd, { color: get("text"), width: "68%" }]}>
        {"How are you\nfeeling?"}
      </Text>
    </View>
  );
}
