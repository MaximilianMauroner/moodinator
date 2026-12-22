import React, { useEffect, useState } from "react";
import { View } from "react-native";
import Animated, { Easing, runOnJS, useAnimatedStyle, useSharedValue, withTiming } from "react-native-reanimated";

import { motion } from "@/constants/motion";
import { useReducedMotion } from "@/hooks/useReducedMotion";

/** Unfolds its content to its natural height, and folds it away before it unmounts. */
export function Reveal({ open, children }: { open: boolean; children: React.ReactNode }) {
  const reducedMotion = useReducedMotion();
  const [mounted, setMounted] = useState(open);
  if (open && !mounted) setMounted(true);
  const progress = useSharedValue(open ? 1 : 0);
  const height = useSharedValue(0);

  useEffect(() => {
    if (reducedMotion) {
      progress.value = open ? 1 : 0;
      return;
    }
    progress.value = withTiming(
      open ? 1 : 0,
      { duration: motion.duration.slow, easing: Easing.out(Easing.cubic) },
      (finished) => {
        "worklet";
        if (finished && !open) runOnJS(setMounted)(false);
      },
    );
  }, [open, progress, reducedMotion]);

  const style = useAnimatedStyle(() => ({
    // Fully open content sizes itself, so it can grow without another animation.
    height: progress.value >= 1 ? "auto" as const : height.value * progress.value,
    opacity: progress.value,
  }));

  if (!open && (!mounted || reducedMotion)) return null;
  return (
    <Animated.View
      style={[{ overflow: "hidden" }, style]}
      pointerEvents={open ? "auto" : "none"}
      accessibilityElementsHidden={!open}
      importantForAccessibility={open ? "auto" : "no-hide-descendants"}
    >
      <View onLayout={(event) => { height.value = event.nativeEvent.layout.height; }}>{children}</View>
    </Animated.View>
  );
}
