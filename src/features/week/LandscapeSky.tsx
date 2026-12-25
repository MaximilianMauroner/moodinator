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

import { useModalOpen, useNavigatorHidden } from "@/components/ui/PrivateModal";
import { useThemeColors } from "@/constants/colors";
import { motion } from "@/constants/motion";
import { useAppForeground } from "@/hooks/useAppForeground";
import type { Sky } from "./sky";

const ART_WIDTH = 400;
const ART_HEIGHT = 120;
const BACK_CLOUD = "M313 51q4-14 20-14c8-24 39-21 45 0q14-1 20 14Z";
const FRONT_CLOUD = "M235 66q4-19 25-18c9-32 52-31 60 0q21-2 28 18Z";

/**
 * About how long the sky moves after it comes into view or the weather changes.
 * Every moving frame redraws the screen, so an endless sky drains the battery.
 */
const SKY_MOVES_FOR = 27_000;

/** How often a cycle fits into `total`, at least once: Reanimated repeats forever when asked for zero. */
export function wholeCycles(total: number, cycle: number): number {
  return Math.max(1, Math.round(total / cycle));
}

/** `play` starts and ends at `rest`, so the sky comes to a stop without a jump. */
type Movement = { rest: number; play: () => number };

/** Swings from 0 to 1 and back. Whole swings end at 0, where the speed is zero too. */
function swing(duration: number): Movement {
  const swings = wholeCycles(SKY_MOVES_FOR, duration * 2);
  return {
    rest: 0,
    play: () => withRepeat(withTiming(1, { duration, easing: Easing.inOut(Easing.sin) }), swings * 2, true),
  };
}

const HALO = swing(4200);
const DRIFT = swing(7000);

/** Two sets of drops that fall half a beat apart. */
const RAIN = [
  { path: "M251 74l-6 10M276 83l-5 9M334 74l-6 10M369 61l-6 10", delay: 0 },
  { path: "M267 74l-10 17M318 74l-8 14M353 61l-8 14", delay: 0.5 },
] as const;
/** One beat is one fall. */
const BEAT = 1300;
/** Beats each set moves for. The first and last are the half falls out of and into rest. */
const RAIN_BEATS = Math.max(2, wholeCycles(SKY_MOVES_FOR, BEAT));
/** The later set ends half a beat after the first. */
const RAIN_END = RAIN_BEATS + 0.5;

/**
 * Where a drop is in its fall, from 0 to 1, after `beats` of rain. A still drop
 * hangs halfway. The half falls at both ends take a full beat, so their speed
 * meets that of the steady rain.
 */
export function fallAt(beats: number, delay: number): number {
  "worklet";
  const t = beats - delay;
  if (t <= 0 || t >= RAIN_BEATS) return 0.5;
  if (t < 1) return 0.5 + (t * t) / 2;
  const left = RAIN_BEATS - t;
  if (left < 1) return (1 - left * left) / 2;
  return t % 1;
}

/** The bolt glows softly every few seconds. It never flashes. */
const GLOW: Movement = {
  rest: 1,
  play: () => withRepeat(withSequence(
    withDelay(2600, withTiming(0.45, { duration: 700, easing: Easing.inOut(Easing.sin) })),
    withTiming(1, { duration: 500, easing: Easing.out(Easing.cubic) }),
  ), wholeCycles(SKY_MOVES_FOR, 3800)),
};

/**
 * Calls `play` each time the sky becomes active or this weather is shown again,
 * and `stop` when the sky is no longer active. Both must keep their identity.
 */
function usePlayback(active: boolean, shown: boolean, play: () => void, stop: () => void) {
  useEffect(() => {
    if (active && shown) play();
  }, [active, play, shown]);
  // Not tied to `shown`: weather that fades away keeps moving until it is gone.
  useEffect(() => (active ? stop : undefined), [active, stop]);
}

const toRest = { duration: motion.duration.normal };

/** Plays a movement and then rests, with no animation left running. */
function useMovement({ rest, play }: Movement, active: boolean, shown: boolean): SharedValue<number> {
  const value = useSharedValue(rest);
  const start = useCallback(() => {
    // A restart can catch the value on its way, so it goes back to rest first.
    value.value = withSequence(withTiming(rest, toRest), play());
  }, [play, rest, value]);
  const stop = useCallback(() => {
    value.value = withTiming(rest, toRest);
  }, [rest, value]);
  usePlayback(active, shown, start, stop);
  return value;
}

function Art({ children }: { children: React.ReactNode }) {
  return <Svg width={ART_WIDTH} height={ART_HEIGHT} viewBox={`0 0 ${ART_WIDTH} ${ART_HEIGHT}`}>{children}</Svg>;
}

