import React, { useState, useEffect, useCallback, useRef } from "react";
import {
  View,
  Text,
  Pressable,
  ScrollView,
  TextInput,
  Platform,
  ActivityIndicator,
  Switch,
  KeyboardAvoidingView,
  Linking,
} from "react-native";
import type { DateTimePickerEvent } from "@react-native-community/datetimepicker";
import { SafeAreaView } from "react-native-safe-area-context";
import { useRouter, useLocalSearchParams } from "expo-router";
import { PrivateDateTimePicker } from "@/components/ui/PrivateDateTimePicker";
import {
  getAllNotifications,
  addNotification,
  updateNotification,
} from "@/hooks/useNotifications";
import { IconSymbol } from "@/components/ui/IconSymbol";
import { Alert } from "@/components/ui/AppAlert";
import { Ionicons } from "@expo/vector-icons";
import { useThemeColors, getThemedColor } from "@/constants/colors";
import { haptics } from "@/lib/haptics";
import {
  getReminderScheduleResultWarning,
  getReminderScheduleWarning,
  UNREADABLE_REMINDERS_WARNING,
} from "@/lib/reminderSchedulePresentation";
import { formatReminderTime } from "@/lib/reminderTimePresentation";
import { useCalendars, useLocales } from "expo-localization";
import { ALL_REMINDER_DAYS, normalizeReminderDays, formatReminderDays } from "@/lib/reminderDays";
import { DEFAULT_REMINDER_COPY } from "@/lib/reminderPresets";
import { ReminderSetupChoices, ReminderDayChoices } from "@/features/reminders/ReminderScheduleFields";

