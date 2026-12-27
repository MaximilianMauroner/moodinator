import React, { useRef, useState } from "react";
import {
  Pressable,
  Text,
  ActivityIndicator,
  View,
  ScrollView,
  useWindowDimensions,
} from "react-native";
import Animated, {
  useSharedValue,
  useAnimatedStyle,
  withTiming,
  withSpring,
  Easing,
} from "react-native-reanimated";
import Ionicons from "@expo/vector-icons/Ionicons";
import { PrivateModal } from "@/components/ui/PrivateModal";
import { useThemeColors, colors } from "@/constants/colors";
import { haptics } from "@/lib/haptics";
import { moodService } from "@/services/moodService";
import { getMoodRatingDisplay } from "@/constants/moodScaleInterpretation";
import type { MoodEntry, MoodScaleSnapshot } from "@db/types";

interface SameAsYesterdayButtonProps {
  onCopy: (entry: MoodEntry) => void;
  excludeEntryId?: number;
  disabled?: boolean;
  /**
   * Changes when the form opens, closes, or saves. An entry still loading then
   * belongs to the earlier form and is dropped.
   */
  formVersion?: React.RefObject<number>;
}

// Get readable time ago string
/** A text button: no fill, border, or shadow, so it does not compete with the step title. */
const QUIET_BUTTON = "flex-row items-center justify-center px-2 rounded-xl active:opacity-70";

const getTimeAgo = (timestamp: number | null): string => {
  if (!timestamp) return "";

  const now = Date.now();
  const diffMs = now - timestamp;
  const diffMins = Math.floor(diffMs / 60000);
  const diffHours = Math.floor(diffMs / 3600000);
  const diffDays = Math.floor(diffMs / 86400000);

  if (diffMins < 1) return "just now";
  if (diffMins < 60) return `${diffMins}m ago`;
  if (diffHours < 24) return `${diffHours}h ago`;
  if (diffDays === 1) return "yesterday";
  if (diffDays < 7) return `${diffDays}d ago`;

  const date = new Date(timestamp);
  return date.toLocaleDateString("en-US", { month: "short", day: "numeric" });
};

