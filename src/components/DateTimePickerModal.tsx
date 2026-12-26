import React, { useState, useMemo, useRef } from "react";
import { View, Text, Pressable, Platform, ScrollView, useWindowDimensions } from "react-native";
import type { DateTimePickerEvent } from "@react-native-community/datetimepicker";
import Ionicons from "@expo/vector-icons/Ionicons";
import { MoodEntry } from "@db/types";
import { SafeAreaView } from "react-native-safe-area-context";
import { PrivateModal } from "@/components/ui/PrivateModal";
import { PrivateDateTimePicker } from "@/components/ui/PrivateDateTimePicker";
import { getMoodRatingDisplay } from "@/constants/moodScaleInterpretation";
import { useThemeColors, colors, getThemedColor } from "@/constants/colors";
import { haptics } from "@/lib/haptics";
import { useModalAlert } from "@/components/ui/AppAlert";
import { commitThenRunPostCommitEffects } from "@/lib/moodEntryPersistence";
import {
  getEntryLocalDateParts,
  getTimestampFromEntryLocalDateParts,
  type EntryLocalDateParts,
} from "@/lib/entryTimezone";
import { getEntryContext } from "@/lib/entryContext";

interface Props {
  visible: boolean;
  mood: MoodEntry | null;
  onClose: () => void;
  onSave: (
    moodId: number,
    newTimestamp: number,
    utcOffsetMinutes?: number | null,
  ) => Promise<void> | void;
  onEdit?: (mood: MoodEntry) => void;
  onDelete?: (mood: MoodEntry) => void;
}

function getPickerDate(parts: EntryLocalDateParts, recordedOffset = false): Date {
  // A UTC surrogate keeps recorded wall times out of the device's DST gaps.
  if (recordedOffset) {
    return new Date(getTimestampFromEntryLocalDateParts(parts, 0));
  }

  const date = new Date(0);
  date.setFullYear(parts.year, parts.month, parts.day);
  date.setHours(parts.hour, parts.minute, parts.second, parts.millisecond);
  return date;
}

function getPickerDateParts(date: Date, recordedOffset: boolean): EntryLocalDateParts {
  if (recordedOffset) {
    return {
      year: date.getUTCFullYear(),
      month: date.getUTCMonth(),
      day: date.getUTCDate(),
      hour: date.getUTCHours(),
      minute: date.getUTCMinutes(),
      second: date.getUTCSeconds(),
      millisecond: date.getUTCMilliseconds(),
    };
  }

  return {
    year: date.getFullYear(),
    month: date.getMonth(),
    day: date.getDate(),
    hour: date.getHours(),
    minute: date.getMinutes(),
    second: date.getSeconds(),
    millisecond: date.getMilliseconds(),
  };
}

function sameWallClock(
  left: EntryLocalDateParts,
  right: EntryLocalDateParts,
): boolean {
  return (
    left.year === right.year &&
    left.month === right.month &&
    left.day === right.day &&
    left.hour === right.hour &&
    left.minute === right.minute &&
    left.second === right.second &&
    left.millisecond === right.millisecond
  );
}

function getRecordedOffset(mood: MoodEntry): number | undefined {
  const offset = mood.utcOffsetMinutes;
  return typeof offset === "number" && Number.isInteger(offset) && Math.abs(offset) <= 840
    ? offset
    : undefined;
}

function getEditableDate(
  mood: MoodEntry,
  wallClockParts: EntryLocalDateParts,
): { timestamp: number; utcOffsetMinutes: number } {
  const offset = getRecordedOffset(mood);
  if (offset !== undefined) {
    return {
      timestamp: getTimestampFromEntryLocalDateParts(wallClockParts, offset),
      utcOffsetMinutes: offset,
    };
  }

  const deviceDate = getPickerDate(wallClockParts);
  return {
    timestamp: deviceDate.getTime(),
    utcOffsetMinutes: deviceDate.getTimezoneOffset(),
  };
}

