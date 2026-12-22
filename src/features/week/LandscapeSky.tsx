import React, { useCallback, useEffect, useState } from "react";
import { StyleSheet, View } from "react-native";
import Animated, {
  cancelAnimation,
  Easing,
  runOnJS,
  useAnimatedStyle,
  useSharedValue,
  withDelay,
  withRepeat,
  withSequence,
  withTiming,
  type SharedValue,
} from "react-native-reanimated";
import Svg, { Path } from "react-native-svg";

import { useThemeColors } from "@/constants/colors";
import { motion } from "@/constants/motion";
import type { Sky } from "./sky";

const ART_WIDTH = 400;
const ART_HEIGHT = 120;
const BACK_CLOUD = "M313 51q4-14 20-14c8-24 39-21 45 0q14-1 20 14Z";
const FRONT_CLOUD = "M235 66q4-19 25-18c9-32 52-31 60 0q21-2 28 18Z";
/** Two sets of drops that fall half a beat apart. */
const RAIN = [
  "M251 74l-6 10M276 83l-5 9M334 74l-6 10M369 61l-6 10",
  "M267 74l-10 17M318 74l-8 14M353 61l-8 14",
] as const;

/** Runs 0 to 1 while `active`; rests at 0 so a still sky is a complete picture. */
function useLoop(active: boolean, duration: number, reverse: boolean): SharedValue<number> {
  const value = useSharedValue(0);
  useEffect(() => {
    if (!active) return;
    value.value = 0;
    value.value = withRepeat(
      withTiming(1, { duration, easing: reverse ? Easing.inOut(Easing.sin) : Easing.linear }),
      -1,
      reverse,
    );
    return () => {
      cancelAnimation(value);
      value.value = withTiming(0, { duration: motion.duration.normal });
    };
  }, [active, duration, reverse, value]);
  return value;
}

function Art({ children }: { children: React.ReactNode }) {
  return <Svg width={ART_WIDTH} height={ART_HEIGHT} viewBox={`0 0 ${ART_WIDTH} ${ART_HEIGHT}`}>{children}</Svg>;
}

function Sun({ color, haloOpacity, active, moving }: { color: string; haloOpacity: number; active: boolean; moving: boolean }) {
  const breath = useLoop(active, 4200, true);
  const rise = useSharedValue(moving ? 26 : 0);
  useEffect(() => {
    rise.value = withTiming(0, { duration: motion.duration.reveal, easing: Easing.out(Easing.cubic) });
  }, [rise]);
  const sun = useAnimatedStyle(() => ({ transform: [{ translateY: rise.value }] }));
  const halo = useAnimatedStyle(() => ({ transform: [{ scale: 1 + breath.value * 0.12 }] }));
  return (
    <Animated.View style={[styles.sun, sun]}>
      <Animated.View style={[styles.halo, { backgroundColor: color, opacity: haloOpacity }, halo]} />
      <View style={[styles.disc, { backgroundColor: color }]} />
    </Animated.View>
  );
}

function Cloud({ path, color, opacity, drift, active, moving }: {
  path: string; color: string; opacity: number; drift: number; active: boolean; moving: boolean;
}) {
  const loop = useLoop(active, 7000, true);
  const enter = useSharedValue(moving ? 1 : 0);
  useEffect(() => {
    enter.value = withTiming(0, { duration: motion.duration.reveal * 1.4, easing: Easing.out(Easing.cubic) });
  }, [enter]);
  const style = useAnimatedStyle(() => ({
    transform: [{ translateX: enter.value * drift * 5 - loop.value * drift }],
  }));
  return (
    <Animated.View style={[styles.art, style]}>
      <Art><Path d={path} fill={color} opacity={opacity} /></Art>
    </Animated.View>
  );
}

function Drops({ path, color, offset, loop, active }: {
  path: string; color: string; offset: number; loop: SharedValue<number>; active: boolean;
}) {
  const style = useAnimatedStyle(() => {
    if (!active) return { opacity: 1, transform: [{ translateX: 0 }, { translateY: 0 }] };
    const t = (loop.value + offset) % 1;
    return {
      opacity: t < 0.2 ? t / 0.2 : t > 0.65 ? (1 - t) / 0.35 : 1,
      transform: [{ translateX: 4 - t * 8 }, { translateY: t * 16 - 6 }],
    };
  }, [active, offset]);
  return (
    <Animated.View style={[styles.art, style]}>
      <Art><Path d={path} stroke={color} strokeWidth={3} strokeLinecap="round" fill="none" /></Art>
    </Animated.View>
  );
}

