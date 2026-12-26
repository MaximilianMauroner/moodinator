import React, { useEffect, useRef, useState } from "react";
import { Pressable, StyleSheet, Text, View } from "react-native";
import Ionicons from "@expo/vector-icons/Ionicons";
import { Gesture, GestureDetector } from "react-native-gesture-handler";
import Animated, { useAnimatedStyle, useSharedValue, withSequence, withSpring, withTiming } from "react-native-reanimated";

import { getMoodButtonLabel } from "@/constants/accessibility";
import { semanticToneColors, useThemeColors } from "@/constants/colors";
import { getMoodRatingLabel } from "@/constants/moodScaleInterpretation";
import { getMoodWeatherColor, getMoodWeatherIcon } from "@/constants/moodWeather";
import { motion, springs } from "@/constants/motion";
import { useReducedMotion } from "@/hooks/useReducedMotion";
import { haptics } from "@/lib/haptics";
import { levelAt, levelCentre, MOOD_LEVELS, MOOD_ZONES, zoneOf } from "./moodStrip";

const SIGN_HEIGHT = 32;
/** Room for the marker between the symbols and the words. */
const LINE_HEIGHT = 48;
const LINE_MIDDLE = SIGN_HEIGHT + LINE_HEIGHT / 2;
const MARKER = 44;
const DOT = 7;

/** The chosen level's weather, gliding along the line. */
function Marker({ level, width }: { level: number; width: number }) {
  const { get, isDark } = useThemeColors();
  const reducedMotion = useReducedMotion();
  const centre = levelCentre(level, width);
  const x = useSharedValue(centre);
  const hop = useSharedValue(0);
  const color = semanticToneColors[zoneOf(level).tone][isDark ? "dark" : "light"].fg;

  useEffect(() => {
    x.value = reducedMotion ? centre : withSpring(centre, springs.snap);
    if (reducedMotion) return;
    hop.value = withSequence(withTiming(1, { duration: motion.duration.xfast }), withSpring(0, springs.gentle));
  }, [centre, hop, reducedMotion, x]);

  const position = useAnimatedStyle(() => ({
    transform: [{ translateX: x.value - MARKER / 2 }, { scale: 1 + 0.12 * hop.value }],
  }));

  return (
    <Animated.View pointerEvents="none"
      style={[styles.marker, { backgroundColor: color, borderColor: get("surface") }, position]}>
      <Ionicons name={getMoodWeatherIcon(level)} size={23} color={get("onPrimary")} />
    </Animated.View>
  );
}

type Props = {
  value: number | null;
  /** The level under a sliding finger, or null once it lifts. */
  onSlide: (level: number | null) => void;
  onChange: (level: number) => void;
};

/** All eleven mood levels on one line. Tap anywhere along it, or slide and let go. */
export function CheckInMoodStrip({ value, onSlide, onChange }: Props) {
  const { get, isDark } = useThemeColors();
  const [width, setWidth] = useState(0);
  const [slid, setSlid] = useState<number | null>(null);
  const under = useRef<number | null>(null);
  const shown = slid ?? value;

  const slide = (level: number | null) => {
    under.current = level;
    setSlid(level);
    onSlide(level);
  };
  // Leave vertical movement to Today's scroll view, as the energy bars do.
  const pan = Gesture.Pan()
    .runOnJS(true)
    .activeOffsetX([-6, 6])
    .failOffsetY([-10, 10])
    .onUpdate(({ x }) => {
      if (!width) return;
      const level = levelAt(x, width);
      if (level === under.current) return;
      if (level !== shown) haptics.tick();
      slide(level);
    })
    // Choosing on release keeps the form still while the finger is down.
    .onEnd(({ x }, finished) => {
      if (!finished || under.current === null) return;
      // The finger can lift a little past the last move that was reported.
      onChange(width && Number.isFinite(x) ? levelAt(x, width) : under.current);
    })
    .onFinalize(() => {
      if (under.current !== null) slide(null);
    });

  return (
    <GestureDetector gesture={pan}>
      <View testID="check-in-mood-strip" style={styles.strip}
        onLayout={(event) => setWidth(event.nativeEvent.layout.width)}>
        <View pointerEvents="none" accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
          <View className="flex-row">
            {MOOD_ZONES.map(({ label, tone, sign, levels }) => {
              const color = semanticToneColors[tone][isDark ? "dark" : "light"].fg;
              const active = shown !== null && levels.includes(shown);
              return (
                <View key={label} className="items-center" style={{ flex: levels.length }}>
                  <View style={styles.sign}>
                    <Ionicons name={getMoodWeatherIcon(sign)} size={26} color={color} />
                  </View>
                  <Text maxFontSizeMultiplier={1.3} numberOfLines={1}
                    style={[styles.word, { color: active ? color : get("textMuted"), fontWeight: active ? "700" : "500" }]}>
                    {label}
                  </Text>
                </View>
              );
            })}
          </View>
          <View className="flex-row" style={styles.line}>
            {MOOD_LEVELS.map((level, index) => (
              <View key={level} className="flex-1 items-center justify-center">
                <View style={[styles.track, index === 0 && styles.trackStart, index === MOOD_LEVELS.length - 1 && styles.trackEnd,
                  { backgroundColor: getMoodWeatherColor(level, isDark) }]} />
                <View style={[styles.dot, { backgroundColor: semanticToneColors[zoneOf(level).tone][isDark ? "dark" : "light"].fg }]} />
              </View>
            ))}
          </View>
          {shown !== null && width > 0 && <Marker level={shown} width={width} />}
        </View>
        {/* Each level answers over the full height, symbol and word included. */}
        <View className="flex-row" style={StyleSheet.absoluteFill}>
          {MOOD_LEVELS.map((level) => (
            <Pressable key={level} className="flex-1" accessibilityRole="button" accessibilityState={{ selected: shown === level }}
              accessibilityLabel={getMoodButtonLabel(level, getMoodRatingLabel(level))}
              onPress={() => {
                haptics.tick();
                onChange(level);
              }} />
          ))}
        </View>
      </View>
    </GestureDetector>
  );
}

const styles = StyleSheet.create({
  // Reaches into the card's side padding: eleven targets need the width.
  strip: { marginHorizontal: -8 },
  sign: { height: SIGN_HEIGHT, marginBottom: LINE_HEIGHT, justifyContent: "center" },
  word: { fontSize: 12, textAlign: "center", paddingBottom: 8 },
  line: { position: "absolute", left: 0, right: 0, top: SIGN_HEIGHT, height: LINE_HEIGHT },
  track: { position: "absolute", left: 0, right: 0, height: 6, opacity: 0.4 },
  trackStart: { left: 6, borderTopLeftRadius: 3, borderBottomLeftRadius: 3 },
  trackEnd: { right: 6, borderTopRightRadius: 3, borderBottomRightRadius: 3 },
  dot: { width: DOT, height: DOT, borderRadius: DOT / 2 },
  marker: {
    position: "absolute", left: 0, top: LINE_MIDDLE - MARKER / 2, width: MARKER, height: MARKER,
    borderRadius: MARKER / 2, borderWidth: 3, alignItems: "center", justifyContent: "center",
  },
});