export const DateTimePickerModal: React.FC<Props> = ({
  visible,
  mood,
  onClose,
  onSave,
  onEdit,
  onDelete,
}) => {
  const { isDark, get, getCategoryColors } = useThemeColors();
  const { alert, alertView, hasAlert, onRequestClose: alertBack } = useModalAlert(visible);
  // Scale with the system font size so large text puts date and time on separate rows.
  const pickerBasis = 120 * useWindowDimensions().fontScale;
  const recordedOffset = mood ? getRecordedOffset(mood) !== undefined : false;
  const [selectedDate, setSelectedDate] = useState<Date | null>(null);
  const [wallClockParts, setWallClockParts] = useState<EntryLocalDateParts | null>(null);
  const [showDatePicker, setShowDatePicker] = useState(false);
  const [showTimePicker, setShowTimePicker] = useState(false);
  const [saving, setSaving] = useState(false);
  const [saveConsumed, setSaveConsumed] = useState(false);
  const saveStateRef = useRef<"idle" | "saving" | "committed">("idle");
  const dateModalSessionRef = useRef<{ active: boolean; moodId: number | null }>({
    active: false,
    moodId: null,
  });

  React.useEffect(() => {
    if (!visible) {
      dateModalSessionRef.current = { active: false, moodId: null };
      return;
    }

    if (!mood) return;

    const session = dateModalSessionRef.current;
    if (session.active && session.moodId === mood.id) return;

    dateModalSessionRef.current = { active: true, moodId: mood.id };
    saveStateRef.current = "idle";
    setSaveConsumed(false);
    setSaving(false);
    setShowDatePicker(false);
    setShowTimePicker(false);

    const parts = getEntryLocalDateParts(mood);
    setWallClockParts(parts);
    setSelectedDate(parts ? getPickerDate(parts, recordedOffset) : null);
  }, [mood, visible, recordedOffset]);

  const moodData = useMemo(() => {
    if (!mood) return null;
    const moodInfo = getMoodRatingDisplay(mood.mood, isDark, mood.moodScale);
    return {
      value: moodInfo.value,
      color: moodInfo.color,
      textHex: moodInfo.colorHex,
      label: moodInfo.label,
      bgHex: moodInfo.backgroundHex,
    };
  }, [mood, isDark]);

  const sortedEmotions = useMemo(() => {
    return mood?.emotions
      ? [...mood.emotions].sort((a, b) => a.name.localeCompare(b.name))
      : [];
  }, [mood?.emotions]);

  const handleDateChange = (event: DateTimePickerEvent, date?: Date) => {
    if (saving) return;
    if (Platform.OS === "android") {
      setShowDatePicker(false);
    }
    if (event.type === "set" && date) {
      const selected = getPickerDateParts(date, recordedOffset);
      const current = wallClockParts ?? selected;
      const next = {
        ...current,
        year: selected.year,
        month: selected.month,
        day: selected.day,
      };
      setWallClockParts(next);
      setSelectedDate(getPickerDate(next, recordedOffset));
    }
  };

  const handleTimeChange = (event: DateTimePickerEvent, time?: Date) => {
    if (saving) return;
    if (Platform.OS === "android") {
      setShowTimePicker(false);
    }
    if (event.type === "set" && time) {
      const selected = getPickerDateParts(time, recordedOffset);
      const current = wallClockParts ?? selected;
      const next = {
        ...current,
        hour: selected.hour,
        minute: selected.minute,
        second: current.second,
        millisecond: current.millisecond,
      };
      setWallClockParts(next);
      setSelectedDate(getPickerDate(next, recordedOffset));
    }
  };

  const handleSave = async () => {
    if (!mood || saving || saveStateRef.current !== "idle") return;
    if (!wallClockParts) {
      alert("Date and time needed", "Choose a date and time before saving this entry.");
      return;
    }

    const originalParts = getEntryLocalDateParts(mood);
    const hasChanged = !originalParts || !sameWallClock(wallClockParts, originalParts);
    if (!hasChanged) return;

    const { timestamp: newTimestamp, utcOffsetMinutes: newOffset } =
      getEditableDate(mood, wallClockParts);

    saveStateRef.current = "saving";
    try {
      setSaving(true);
      setShowDatePicker(false);
      setShowTimePicker(false);
      await commitThenRunPostCommitEffects(
        async () => {
          await onSave(mood.id, newTimestamp, newOffset);
        },
        [() => haptics.commit(), onClose],
      );
      saveStateRef.current = "committed";
      setSaveConsumed(true);
    } catch {
      saveStateRef.current = "idle";
      haptics.reject();
      alert("Error", "Could not update this entry's date and time.");
    } finally {
      setSaving(false);
    }
  };

  const handleCancel = () => {
    if (saving) return;
    haptics.tap();
    onClose();
  };

  if (!visible || !mood || !moodData) return null;

  const originalParts = getEntryLocalDateParts(mood);
  const hasChanged = Boolean(
    wallClockParts && (!originalParts || !sameWallClock(wallClockParts, originalParts)),
  );
  const canSave = hasChanged && !saving && !saveConsumed;
  const context = getEntryContext(mood);
  const hasDetails = Boolean(mood.note) || sortedEmotions.length > 0 || context.length > 0;

  return (
    <SafeAreaView>
      <PrivateModal
        transparent
        visible={visible}
        animationType="fade"
        onRequestClose={
          alertBack ??
          (() => {
            if (!saving) onClose();
          })
        }
      >
        <View
          className="flex-1 justify-center items-center px-4"
          style={{ backgroundColor: colors.overlay }}
        >
          <View
            accessibilityElementsHidden={hasAlert}
            importantForAccessibility={hasAlert ? "no-hide-descendants" : "auto"}
            className="rounded-3xl w-full max-w-sm overflow-hidden"
            style={{
              maxHeight: "90%",
              backgroundColor: get("surface"),
              shadowColor: isDark ? "#000" : colors.sand.text.light,
              shadowOffset: { width: 0, height: 8 },
              shadowOpacity: isDark ? 0.4 : 0.15,
              shadowRadius: 24,
              elevation: 10,
            }}
          >
            {/* Header with mood accent */}
            <View
              className="px-5 pt-5 pb-4"
              style={{ backgroundColor: moodData.bgHex }}
            >
              <View className="flex-row items-center justify-between mb-3">
                <Text
                  className="text-lg font-bold"
                  style={{ color: get("text") }}
                >
                  Entry Details
                </Text>
                <View className="flex-row items-center">
                  <Pressable
                    onPress={handleCancel}
                    disabled={saving}
                    className="h-[48px] w-[48px] items-center justify-center rounded-full"
                    accessibilityRole="button"
                    accessibilityLabel="Close entry details"
                    accessibilityState={{ disabled: saving }}
                  >
                    <Ionicons
                      name="close-circle"
                      size={24}
                      color={get("textMuted")}
                    />
                  </Pressable>
                </View>
              </View>

              {/* Mood pill */}
              <View className="flex-row items-center">
                <View
                  className="flex-row items-center px-4 py-2 rounded-xl mr-3"
                  style={{
                    backgroundColor: isDark
                      ? "rgba(0,0,0,0.2)"
                      : "rgba(255,255,255,0.7)",
                  }}
                >
                  <Text
                    className="text-2xl font-bold mr-2"
                    style={{ color: moodData.textHex, fontVariant: ["tabular-nums"] }}
                  >
                    {moodData.value}
                  </Text>
                  <Text
                    className="text-base font-semibold"
                    style={{ color: moodData.textHex }}
                  >
                    {moodData.label}
                  </Text>
                </View>

                {/* Energy badge */}
                {typeof mood.energy === "number" && (
                  <View
                    className="px-3 py-2 rounded-xl"
                    style={{
                      backgroundColor: isDark
                        ? "rgba(0,0,0,0.2)"
                        : "rgba(255,255,255,0.7)",
                    }}
                  >
                    <Text
                      className="text-xs font-semibold"
                      style={{ color: isDark ? colors.sand.text.dark : colors.sand.text.light }}
                    >
                      Energy {mood.energy}/10
                    </Text>
                  </View>
                )}
              </View>
            </View>

            <ScrollView
              className="px-5"
              style={{ flexGrow: 0, flexShrink: 1 }}
              showsVerticalScrollIndicator={false}
            >
              {/* Note */}
              {mood.note && (
                <View className="mt-4">
                  <View
                    className="rounded-xl p-3"
                    style={{ backgroundColor: get("surfaceAlt") }}
                  >
                    <Text
                      className="text-sm leading-5"
                      style={{ color: get("text") }}
                    >
                      {mood.note}
                    </Text>
                  </View>
                </View>
              )}

              {/* Emotions */}
              {sortedEmotions.length > 0 && (
                <View className="mt-4">
                  <View className="flex-row items-center mb-2">
                    <Ionicons
                      name="heart"
                      size={14}
                      color={get("textMuted")}
                    />
                    <Text
                      className="text-xs font-medium ml-1.5"
                      style={{ color: get("textMuted") }}
                    >
                      Emotions
                    </Text>
                  </View>
                  <View className="flex-row flex-wrap gap-2">
                    {sortedEmotions.map((emotion) => {
                      const catColors = getCategoryColors(emotion.category);
                      return (
                        <View
                          key={emotion.name}
                          className="px-2.5 py-1.5 rounded-lg"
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
                  </View>
                </View>
              )}

              {/* Context Tags */}
              {context.length > 0 && (
                <View className="mt-4">
                  <View className="flex-row items-center mb-2">
                    <Ionicons
                      name="pricetag"
                      size={14}
                      color={get("textMuted")}
                    />
                    <Text
                      className="text-xs font-medium ml-1.5"
                      style={{ color: get("textMuted") }}
                    >
                      Context
                    </Text>
                  </View>
                  <View className="flex-row flex-wrap gap-2">
                    {context.map((ctx) => {
                      const ctxColors = getCategoryColors("neutral");
                      return (
                        <View
                          key={ctx}
                          className="px-2.5 py-1.5 rounded-lg"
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
                </View>
              )}

              {hasDetails ? (
                <View
                  className="h-px my-5"
                  style={{ backgroundColor: get("border") }}
                />
              ) : null}

              {/* Date & Time Section */}
              <View className={hasDetails ? "mb-4" : "mt-5 mb-4"}>
                <View className="flex-row items-center mb-3">
                  <Ionicons
                    name="calendar"
                    size={14}
                    color={get("textMuted")}
                  />
                  <Text
                    className="text-xs font-medium ml-1.5"
                    style={{ color: get("textMuted") }}
                  >
                    Date & Time
                  </Text>
                  {hasChanged && (
                    <View
                      className="ml-2 px-2 py-0.5 rounded-full"
                      style={{ backgroundColor: isDark ? colors.primaryBg.dark : colors.primaryBg.light }}
                    >
                      <Text
                        className="text-xs font-semibold"
                        style={{ color: isDark ? colors.primary.dark : colors.positive.textDark.light }}
                      >
                        Modified
                      </Text>
                    </View>
                  )}
                </View>

                <View className="flex-row flex-wrap gap-3">
                  {/* Date picker button */}
                  <Pressable
                    onPress={() => setShowDatePicker(true)}
                    disabled={saving}
                    className="grow shrink max-w-full min-w-0 flex-row items-center p-3 rounded-xl"
                    style={{
                      flexBasis: pickerBasis,
                      backgroundColor: get("surfaceAlt"),
                      borderWidth: 1.5,
                      borderColor: get("border"),
                    }}
                    accessibilityRole="button"
                    accessibilityLabel="Change entry date"
                    accessibilityState={{ disabled: saving }}
                  >
                    <Ionicons
                      name="calendar-outline"
                      size={18}
                      color={isDark ? colors.sand.text.dark : colors.sand.text.light}
                    />
                    <Text
                      className="text-sm font-medium ml-2 flex-1"
                      style={{ color: get("text") }}
                      numberOfLines={1}
                    >
                      {selectedDate
                        ? selectedDate.toLocaleDateString([], {
                            timeZone: recordedOffset ? "UTC" : undefined,
                            month: "short",
                            day: "numeric",
                            year: "numeric",
                          })
                        : "Unknown date"}
                    </Text>
                    <Ionicons
                      name="chevron-down"
                      size={16}
                      color={get("textMuted")}
                    />
                  </Pressable>

                  {/* Time picker button */}
                  <Pressable
                    onPress={() => setShowTimePicker(true)}
                    disabled={saving}
                    className="grow shrink max-w-full min-w-0 flex-row items-center p-3 rounded-xl"
                    style={{
                      flexBasis: pickerBasis,
                      backgroundColor: get("surfaceAlt"),
                      borderWidth: 1.5,
                      borderColor: get("border"),
                    }}
                    accessibilityRole="button"
                    accessibilityLabel="Change entry time"
                    accessibilityState={{ disabled: saving }}
                  >
                    <Ionicons
                      name="time-outline"
                      size={18}
                      color={isDark ? colors.sand.text.dark : colors.sand.text.light}
                    />
                    <Text
                      className="text-sm font-medium mx-2 flex-1 min-w-0"
                      style={{ color: get("text") }}
                      numberOfLines={1}
                    >
                      {selectedDate
                        ? selectedDate.toLocaleTimeString([], {
                            timeZone: recordedOffset ? "UTC" : undefined,
                            hour: "2-digit",
                            minute: "2-digit",
                          })
                        : "Unknown time"}
                    </Text>
                    <Ionicons
                      name="chevron-down"
                      size={16}
                      color={get("textMuted")}
                    />
                  </Pressable>
                </View>
              </View>

              {/* Kept away from Close so one wrong tap does not delete; Undo follows. */}
              {onDelete ? (
                <Pressable
                  onPress={() => {
                    if (saving) return;
                    onClose();
                    onDelete(mood);
                  }}
                  disabled={saving}
                  className="min-h-[48px] mb-2 flex-row items-center justify-center self-center px-4 rounded-xl"
                  accessibilityRole="button"
                  accessibilityLabel="Delete this entry"
                  accessibilityState={{ disabled: saving }}
                >
                  <Ionicons name="trash-outline" size={18} color={getThemedColor("dangerText", isDark)} />
                  <Text
                    className="ml-2 text-sm font-semibold"
                    style={{ color: getThemedColor("dangerText", isDark) }}
                  >
                    Delete entry
                  </Text>
                </Pressable>
              ) : null}
            </ScrollView>

            {/* Action buttons */}
            <View
              className="flex-row px-5 py-4 gap-3"
              style={{
                borderTopWidth: 1,
                borderTopColor: get("borderSubtle"),
              }}
            >
              {onEdit ? (
                <Pressable
                  onPress={() => {
                    if (saving) return;
                    onClose();
                    onEdit(mood);
                  }}
                  disabled={saving}
                  className="flex-1 min-h-[48px] py-3.5 rounded-xl items-center justify-center"
                  style={{ backgroundColor: get("surfaceAlt") }}
                  accessibilityRole="button"
                  accessibilityLabel="Edit this entry"
                  accessibilityState={{ disabled: saving }}
                >
                  <Text className="font-semibold text-sm" style={{ color: isDark ? get("primary") : colors.positive.textDark.light }}>
                    Edit
                  </Text>
                </Pressable>
              ) : null}

              <Pressable
                onPress={handleSave}
                disabled={!canSave}
                className="flex-1 min-h-[48px] py-3.5 rounded-xl items-center justify-center"
                style={{
                  backgroundColor: canSave
                    ? (isDark ? colors.primary.dark : colors.primary.light)
                    : get("surfaceAlt"),
                  opacity: canSave ? 1 : 0.5,
                }}
                accessibilityRole="button"
                accessibilityLabel="Save date and time changes"
                accessibilityState={{ disabled: !canSave }}
              >
                <Text
                  className="font-semibold text-sm"
                  style={{
                    color: canSave ? get("onPrimary") : get("textMuted"),
                  }}
                >
                  Save Changes
                </Text>
              </Pressable>
            </View>

            {/* Date picker */}
            {showDatePicker && (
              <PrivateDateTimePicker
                disabled={saving}
                value={selectedDate ?? new Date()}
                timeZoneName={recordedOffset ? "UTC" : undefined}
                mode="date"
                display={Platform.OS === "ios" ? "spinner" : "default"}
                onChange={handleDateChange}
              />
            )}

            {/* Time picker */}
            {showTimePicker && (
              <PrivateDateTimePicker
                disabled={saving}
                value={selectedDate ?? new Date()}
                timeZoneName={recordedOffset ? "UTC" : undefined}
                mode="time"
                display={Platform.OS === "ios" ? "spinner" : "default"}
                onChange={handleTimeChange}
              />
            )}
          </View>
          {alertView}
        </View>
      </PrivateModal>
    </SafeAreaView>
  );
};
