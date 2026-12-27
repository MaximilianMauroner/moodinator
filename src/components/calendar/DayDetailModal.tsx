import React from "react";
import { View, Text, Pressable, ScrollView } from "react-native";
import Ionicons from "@expo/vector-icons/Ionicons";
import { format } from "date-fns/format";
import { PrivateModal } from "@/components/ui/PrivateModal";
import { useThemeColors, colors, getThemedColor } from "@/constants/colors";
import { getMoodRatingDisplay } from "@/constants/moodScaleInterpretation";
import { haptics } from "@/lib/haptics";
import { getEntryLocalTimeLabel } from "@/lib/entryTimezone";
import { getEntryContext } from "@/lib/entryContext";
import { getMoodWeatherColor, getMoodWeatherIcon } from "@/constants/moodWeather";
import { typography } from "@/constants/typography";
import type { MoodEntry, MoodScaleSnapshot } from "@db/types";

type DayDetailModalProps = {
  visible: boolean;
  date: Date;
  entries: MoodEntry[];
  onClose: () => void;
  onEditEntry?: (entry: MoodEntry) => void;
  canAddEntry?: boolean;
};

export function DayDetailModal({
  visible,
  date,
  entries,
  onClose,
  onEditEntry,
  canAddEntry = false,
}: DayDetailModalProps) {
  const { isDark, get, getCategoryColors } = useThemeColors();

  const handleClose = () => {
    haptics.tap();
    onClose();
  };

  const handleEditEntry = (entry: MoodEntry) => {
    haptics.tick();
    onEditEntry?.(entry);
  };

  const getMoodData = (mood: number, sourceScale?: MoodScaleSnapshot) => {
    const info = getMoodRatingDisplay(mood, isDark, sourceScale);
    return {
      value: info.value,
      label: info.label,
      textHex: info.colorHex,
      bgHex: info.backgroundHex,
    };
  };

  const moods = entries.map((entry) => getMoodData(entry.mood, entry.moodScale));
  const lightest = moods.reduce<(typeof moods)[number] | null>((best, m) => (best && best.value <= m.value ? best : m), null);
  const heaviest = moods.reduce<(typeof moods)[number] | null>((worst, m) => (worst && worst.value >= m.value ? worst : m), null);
  const entryCount = `${entries.length} ${entries.length === 1 ? "entry" : "entries"}`;
  const summary = !lightest || !heaviest
    ? "No entries"
    : lightest.value === heaviest.value
      ? `${entryCount} · ${lightest.label} ${lightest.value}`
      : `${entryCount} · ${lightest.label} ${lightest.value} to ${heaviest.label} ${heaviest.value}`;

  return (
    <PrivateModal
      visible={visible}
      transparent
      animationType="slide"
      onRequestClose={onClose}
      accessibilityViewIsModal
    >
      <View className="flex-1 justify-end" style={{ backgroundColor: colors.overlay }}>
        <View
          className="rounded-t-3xl max-h-[80%]"
          style={{ backgroundColor: get("background") }}
        >
          {/* Header */}
          <View
            className="px-5 pt-4 pb-4"
            style={{
              borderBottomWidth: 1,
              borderBottomColor: isDark ? "rgba(61, 53, 42, 0.3)" : "rgba(229, 217, 191, 0.5)",
            }}
          >
            {/* Drag handle */}
            <View
              className="w-10 h-1 rounded-full self-center mb-4"
              style={{ backgroundColor: get("border") }}
            />

            <View className="flex-row items-center justify-between">
              <View className="flex-1 min-w-0 mr-3">
                <Text style={[typography.titleMd, { color: get("text"), fontSize: 24, lineHeight: 28 }]}>
                  {format(date, "EEEE, MMM d, yyyy")}
                </Text>
                <Text
                  className="text-sm"
                  style={{ color: get("textMuted"), marginTop: 2 }}
                >
                  {summary}
                </Text>
              </View>
              <Pressable
                onPress={handleClose}
                className="shrink-0 min-h-[44px] min-w-[44px] items-center justify-center p-2 rounded-xl"
                style={{
                  backgroundColor: isDark ? "rgba(42, 37, 32, 0.8)" : "rgba(245, 241, 232, 0.9)",
                }}
                accessibilityRole="button"
                accessibilityLabel="Close"
              >
                <Ionicons name="close" size={24} color={get("text")} />
              </Pressable>
            </View>
          </View>

          {/* Entries list */}
          <ScrollView
            className="px-4 py-4"
            contentContainerStyle={{ paddingBottom: 24 }}
            showsVerticalScrollIndicator={false}
          >
            {entries.length === 0 ? (
              <View className="items-center py-12">
                <View
                  className="w-16 h-16 rounded-2xl items-center justify-center mb-4"
                  style={{ backgroundColor: get("surfaceAlt") }}
                >
                  <Ionicons name="mail-open-outline" size={30} color={get("textMuted")} />
                </View>
                <Text
                  className="text-base font-semibold mb-2"
                  style={{ color: get("text") }}
                >
                  No entries
                </Text>
                <Text
                  className="text-sm text-center"
                  style={{ color: get("textMuted") }}
                >
                  {canAddEntry
                    ? "Long press on this day to add an entry"
                    : "No mood entries for this day"}
                </Text>
              </View>
            ) : (
              <View className="gap-3">
                {entries.map((entry) => {
                  const moodData = getMoodData(entry.mood, entry.moodScale);
                  const context = getEntryContext(entry);
                  return (
                    <Pressable
                      key={entry.id}
                      onPress={onEditEntry ? () => handleEditEntry(entry) : undefined}
                      className="rounded-2xl overflow-hidden"
                      style={{
                        backgroundColor: get("surface"),
                        shadowColor: getThemedColor("shadowSand", isDark),
                        shadowOffset: { width: 0, height: 4 },
                        shadowOpacity: isDark ? 0.25 : 0.08,
                        shadowRadius: 12,
                        elevation: 3,
                      }}
                      accessibilityRole={onEditEntry ? "button" : undefined}
                      accessibilityLabel={`Mood Rating ${moodData.value} of 10, ${moodData.label}, ${getEntryLocalTimeLabel(entry)}`}
                    >
                      <View className="flex-row">
                        <View className="justify-center pl-4">
                          <Ionicons
                            name={getMoodWeatherIcon(moodData.value)}
                            size={30}
                            color={getMoodWeatherColor(moodData.value, isDark)}
                          />
                        </View>

                        <View className="flex-1 p-4">
                          {/* Header row */}
                          <View className="flex-row items-center justify-between mb-2">
                            <Text className="text-base font-semibold" style={{ color: get("text") }}>
                              {moodData.label}{" "}
                              <Text style={{ color: moodData.textHex, fontVariant: ["tabular-nums"] }}>{moodData.value}</Text>
                            </Text>
                            <Text
                              className="text-xs"
                              style={{ color: get("textMuted") }}
                            >
                              {getEntryLocalTimeLabel(entry)}
                            </Text>
                          </View>

                          {/* Note */}
                          {entry.note && (
                            <Text
                              className="text-sm mb-2"
                              style={{ color: get("textSubtle") }}
                              numberOfLines={2}
                            >
                              {entry.note}
                            </Text>
                          )}

                          {/* Emotions & Context */}
                          {(entry.emotions.length > 0 || context.length > 0) && (
                            <View className="flex-row flex-wrap gap-1.5">
                              {entry.emotions.map((emotion) => {
                                const catColors = getCategoryColors(emotion.category);
                                return (
                                  <View
                                    key={emotion.name}
                                    className="px-2 py-0.5 rounded-md"
                                    style={{ backgroundColor: catColors.bg }}
                                  >
                                    <Text
                                      className="text-xs font-medium"
                                      style={{ color: catColors.text }}
                                    >
                                      {emotion.name}
                                    </Text>
                                  </View>
                                );
                              })}
                              {context.map((ctx) => {
                                const ctxColors = getCategoryColors("neutral");
                                return (
                                  <View
                                    key={ctx}
                                    className="px-2 py-0.5 rounded-md"
                                    style={{ backgroundColor: ctxColors.bg }}
                                  >
                                    <Text
                                      className="text-xs font-medium"
                                      style={{ color: ctxColors.text }}
                                    >
                                      #{ctx}
                                    </Text>
                                  </View>
                                );
                              })}
                            </View>
                          )}
                        </View>

                        {onEditEntry && (
                          <View className="justify-center pr-3">
                            <Ionicons
                              name="chevron-forward"
                              size={16}
                              color={get("textMuted")}
                            />
                          </View>
                        )}
                      </View>
                    </Pressable>
                  );
                })}
              </View>
            )}
          </ScrollView>
        </View>
      </View>
    </PrivateModal>
  );
}
