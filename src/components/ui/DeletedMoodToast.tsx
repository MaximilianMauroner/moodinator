import React, { useMemo } from "react";
import { Pressable, StyleSheet, Text, View } from "react-native";
import Ionicons from "@expo/vector-icons/Ionicons";
import type { MoodEntry } from "@db/types";

import { useThemeColors, getThemedColor } from "@/constants/colors";
import { getMoodRatingDisplay } from "@/constants/moodScaleInterpretation";
import { fontFamilies, typography } from "@/constants/typography";
import { getEntryLocalDateLabel, getEntryLocalTimeLabel } from "@/lib/entryTimezone";

interface DeletedMoodToastProps {
  entry: MoodEntry;
  onUndo: () => void;
}

interface MoodChangeToastProps {
  entry: MoodEntry;
  title: string;
  icon?: keyof typeof Ionicons.glyphMap;
  iconColor?: string;
  testID: string;
  action?: {
    label: string;
    accessibilityLabel: string;
    testID: string;
    onPress: () => void;
  };
}

function MoodChangeToast({
  entry,
  title,
  icon,
  iconColor,
  testID,
  action,
}: MoodChangeToastProps) {
  const { get, isDark } = useThemeColors();

  const mood = useMemo(
    () => getMoodRatingDisplay(entry.mood, isDark, entry.moodScale),
    [entry.mood, entry.moodScale, isDark]
  );

  const timestampLabel = useMemo(
    () => `${getEntryLocalDateLabel(entry)}, ${getEntryLocalTimeLabel(entry)}`,
    [entry]
  );

  return (
    <View
      style={styles.frame}
      testID={testID}
    >
      <View
        style={[
          styles.card,
          isDark ? styles.shadowDark : styles.shadowLight,
          {
            backgroundColor: get("surfaceElevated"),
            borderColor: get("border"),
          },
        ]}
      >
        <View style={styles.content}>
          <View style={styles.copy}>
            <View style={styles.titleRow}>
              {icon && <Ionicons name={icon} size={16} color={iconColor} />}
              <Text
                style={[
                  typography.bodyMd,
                  styles.title,
                  { color: get("text"), fontFamily: fontFamilies.bodyMedium },
                ]}
              >
                {title}
              </Text>
            </View>

            {action && (
              <Text
                style={[
                  typography.bodySm,
                  styles.identity,
                  { color: get("textMuted") },
                ]}
              >
                {mood.label} · {timestampLabel}
              </Text>
            )}
          </View>

          {action ? (
            <Pressable
              onPress={action.onPress}
              className="active:opacity-80"
              style={[
                styles.undoButton,
                {
                  backgroundColor: get("primaryBgHover"),
                  borderColor: getThemedColor("sageBorder", isDark),
                },
              ]}
              accessibilityRole="button"
              accessibilityLabel={action.accessibilityLabel}
              testID={action.testID}
            >
              <Text
                style={[
                  typography.bodySm,
                  styles.undoLabel,
                  {
                    color: getThemedColor("positiveText", isDark),
                    fontFamily: fontFamilies.bodyMedium,
                  },
                ]}
              >
                {action.label}
              </Text>
            </Pressable>
          ) : null}
        </View>
      </View>
    </View>
  );
}

export function DeletedMoodToast({ entry, onUndo }: DeletedMoodToastProps) {
  return (
    <MoodChangeToast
      entry={entry}
      title="Entry removed"
      testID="deleted-mood-toast"
      action={{
        label: "Undo",
        accessibilityLabel: "Undo delete",
        testID: "undo-delete",
        onPress: onUndo,
      }}
    />
  );
}

export function KeptMoodToast({ onUndo }: { onUndo: () => void }) {
  const { get } = useThemeColors();
  const label = [typography.bodyMd, { color: get("onPrimary"), fontFamily: fontFamilies.bodyMedium }];
  return (
    <View testID="kept-mood-toast" style={[styles.saved, { backgroundColor: get("primary") }]}>
      <Ionicons name="checkmark" size={20} color={get("onPrimary")} />
      <Text accessibilityLiveRegion="polite" style={[label, { flex: 1 }]}>Check-in saved</Text>
      <Pressable
        testID="undo-kept"
        accessibilityRole="button"
        accessibilityLabel="Undo this entry"
        className="active:opacity-80"
        style={styles.undoSaved}
        onPress={onUndo}
      >
        <Ionicons name="arrow-undo-outline" size={18} color={get("onPrimary")} />
        <Text style={label}>Undo</Text>
      </Pressable>
    </View>
  );
}

export function RestoredMoodToast({ entry }: { entry: MoodEntry }) {
  const { isDark } = useThemeColors();

  return (
    <MoodChangeToast
      entry={entry}
      title="Entry restored"
      testID="restored-mood-toast"
      icon="leaf"
      iconColor={getThemedColor("iconAccent", isDark)}
    />
  );
}

const styles = StyleSheet.create({
  saved: {
    width: "100%",
    minHeight: 52,
    borderRadius: 16,
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    paddingLeft: 16,
  },
  undoSaved: {
    minHeight: 52,
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    paddingHorizontal: 16,
  },
  frame: {
    width: "100%",
  },
  card: {
    overflow: "hidden",
    borderWidth: 1,
    borderRadius: 12,
  },
  content: {
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    paddingHorizontal: 12,
    paddingVertical: 12,
  },
  copy: {
    flex: 1,
    minWidth: 0,
    gap: 5,
  },
  titleRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 7,
  },
  title: {
    fontSize: 15,
    lineHeight: 20,
    fontWeight: "600",
    flexShrink: 1,
  },
  identity: {
    fontSize: 12,
    lineHeight: 18,
  },
  undoButton: {
    minWidth: 54,
    minHeight: 48,
    paddingHorizontal: 10,
    borderRadius: 10,
    borderWidth: 1,
    alignItems: "center",
    justifyContent: "center",
    flexShrink: 0,
  },
  undoLabel: {
    fontSize: 13,
    lineHeight: 16,
    fontWeight: "600",
  },
  shadowLight: {
    elevation: 3,
    shadowColor: "#9D8660",
    shadowOpacity: 0.07,
    shadowRadius: 12,
    shadowOffset: { width: 0, height: 3 },
  },
  shadowDark: {
    elevation: 3,
    shadowColor: "#1E2D26",
    shadowOpacity: 0.2,
    shadowRadius: 12,
    shadowOffset: { width: 0, height: 3 },
  },
});