export const SameAsYesterdayButton: React.FC<SameAsYesterdayButtonProps> = ({
  onCopy,
  excludeEntryId,
  disabled = false,
  formVersion,
}) => {
  const { isDark, get } = useThemeColors();
  const linkColor = isDark ? get("primary") : colors.positive.textDark.light;
  const { width: windowWidth } = useWindowDimensions();
  const [loading, setLoading] = useState(false);
  const [noEntry, setNoEntry] = useState(false);
  const [readError, setReadError] = useState(false);
  const [previewEntry, setPreviewEntry] = useState<MoodEntry | null>(null);
  const [showPreview, setShowPreview] = useState(false);
  const longPressTriggeredRef = useRef(false);
  /** Set at once, so a second tap before the button renders as disabled does nothing. */
  const loadingRef = useRef(false);

  // Reanimated shared values for preview modal
  const overlayOpacity = useSharedValue(0);
  const cardScale = useSharedValue(0.92);
  const cardOpacity = useSharedValue(0);

  const overlayAnimatedStyle = useAnimatedStyle(() => ({
    flex: 1,
    justifyContent: "center",
    alignItems: "center",
    backgroundColor: "rgba(0,0,0,0.5)",
    opacity: overlayOpacity.value,
  }));

  const cardAnimatedStyle = useAnimatedStyle(
    () => ({
      width: windowWidth - 48,
      maxWidth: 360,
      opacity: cardOpacity.value,
      transform: [{ scale: cardScale.value }],
    }),
    [windowWidth]
  );

  const fetchLastEntry = async (): Promise<MoodEntry | null> => moodService.getLastEntry(excludeEntryId);

  const showNoPreviousEntry = () => {
    setNoEntry(true);
    haptics.reject();
    setTimeout(() => {
      setNoEntry(false);
      longPressTriggeredRef.current = false;
    }, 3000);
  };

  const handlePress = async () => {
    if (longPressTriggeredRef.current) {
      longPressTriggeredRef.current = false;
      return;
    }

    if (loadingRef.current) return;
    loadingRef.current = true;
    const version = formVersion?.current;
    setLoading(true);
    setNoEntry(false);
    setReadError(false);

    try {
      const lastEntry = await fetchLastEntry();
      if (formVersion?.current !== version) return;

      if (lastEntry) {
        onCopy(lastEntry);
        haptics.commit();
      } else {
        showNoPreviousEntry();
      }
    } catch {
      setReadError(true);
      haptics.reject();
    } finally {
      loadingRef.current = false;
      setLoading(false);
    }
  };

  const handleLongPress = async () => {
    if (loadingRef.current) return;
    loadingRef.current = true;
    longPressTriggeredRef.current = true;
    haptics.tap();
    const version = formVersion?.current;
    setLoading(true);
    setNoEntry(false);
    setReadError(false);

    try {
      const lastEntry = await fetchLastEntry();
      if (formVersion?.current !== version) {
        longPressTriggeredRef.current = false;
        return;
      }

      if (lastEntry) {
        setPreviewEntry(lastEntry);
        setShowPreview(true);
        overlayOpacity.value = withTiming(1, { duration: 200, easing: Easing.out(Easing.cubic) });
        cardScale.value = withSpring(1, { damping: 18, stiffness: 300 });
        cardOpacity.value = withTiming(1, { duration: 220, easing: Easing.out(Easing.cubic) });
      } else {
        showNoPreviousEntry();
      }
    } catch {
      setReadError(true);
      haptics.reject();
    } finally {
      loadingRef.current = false;
      setLoading(false);
    }
  };

  const handleRetry = () => {
    longPressTriggeredRef.current = false;
    void handlePress();
  };

  const handleClosePreview = () => {
    longPressTriggeredRef.current = false;
    overlayOpacity.value = withTiming(0, { duration: 160, easing: Easing.in(Easing.cubic) });
    cardScale.value = withTiming(0.93, { duration: 150, easing: Easing.in(Easing.cubic) });
    cardOpacity.value = withTiming(0, { duration: 150, easing: Easing.in(Easing.cubic) });
    setTimeout(() => {
      setShowPreview(false);
      setPreviewEntry(null);
      // Reset for next open
      cardScale.value = 0.92;
    }, 170);
  };

  const handleUseEntry = () => {
    if (previewEntry) {
      haptics.commit();
      onCopy(previewEntry);
      handleClosePreview();
    }
  };

  const getMoodData = (
    moodValue: number,
    sourceScale?: MoodScaleSnapshot
  ) => {
    return getMoodRatingDisplay(moodValue, isDark, sourceScale);
  };

  if (readError) {
    return (
      <Pressable
        onPress={handleRetry}
        disabled={disabled || loading}
        className={QUIET_BUTTON}
        style={{ minHeight: 48, maxWidth: "100%", opacity: disabled || loading ? 0.6 : 1 }}
        accessibilityRole="button"
        accessibilityLabel="Retry copying last entry"
        accessibilityHint="The previous entry could not be loaded. Tap to try again."
        accessibilityState={{ disabled: disabled || loading }}
      >
        <Ionicons
          name="refresh-outline"
          size={16}
          color={get("textMuted")}
          style={{ marginRight: 6 }}
        />
        <Text
          className="text-sm font-medium"
          style={{ color: get("textMuted"), flexShrink: 1 }}
        >
          Could not load last entry · Retry
        </Text>
      </Pressable>
    );
  }

  if (noEntry) {
    return (
      <Pressable
        disabled
        className={QUIET_BUTTON}
        style={{ minHeight: 48, maxWidth: "100%", opacity: 0.6 }}
        accessibilityRole="button"
        accessibilityLabel="Copy last entry"
        accessibilityHint="No previous entry is available"
        accessibilityState={{ disabled: true }}
      >
        <Ionicons
          name="document-outline"
          size={16}
          color={get("textMuted")}
          style={{ marginRight: 6 }}
        />
        <Text
          className="text-sm font-medium"
          style={{ color: get("textMuted"), flexShrink: 1 }}
        >
          No previous entry
        </Text>
      </Pressable>
    );
  }

  return (
    <>
      <Pressable
        onPress={handlePress}
        onLongPress={handleLongPress}
        delayLongPress={400}
        disabled={disabled || loading}
        className={QUIET_BUTTON}
        style={{ minHeight: 48, maxWidth: "100%", opacity: disabled || loading ? 0.6 : 1 }}
        accessibilityRole="button"
        accessibilityLabel="Copy last entry"
        accessibilityHint="Tap to copy the previous entry into this draft. Long press to preview it."
        accessibilityState={{ disabled: disabled || loading, busy: loading }}
      >
        <View style={{ width: 20, height: 20, marginRight: 6, alignItems: "center", justifyContent: "center" }}>
          {loading ? (
            <ActivityIndicator size="small" color={get("primary")} />
          ) : (
            <Ionicons name="copy-outline" size={16} color={linkColor} />
          )}
        </View>
        <Text className="text-sm font-semibold" style={{ color: linkColor, flexShrink: 1 }}>
          Copy last entry
        </Text>
      </Pressable>

      {/* Preview Modal */}
      <PrivateModal
        visible={showPreview}
        transparent
        animationType="none"
        onRequestClose={handleClosePreview}
      >
        <Animated.View style={overlayAnimatedStyle}>
          <Pressable
            style={{ flex: 1, width: "100%", justifyContent: "center", alignItems: "center" }}
            onPress={handleClosePreview}
          >
          <Animated.View style={cardAnimatedStyle}>
            <Pressable
              className="rounded-2xl overflow-hidden"
              style={{
                backgroundColor: get("background"),
                shadowColor: "#000",
                shadowOffset: { width: 0, height: 8 },
                shadowOpacity: 0.3,
                shadowRadius: 20,
                elevation: 10,
              }}
              onPress={(e) => e.stopPropagation()}
            >
              {previewEntry && (
                <>
                  {/* Header with mood indicator */}
                  <View
                    className="p-4"
                    style={{
                      backgroundColor: getMoodData(previewEntry.mood, previewEntry.moodScale).backgroundHex,
                      borderBottomWidth: 1,
                      borderBottomColor: isDark ? "rgba(61, 53, 42, 0.3)" : "rgba(229, 217, 191, 0.5)",
                    }}
                  >
                    <View className="flex-row items-center justify-between">
                      <View className="flex-row items-center">
                        <View
                          className="w-12 h-12 rounded-xl items-center justify-center mr-3"
                          style={{
                            backgroundColor: isDark ? "rgba(0,0,0,0.15)" : "rgba(255,255,255,0.6)",
                          }}
                        >
                          <Text
                            className="text-2xl font-bold"
                            style={{
                              color: getMoodData(previewEntry.mood, previewEntry.moodScale).colorHex,
                            }}
                          >
                            {getMoodData(previewEntry.mood, previewEntry.moodScale).value}
                          </Text>
                        </View>
                        <View>
                          <Text
                            className="text-lg font-bold"
                            style={{
                              color: getMoodData(previewEntry.mood, previewEntry.moodScale).colorHex,
                            }}
                          >
                            {getMoodData(previewEntry.mood, previewEntry.moodScale).label}
                          </Text>
                          <Text
                            className="text-xs"
                            style={{
                              color: getMoodData(previewEntry.mood, previewEntry.moodScale).colorHex,
                              opacity: 0.7,
                            }}
                          >
                            {getTimeAgo(previewEntry.timestamp)}
                          </Text>
                        </View>
                      </View>
                      <Pressable
                        onPress={handleClosePreview}
                        className="w-8 h-8 rounded-full items-center justify-center"
                        style={{ backgroundColor: isDark ? "rgba(0,0,0,0.2)" : "rgba(255,255,255,0.5)" }}
                        accessibilityRole="button"
                        accessibilityLabel="Close preview"
                      >
                        <Ionicons
                          name="close"
                          size={18}
                          color={getMoodData(previewEntry.mood, previewEntry.moodScale).colorHex}
                        />
                      </Pressable>
                    </View>
                  </View>

                  {/* Content */}
                  <ScrollView
                    className="p-4"
                    style={{ maxHeight: 280 }}
                    showsVerticalScrollIndicator={false}
                  >
                    {/* Emotions */}
                    {previewEntry.emotions.length > 0 && (
                      <View className="mb-4">
                        <Text
                          className="text-xs font-semibold mb-2 uppercase tracking-wider"
                          style={{ color: get("textMuted") }}
                        >
                          Emotions
                        </Text>
                        <View className="flex-row flex-wrap gap-1.5">
                          {previewEntry.emotions.map((emotion) => (
                            <View
                              key={emotion.name}
                              className="px-2.5 py-1.5 rounded-lg"
                              style={{
                                backgroundColor: emotion.category === "positive"
                                  ? (isDark ? colors.positive.bg.dark : colors.positive.bg.light)
                                  : emotion.category === "negative"
                                    ? (isDark ? colors.negative.bg.dark : colors.negative.bg.light)
                                    : (isDark ? colors.neutral.bg.dark : colors.neutral.bg.light),
                              }}
                            >
                              <Text
                                className="text-xs font-medium"
                                style={{
                                  color: emotion.category === "positive"
                                    ? (isDark ? colors.positive.text.dark : colors.positive.text.light)
                                    : emotion.category === "negative"
                                      ? (isDark ? colors.negative.text.dark : colors.negative.text.light)
                                      : (isDark ? colors.neutral.text.dark : colors.neutral.text.light),
                                }}
                              >
                                {emotion.name}
                              </Text>
                            </View>
                          ))}
                        </View>
                      </View>
                    )}

                    {/* Context Tags */}
                    {previewEntry.contextTags.length > 0 && (
                      <View className="mb-4">
                        <Text
                          className="text-xs font-semibold mb-2 uppercase tracking-wider"
                          style={{ color: get("textMuted") }}
                        >
                          Context
                        </Text>
                        <View className="flex-row flex-wrap gap-1.5">
                          {previewEntry.contextTags.map((tag) => (
                            <View
                              key={tag}
                              className="px-2.5 py-1.5 rounded-lg"
                              style={{
                                backgroundColor: isDark ? colors.dusk.bg.dark : colors.dusk.bg.light,
                              }}
                            >
                              <Text
                                className="text-xs font-medium"
                                style={{ color: isDark ? colors.dusk.text.dark : colors.dusk.text.light }}
                              >
                                {tag}
                              </Text>
                            </View>
                          ))}
                        </View>
                      </View>
                    )}

                    {/* Energy */}
                    {previewEntry.energy !== null && (
                      <View className="mb-4">
                        <Text
                          className="text-xs font-semibold mb-2 uppercase tracking-wider"
                          style={{ color: get("textMuted") }}
                        >
                          Energy
                        </Text>
                        <View className="flex-row items-center">
                          <Ionicons
                            name="flash"
                            size={14}
                            color={isDark ? colors.sand.text.dark : colors.sand.text.light}
                          />
                          <Text
                            className="text-sm font-semibold ml-1.5"
                            style={{ color: isDark ? colors.sand.text.dark : colors.sand.text.light }}
                          >
                            {previewEntry.energy}/10
                          </Text>
                        </View>
                      </View>
                    )}

                    {/* Note */}
                    {previewEntry.note && (
                      <View className="mb-2">
                        <Text
                          className="text-xs font-semibold mb-2 uppercase tracking-wider"
                          style={{ color: get("textMuted") }}
                        >
                          Note
                        </Text>
                        <Text
                          className="text-sm"
                          style={{ color: get("text"), lineHeight: 20 }}
                          numberOfLines={4}
                        >
                          {previewEntry.note}
                        </Text>
                      </View>
                    )}

                  </ScrollView>

                  {/* Footer actions */}
                  <View
                    className="flex-row p-4 gap-3"
                    style={{
                      borderTopWidth: 1,
                      borderTopColor: isDark ? "rgba(61, 53, 42, 0.3)" : "rgba(229, 217, 191, 0.5)",
                    }}
                  >
                    <Pressable
                      onPress={handleClosePreview}
                      className="flex-1 py-3 rounded-xl items-center"
                      style={{
                        backgroundColor: isDark ? "rgba(42, 37, 32, 0.8)" : "rgba(245, 241, 232, 0.9)",
                        borderWidth: 1,
                        borderColor: isDark ? "rgba(61, 53, 42, 0.5)" : "rgba(229, 217, 191, 0.6)",
                      }}
                      accessibilityRole="button"
                      accessibilityLabel="Cancel preview"
                    >
                      <Text
                        className="text-sm font-semibold"
                        style={{ color: get("textMuted") }}
                      >
                        Cancel
                      </Text>
                    </Pressable>
                    <Pressable
                      onPress={handleUseEntry}
                      className="flex-1 py-3 rounded-xl items-center flex-row justify-center"
                      style={{
                        backgroundColor: get("primary"),
                        shadowColor: isDark ? "#000" : colors.primary.light,
                        shadowOffset: { width: 0, height: 2 },
                        shadowOpacity: 0.2,
                        shadowRadius: 4,
                        elevation: 3,
                      }}
                      accessibilityRole="button"
                      accessibilityLabel="Use this entry"
                      accessibilityHint="Copy this entry into the current draft"
                    >
                      <Ionicons name="copy" size={14} color={get("onPrimary")} style={{ marginRight: 6 }} />
                      <Text className="text-sm font-semibold" style={{ color: get("onPrimary") }}>
                        Use This
                      </Text>
                    </Pressable>
                  </View>
                </>
              )}
            </Pressable>
          </Animated.View>
          </Pressable>
        </Animated.View>
      </PrivateModal>
    </>
  );
};