function Sun({ color, haloOpacity, active, shown, moving }: {
  color: string; haloOpacity: number; active: boolean; shown: boolean; moving: boolean;
}) {
  const breath = useMovement(HALO, active, shown);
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

function Cloud({ path, color, opacity, drift, active, shown, moving }: {
  path: string; color: string; opacity: number; drift: number; active: boolean; shown: boolean; moving: boolean;
}) {
  const loop = useMovement(DRIFT, active, shown);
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

function Drops({ path, color, delay, beats, strength }: {
  path: string; color: string; delay: number; beats: SharedValue<number>; strength: SharedValue<number>;
}) {
  const style = useAnimatedStyle(() => {
    const t = 0.5 + (fallAt(beats.value, delay) - 0.5) * strength.value;
    return {
      opacity: t < 0.2 ? t / 0.2 : t > 0.65 ? (1 - t) / 0.35 : 1,
      transform: [{ translateX: 4 - t * 8 }, { translateY: t * 16 - 8 }],
    };
  });
  return (
    <Animated.View style={[styles.art, style]}>
      <Art><Path d={path} stroke={color} strokeWidth={3} strokeLinecap="round" fill="none" /></Art>
    </Animated.View>
  );
}

/** Both sets of drops read one clock, so a slow frame cannot push them out of step. */
function Rain({ color, active, shown }: { color: string; active: boolean; shown: boolean }) {
  const beats = useSharedValue(0);
  /** 0 holds the drops at rest wherever the clock is. */
  const strength = useSharedValue(0);
  // The clock stops at once, so no drop starts a new fall on its way to rest, and
  // is set back only when all drops are at rest, where that does not show.
  const start = useCallback(() => {
    cancelAnimation(beats);
    strength.value = withTiming(0, toRest, (finished) => {
      "worklet";
      if (!finished) return;
      beats.value = 0;
      beats.value = withTiming(RAIN_END, { duration: RAIN_END * BEAT, easing: Easing.linear });
      strength.value = 1;
    });
  }, [beats, strength]);
  const stop = useCallback(() => {
    cancelAnimation(beats);
    strength.value = withTiming(0, toRest, (finished) => {
      "worklet";
      if (finished) beats.value = 0;
    });
  }, [beats, strength]);
  usePlayback(active, shown, start, stop);
  return <>{RAIN.map(({ path, delay }) => (
    <Drops key={path} path={path} color={color} delay={delay} beats={beats} strength={strength} />
  ))}</>;
}

function Bolt({ active, shown }: { active: boolean; shown: boolean }) {
  const glow = useMovement(GLOW, active, shown);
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
        <Sun color={sun} haloOpacity={isDark ? 0.12 : 0.48} active={active} shown={shown} moving={moving} />
      )}
      {!quiet && sky !== "sunny" && (
        <>
          <Cloud path={BACK_CLOUD} color={cloud} opacity={0.35} drift={-8} active={active} shown={shown} moving={moving} />
          {wet && <Rain color={cloud} active={active} shown={shown} />}
          <Cloud path={FRONT_CLOUD} color={wet || isDark ? cloud : get("surface")} opacity={wet || !isDark ? 1 : 0.8}
            drift={10} active={active} shown={shown} moving={moving} />
        </>
      )}
      {sky === "storm" && <Bolt active={active} shown={shown} />}
    </Animated.View>
  );
}

/** The weather behind the hills. It crossfades on a change, moves for a while, then rests. Decorative. */
export function LandscapeSky({ sky, active, moving }: {
  sky: Sky;
  /** On while Today has focus and motion is allowed. App Lock, modals and the background are handled here. */
  active: boolean;
  /** False under reduced motion. */
  moving: boolean;
}) {
  const foreground = useAppForeground();
  const locked = useNavigatorHidden();
  const covered = useModalOpen();
  const inFront = active && foreground && !locked && !covered;
  // The current weather and any that are still fading away.
  const [layers, setLayers] = useState<Sky[]>([sky]);
  if (!layers.includes(sky)) setLayers([...layers, sky]);
  const remove = useCallback((gone: Sky) => setLayers((all) => all.filter((layer) => layer !== gone)), []);
  return layers.filter((layer) => moving || layer === sky).map((layer) => (
    <SkyLayer key={layer} sky={layer} shown={layer === sky} active={inFront} moving={moving} onGone={remove} />
  ));
}

const styles = StyleSheet.create({
  art: { position: "absolute", top: 0, right: 0, width: ART_WIDTH, height: ART_HEIGHT },
  sun: { position: "absolute", top: 9, right: 39, width: 82, height: 82, alignItems: "center", justifyContent: "center" },
  halo: { position: "absolute", width: 82, height: 82, borderRadius: 41 },
  disc: { width: 54, height: 54, borderRadius: 27 },
});