export default function NotificationDetailScreen() {
  const router = useRouter();
  const { id, warned } = useLocalSearchParams<{ id: string; warned?: string }>();
  const { isDark, get } = useThemeColors();
  const [{ languageTag }] = useLocales();
  const [{ uses24hourClock }] = useCalendars();
  const isNew = id === "new";

  const [choiceMade, setChoiceMade] = useState(!isNew);
  const [weekdays, setWeekdays] = useState<number[]>([...ALL_REMINDER_DAYS]);
  const [title, setTitle] = useState("");
  const [body, setBody] = useState("");
  const [hour, setHour] = useState(20);
  const [minute, setMinute] = useState(0);
  const [enabled, setEnabled] = useState(true);
  const [showTimePicker, setShowTimePicker] = useState(false);
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const saveInFlight = useRef(false);
  // Whether the user knows that saving replaces a list that cannot be read.
  const replacementWarned = useRef(warned === "1");

  const loadNotification = useCallback(async () => {
    try {
      setLoading(true);
      const stored = await getAllNotifications();
      if (stored.kind === "unreadable") {
        throw new Error("Saved reminders could not be read.");
      }
      const notification = stored.notifications.find((n) => n.id === id);
      if (notification) {
        setTitle(notification.title);
        setBody(notification.body);
        setHour(notification.hour);
        setMinute(notification.minute);
        setEnabled(notification.enabled);
        setWeekdays(normalizeReminderDays(notification.weekdays));
      } else {
        Alert.alert("Error", "Notification not found");
        router.back();
      }
    } catch (error) {
      console.error("Failed to load notification:", error);
      Alert.alert("Error", "Failed to load notification");
      router.back();
    } finally {
      setLoading(false);
    }
  }, [id, router]);

  useEffect(() => {
    if (!isNew) {
      void loadNotification();
    }
  }, [isNew, loadNotification]);

  const handleTimeChange = (event: DateTimePickerEvent, selectedDate?: Date) => {
    if (Platform.OS === "android") {
      setShowTimePicker(false);
    }
    if (selectedDate) {
      haptics.tick();
      setHour(selectedDate.getHours());
      setMinute(selectedDate.getMinutes());
    }
  };

  const chooseSchedule = (nextHour: number, nextMinute: number, days: number[]) => {
    setTitle(DEFAULT_REMINDER_COPY.title);
    setBody(DEFAULT_REMINDER_COPY.body);
    setHour(nextHour);
    setMinute(nextMinute);
    setWeekdays(days);
    setChoiceMade(true);
  };

  const handleSave = async () => {
    if (!choiceMade || saveInFlight.current) return;
    if (weekdays.length === 0) {
      Alert.alert("Choose days", "Choose at least one day for this reminder.");
      return;
    }
    if (!title.trim()) {
      haptics.reject();
      Alert.alert("Missing Title", "Please enter a title for your reminder");
      return;
    }
    if (!body.trim()) {
      haptics.reject();
      Alert.alert("Missing Message", "Please enter a message for your reminder");
      return;
    }

    saveInFlight.current = true;
    let persisted = false;
    try {
      setSaving(true);
      let scheduleWarning: ReturnType<typeof getReminderScheduleWarning> = null;
      let permissionDenied = false;
      if (isNew) {
        if (!replacementWarned.current && (await getAllNotifications()).kind === "unreadable") {
          Alert.alert(UNREADABLE_REMINDERS_WARNING.title, UNREADABLE_REMINDERS_WARNING.message, [
            { text: "Cancel", style: "cancel" },
            { text: "Replace list", style: "destructive", onPress: () => {
              replacementWarned.current = true;
              void handleSave();
            } },
          ]);
          return;
        }
        const createdNotification = await addNotification({
          title: title.trim(),
          body: body.trim(),
          hour,
          minute,
          weekdays,
          enabled,
        });
        scheduleWarning = getReminderScheduleWarning(createdNotification);
        permissionDenied = createdNotification.scheduleStatus === "permission-denied";
      } else {
        const result = await updateNotification(id, {
          title: title.trim(),
          body: body.trim(),
          hour,
          minute,
          weekdays,
          enabled,
        });
        scheduleWarning = getReminderScheduleResultWarning(result);
        permissionDenied = result.status === "permission-denied";
      }

      persisted = true;
      haptics.commit();

      if (scheduleWarning) {
        Alert.alert(scheduleWarning.title, scheduleWarning.message, [
          { text: "Back to reminders", onPress: () => router.back() },
          ...(permissionDenied ? [{ text: "Open settings", onPress: () => {
            router.back();
            void Linking.openSettings().catch(() => Alert.alert("Open device settings", "Allow notifications for Moodinator in your device settings."));
          } }] : []),
        ]);
        return;
      }
      router.back();
    } catch (error) {
      haptics.reject();
      console.error("Failed to save notification:", error);
      Alert.alert("Error", "Failed to save reminder");
    } finally {
      // A saved new reminder must not be created twice while its warning is open.
      if (!persisted) {
        saveInFlight.current = false;
        setSaving(false);
      }
    }
  };

  const formatTime = () => {
    return formatReminderTime(hour, minute, languageTag, uses24hourClock);
  };

  const getTimeOfDayIcon = (): keyof typeof Ionicons.glyphMap => {
    if (hour >= 5 && hour < 12) return "partly-sunny-outline";
    if (hour >= 12 && hour < 17) return "sunny-outline";
    if (hour >= 17 && hour < 21) return "cloudy-night-outline";
    return "moon-outline";
  };

  if (loading) {
    return (
      <SafeAreaView style={{ flex: 1, backgroundColor: get("background") }}>
        <View className="flex-1 justify-center items-center">
          <ActivityIndicator size="large" color={get("primary")} />
        </View>
      </SafeAreaView>
    );
  }

  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: get("background") }}>
      <KeyboardAvoidingView
        behavior={Platform.OS === "ios" ? "padding" : "height"}
        className="flex-1"
      >
        <View className="flex-1">
          {/* Header */}
          <View
            className="flex-row items-center px-5 pt-2 pb-4"
            style={{ backgroundColor: get("background") }}
          >
            <Pressable
              onPress={() => {
                haptics.tap();
                router.back();
              }}
              className="p-2 -ml-2 rounded-xl"
              style={{ backgroundColor: get("primaryBg") }}
              accessibilityRole="button"
              accessibilityLabel="Go back"
            >
              <IconSymbol name="chevron.left" size={20} color={get("primary")} />
            </Pressable>
            <View className="flex-1 ml-4">
              <Text
                className="text-xs font-medium mb-0.5"
                style={{ color: isDark ? get("primary") : "#476D47" }}
              >
                {isNew ? "Create new" : "Edit"}
              </Text>
              <Text
                className="text-2xl font-bold tracking-tight"
                style={{ color: get("text") }}
              >
                {isNew ? "New Reminder" : "Edit Reminder"}
              </Text>
            </View>
          </View>

          <ScrollView
            className="flex-1 px-4"
            contentContainerStyle={{ paddingBottom: 120 }}
            showsVerticalScrollIndicator={false}
            keyboardShouldPersistTaps="handled"
          >
            {!choiceMade && <ReminderSetupChoices languageTag={languageTag} uses24hourClock={uses24hourClock}
              onChoose={chooseSchedule} />}
            {choiceMade && <>
            <Text className="text-sm mb-4" style={{ color: get("textMuted") }}>
              {weekdays.length ? formatReminderDays(weekdays, languageTag) : "Choose days"} at {formatTime()} in your device’s local time. Review before saving. Times follow timezone changes when you reopen Moodinator; delivery may be delayed by your device.
            </Text>
            {/* Preview Card */}
            <View
              className="rounded-2xl p-4 mb-6"
              style={{
                backgroundColor: get("surface"),
                shadowColor: getThemedColor("shadowSand", isDark),
                shadowOffset: { width: 0, height: 4 },
                shadowOpacity: isDark ? 0.2 : 0.08,
                shadowRadius: 12,
                elevation: 3,
              }}
            >
              <Text
                className="text-xs font-medium mb-3 uppercase tracking-wider"
                style={{ color: get("textMuted") }}
              >
                Preview
              </Text>
              <View
                className="rounded-xl p-4"
                style={{
                  backgroundColor: get("surfaceAlt"),
                  borderWidth: 1,
                  borderColor: get("borderSubtle"),
                }}
              >
                <View className="flex-row items-start">
                  <View
                    className="w-10 h-10 rounded-xl items-center justify-center mr-3"
                    style={{ backgroundColor: get("primaryBg") }}
                  >
                    <Ionicons name="notifications-outline" size={20} color={get("primary")} />
                  </View>
                  <View className="flex-1">
                    <Text
                      className="text-sm font-semibold mb-0.5"
                      style={{ color: get("text") }}
                      numberOfLines={1}
                    >
                      {title || "Your reminder title"}
                    </Text>
                    <Text
                      className="text-xs"
                      style={{ color: get("textMuted") }}
                      numberOfLines={2}
                    >
                      {body || "Your reminder message will appear here"}
                    </Text>
                  </View>
                </View>
              </View>
            </View>

            {/* Title Input */}
            <View className="mb-5">
              <Text
                className="text-sm font-semibold mb-2.5"
                style={{ color: get("text") }}
              >
                Title
              </Text>
              <TextInput
                value={title}
                onChangeText={setTitle}
                placeholder="e.g., Time to check in!"
                placeholderTextColor={get("textSubtle")}
                className="rounded-xl px-4 py-3.5 text-base"
                style={{
                  backgroundColor: get("surface"),
                  color: get("text"),
                  borderWidth: 1,
                  borderColor: get("border"),
                }}
                accessibilityLabel="Reminder title"
              />
            </View>

            {/* Body Input */}
            <View className="mb-5">
              <Text
                className="text-sm font-semibold mb-2.5"
                style={{ color: get("text") }}
              >
                Message
              </Text>
              <TextInput
                value={body}
                onChangeText={setBody}
                placeholder="e.g., How are you feeling right now?"
                placeholderTextColor={get("textSubtle")}
                multiline
                numberOfLines={3}
                className="rounded-xl px-4 py-3.5 text-base"
                style={{
                  backgroundColor: get("surface"),
                  color: get("text"),
                  borderWidth: 1,
                  borderColor: get("border"),
                  minHeight: 100,
                  textAlignVertical: "top",
                }}
                accessibilityLabel="Reminder message"
              />
            </View>

            {/* Time Picker */}
            <View className="mb-5">
              <Text
                className="text-sm font-semibold mb-2.5"
                style={{ color: get("text") }}
              >
                Reminder Time
              </Text>
              <Pressable
                onPress={() => {
                  haptics.tap();
                  setShowTimePicker(true);
                }}
                className="rounded-xl px-4 py-4 flex-row items-center justify-between"
                style={{
                  backgroundColor: get("surface"),
                  borderWidth: 1,
                  borderColor: get("border"),
                }}
                accessibilityRole="button"
                accessibilityLabel={`Choose reminder time, currently ${formatTime()}`}
              >
                <View className="flex-row items-center">
                  <Ionicons name={getTimeOfDayIcon()} size={24} color={get("text")} style={{ marginRight: 12 }} />
                  <Text
                    className="text-xl font-bold"
                    style={{ color: get("text") }}
                  >
                    {formatTime()}
                  </Text>
                </View>
                <View
                  className="rounded-lg px-3 py-1.5"
                  style={{ backgroundColor: get("primaryBg") }}
                >
                  <Text
                    className="text-xs font-medium"
                    style={{ color: isDark ? get("primary") : "#476D47" }}
                  >
                    Change
                  </Text>
                </View>
              </Pressable>
              {showTimePicker && (
                <View
                  className="mt-3 rounded-2xl overflow-hidden"
                  style={{
                    backgroundColor: get("surface"),
                    borderWidth: 1,
                    borderColor: get("border"),
                  }}
                >
                  <PrivateDateTimePicker
                    value={new Date(new Date().setHours(hour, minute))}
                    mode="time"
                    display={Platform.OS === "ios" ? "spinner" : "default"}
                    onChange={handleTimeChange}
                    textColor={get("text")}
                    is24Hour={uses24hourClock ?? undefined}
                  />
                  {Platform.OS === "ios" && (
                    <Pressable
                      onPress={() => {
                        haptics.tap();
                        setShowTimePicker(false);
                      }}
                      className="py-3 items-center border-t"
                      style={{
                        backgroundColor: get("primaryBg"),
                        borderTopColor: get("border"),
                      }}
                    >
                      <Text
                        className="font-semibold"
                        style={{ color: isDark ? get("primary") : "#476D47" }}
                      >
                        Done
                      </Text>
                    </Pressable>
                  )}
                </View>
              )}
              {Platform.OS === "android" && (
                <Text className="text-xs leading-4 mt-2" style={{ color: get("textMuted") }}>
                  Android may deliver reminders a little later to preserve battery.
                </Text>
              )}
            </View>

            <ReminderDayChoices weekdays={weekdays} languageTag={languageTag} onChange={setWeekdays} />
            {/* Enabled Toggle */}
            <View
              className="rounded-xl px-4 py-4 flex-row items-center justify-between"
              style={{
                backgroundColor: get("surface"),
                borderWidth: 1,
                borderColor: get("border"),
              }}
            >
              <View className="flex-1 pr-4">
                <View className="flex-row items-center mb-1">
                  <IconSymbol
                    name={enabled ? "bell.fill" : "bell.slash.fill"}
                    size={16}
                    color={enabled ? get("primary") : get("textMuted")}
                  />
                  <Text
                    className="text-base font-semibold ml-2"
                    style={{ color: get("text") }}
                  >
                    Active
                  </Text>
                </View>
                <Text
                  className="text-xs"
                  style={{ color: get("textMuted") }}
                >
                  {enabled
                    ? "Your device may ask for notification permission when you save"
                    : "This reminder is paused and will not schedule notifications"}
                </Text>
              </View>
              <Switch
                value={enabled}
                onValueChange={(value) => {
                  haptics.tick();
                  setEnabled(value);
                }}
                trackColor={{
                  false: getThemedColor("textOnSand", isDark),
                  true: getThemedColor("sageFaint", isDark),
                }}
                thumbColor={enabled ? get("primary") : (getThemedColor("sandSoft", isDark))}
                ios_backgroundColor={getThemedColor("textOnSand", isDark)}
                accessibilityLabel="Reminder active"
                accessibilityHint={enabled ? "Double tap to save this reminder paused" : "Double tap to save this reminder active"}
              />
            </View>
            </>}
          </ScrollView>

          {/* Save Button */}
          {choiceMade && <View
            className="px-4 py-4"
            style={{
              backgroundColor: get("background"),
              borderTopWidth: 1,
              borderTopColor: get("borderSubtle"),
            }}
          >
            <Pressable
              onPress={handleSave}
              disabled={saving || weekdays.length === 0}
              className="rounded-2xl py-4 px-4 items-center flex-row justify-center"
              style={{
                backgroundColor: saving ? get("primaryMuted") : get("primary"),
                shadowColor: getThemedColor("shadowSage", isDark),
                shadowOffset: { width: 0, height: 4 },
                shadowOpacity: isDark ? 0.3 : 0.2,
                shadowRadius: 8,
                elevation: 4,
              }}
              accessibilityRole="button"
              accessibilityLabel={enabled ? "Save and enable reminder" : "Save paused reminder"}
            >
              {saving ? (
                <ActivityIndicator color={get("onPrimary")} />
              ) : (
                <>
                  <IconSymbol
                    name={isNew ? "plus.circle.fill" : "checkmark.circle.fill"}
                    size={18}
                    color={get("onPrimary")}
                  />
                  <Text className="font-semibold text-base ml-2" style={{ color: get("onPrimary") }}>
                    {enabled ? "Save and enable" : "Save paused"}
                  </Text>
                </>
              )}
            </Pressable>
          </View>}
        </View>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}