function Rain({ color, active }: { color: string; active: boolean }) {
  const loop = useLoop(active, 1300, false);
  return <>{RAIN.map((path, index) => (
    <Drops key={path} path={path} color={color} offset={index / 2} loop={loop} active={active} />
  ))}</>;
}

/** The bolt glows softly every few seconds. It never flashes. */
function Bolt({ active }: { active: boolean }) {
  const glow = useSharedValue(1);
  useEffect(() => {
    if (!active) return;
    glow.value = withRepeat(withSequence(
      withDelay(2600, withTiming(0.45, { duration: 700, easing: Easing.inOut(Easing.sin) })),
      withTiming(1, { duration: 500, easing: Easing.out(Easing.cubic) }),
    ), -1);
    return () => {
      cancelAnimation(glow);
      glow.value = 1;
    };
  }, [active, glow]);
  const style = useAnimatedStyle(() => ({ opacity: glow.value }));
  return (
    <Animated.View style={[styles.art, style]}>
      <Art><Path fill="#FFDC84" d="M294 50h15l-14 21h11l-26 32 9-25h-10Z" /></Art>
    </Animated.View>
  );
}

/** One weather. It fades from wherever it is, so a quick change never flashes. */
function SkyLayer({ sky, shown, active, moving, onGone }: {
  sky: Sky; shown: boolean; active: boolean; moving: boolean; onGone: (sky: Sky) => void;
}) {
  const { get, isDark } = useThemeColors();
  const quiet = sky === "question" || sky === "none";
  const wet = sky === "rain" || sky === "storm";
  const sun = quiet ? get(isDark ? "primary" : "surface") : "#F2C975";
  const cloud = isDark ? "#91A7B3" : "#6F8996";
  const opacity = useSharedValue(moving ? 0 : 1);
  useEffect(() => {
    opacity.value = withTiming(shown ? 1 : 0, { duration: moving ? motion.duration.slow : 0 }, (finished) => {
      "worklet";
      if (finished && !shown) runOnJS(onGone)(sky);
    });
  }, [moving, onGone, opacity, shown, sky]);
  const fade = useAnimatedStyle(() => ({ opacity: opacity.value }));
  return (
    <Animated.View pointerEvents="none" style={[StyleSheet.absoluteFill, fade]}>
      {!quiet && sky !== "cloudy" && (
        <View style={[StyleSheet.absoluteFill, { backgroundColor: wet ? cloud : sun, opacity: sky === "storm" ? 0.3 : 0.14 }]} />
      )}
      {(quiet || sky === "sunny" || sky === "partly") && (
        <Sun color={sun} haloOpacity={isDark ? 0.12 : 0.48} active={active} moving={moving} />
      )}
      {!quiet && sky !== "sunny" && (
        <>
          <Cloud path={BACK_CLOUD} color={cloud} opacity={0.35} drift={-8} active={active} moving={moving} />
          {wet && <Rain color={cloud} active={active} />}
          <Cloud path={FRONT_CLOUD} color={wet || isDark ? cloud : get("surface")} opacity={wet || !isDark ? 1 : 0.8}
            drift={10} active={active} moving={moving} />
        </>
      )}
      {sky === "storm" && <Bolt active={active} />}
    </Animated.View>
  );
}

/** The weather behind the hills. A change of weather crossfades. Decorative. */
export function LandscapeSky({ sky, active, moving }: {
  sky: Sky;
  /** Idle movement: on only while Today is in front. */
  active: boolean;
  /** False under reduced motion. */
  moving: boolean;
}) {
  // The current weather and any that are still fading away.
  const [layers, setLayers] = useState<Sky[]>([sky]);
  if (!layers.includes(sky)) setLayers([...layers, sky]);
  const remove = useCallback((gone: Sky) => setLayers((all) => all.filter((layer) => layer !== gone)), []);
  return layers.filter((layer) => moving || layer === sky).map((layer) => (
    <SkyLayer key={layer} sky={layer} shown={layer === sky} active={active} moving={moving} onGone={remove} />
  ));
}

const styles = StyleSheet.create({
  art: { position: "absolute", top: 0, right: 0, width: ART_WIDTH, height: ART_HEIGHT },
  sun: { position: "absolute", top: 9, right: 39, width: 82, height: 82, alignItems: "center", justifyContent: "center" },
  halo: { position: "absolute", width: 82, height: 82, borderRadius: 41 },
  disc: { width: 54, height: 54, borderRadius: 27 },
});
