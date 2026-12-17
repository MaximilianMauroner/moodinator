import React from "react";
import { Text, View } from "react-native";
import Svg, { Circle, Path } from "react-native-svg";
import { useThemeColors } from "@/constants/colors";
import { getMoodWeatherIcon } from "@/constants/moodWeather";
import { typography } from "@/constants/typography";

// A single silhouette keeps the tree line cheap to draw when the mood changes.
const trees = Array.from({ length: 92 }, (_, i) => {
  const x = i * 4.5;
  const h = Math.round(6 + Math.sin(i * 9) ** 2 * 15 + Math.max(0, x - 330) * 0.25);
  const y = Math.round(136 - 16 * Math.cos(x / 78) ** 2);
  return `M${x} ${y - h}l-4 ${h}h8Z`;
}).join("");

const headings = {
  initial: "How are you\nfeeling?",
  sunny: "Sunny\nskies",
  partly: "Partly\nsunny",
  cloudy: "Cloudy\nskies",
  rain: "Steady\nrain",
  storm: "Stormy\nskies",
};

function skyForMood(mood: number | null): keyof typeof headings {
  if (mood === null) return "initial";
  switch (getMoodWeatherIcon(mood)) {
    case "sunny":
    case "sunny-outline":
      return "sunny";
    case "partly-sunny":
    case "partly-sunny-outline":
      return "partly";
    case "cloud-outline":
    case "cloudy-outline":
      return "cloudy";
    case "rainy":
    case "rainy-outline":
      return "rain";
    case "thunderstorm":
    case "thunderstorm-outline":
      return "storm";
  }
}

export function CheckInLandscape({ mood }: { mood: number | null }) {
  const { get, isDark } = useThemeColors();
  const sky = skyForMood(mood);
  const wet = sky === "rain" || sky === "storm";
  const sun = sky === "initial" ? get(isDark ? "primary" : "surface") : "#F2C975";
  const cloud = isDark ? "#91A7B3" : "#6F8996";
  const tint = wet ? cloud : sun;
  return (
    <View style={{ backgroundColor: get("primaryBg"), minHeight: 126, padding: 18, paddingBottom: 48 }}>
      <View pointerEvents="none" style={{ position: "absolute", inset: 0 }} aria-hidden>
        <Svg width="100%" height="100%" viewBox="0 0 400 140" preserveAspectRatio="none">
          {sky !== "initial" && sky !== "cloudy" && (
            <Path fill={tint} opacity={sky === "storm" ? 0.3 : 0.14} d="M0 0H400V140H0Z" />
          )}
          {(sky === "initial" || sky === "sunny" || sky === "partly") && (
            <>
              <Circle cx="320" cy="46" r="41" fill={sun} opacity={isDark ? 0.12 : 0.48} />
              <Circle cx="320" cy="46" r="27" fill={sun} />
            </>
          )}
          {sky === "initial" && (
            <Path fill={get("primaryMuted")} opacity={0.2}
              d="M225 72q8-11 24-9 12-20 33-4 16-3 27 13ZM304 48q8-11 24-9 12-20 33-4 16-3 27 13Z" />
          )}
          {sky !== "initial" && sky !== "sunny" && (
            <>
              <Path fill={cloud} opacity={0.35} d="M313 47q4-14 20-14c8-24 39-21 45 0q14-1 20 14Z" />
              <Path fill={wet || isDark ? cloud : get("surface")} opacity={wet || !isDark ? 1 : 0.8}
                d="M235 62q4-19 25-18c9-32 52-31 60 0q21-2 28 18Z" />
            </>
          )}
          {wet && (
            <Path stroke={cloud} strokeWidth="3" strokeLinecap="round"
              d="M251 70l-6 10m22-10-10 17m19-8-5 9m47-18-8 14m24-14-6 10m25-23-8 14m24-14-6 10" />
          )}
          {sky === "storm" && <Path fill="#FFDC84" d="M294 46h15l-14 21h11l-26 32 9-25h-10Z" />}
          <Path fill={get("primary")} opacity={wet ? 0.26 : 0.19}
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
        {headings[sky]}
      </Text>
    </View>
  );
}
