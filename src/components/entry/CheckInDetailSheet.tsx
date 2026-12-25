import React from "react";
import {
  Keyboard,
  KeyboardAvoidingView,
  Platform,
  Pressable,
  ScrollView,
  Text,
  TextInput,
  View,
} from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { PrivateModal } from "@/components/ui/PrivateModal";
import { colors, useThemeColors } from "@/constants/colors";
import { typography } from "@/constants/typography";
import { haptics } from "@/lib/haptics";
import { WeatherMoodGrid } from "./WeatherMoodGrid";
import {
  type CheckInAction,
  type CheckInSheet,
} from "./calmCheckInDraft";
import {
  getNotesPlaceholder,
  type MoodEntryFieldConfig,
} from "./moodEntryDraft";
import { useHasNote, useNoteText, type NoteDraft } from "./noteDraft";

type Props = {
  mood: number | null;
  note: NoteDraft;
  sheet: CheckInSheet;
  fieldConfig: MoodEntryFieldConfig;
  dispatch: React.Dispatch<CheckInAction>;
};

/** Only this field and the note preview render on each key. */
function NoteField({ note, placeholder }: { note: NoteDraft; placeholder: string }) {
  const { get } = useThemeColors();
  const text = useNoteText(note);
  return (
    <TextInput
      multiline
      autoFocus
      testID="check-in-note-input"
      accessibilityLabel="Note"
      placeholder={placeholder}
      placeholderTextColor={get("textSubtle")}
      value={text}
      onChangeText={(next) => note.setState(next)}
      cursorColor={get("primary")}
      style={[
        typography.bodyMd,
        {
          minHeight: 120,
          maxHeight: 200,
          textAlignVertical: "top",
          padding: 14,
          borderRadius: 14,
          borderWidth: 1,
          borderColor: get("border"),
          color: get("text"),
          backgroundColor: get("surfaceAlt"),
        },
      ]}
    />
  );
}

function ClearNoteButton({ note }: { note: NoteDraft }) {
  const { get } = useThemeColors();
  if (!useHasNote(note)) return null;
  return (
    <Pressable
      onPress={() => {
        haptics.tick();
        note.setState("");
      }}
      accessibilityRole="button"
      accessibilityLabel="Clear note"
      className="justify-center px-3 rounded-xl"
      style={{
        minHeight: 44,
        backgroundColor: get("surfaceAlt"),
        borderWidth: 1,
        borderColor: get("border"),
      }}
    >
      <Text
        style={[
          typography.bodySm,
          { color: get("textMuted"), fontWeight: "500" },
        ]}
      >
        Clear note
      </Text>
    </Pressable>
  );
}

export function CheckInDetailSheet({
  mood,
  note,
  sheet,
  fieldConfig,
  dispatch,
}: Props) {
  const { get } = useThemeColors();
  const insets = useSafeAreaInsets();
  const title = sheet === "mood" ? "All moods" : "Note";
  const isNote = sheet === "note";
  const close = () => {
    Keyboard.dismiss();
    dispatch({ type: "sheet", sheet: null });
  };
  return (
    <PrivateModal
      visible={sheet !== null}
      transparent
      animationType="slide"
      onRequestClose={close}
    >
      <KeyboardAvoidingView
        behavior={Platform.OS === "ios" ? "padding" : undefined}
        className="flex-1 justify-end"
        style={{ backgroundColor: colors.overlay, paddingTop: insets.top + 16 }}
      >
        <Pressable
          accessibilityLabel={`Close ${sheet}`}
          accessibilityRole="button"
          onPress={close}
          style={{ flex: 1, minHeight: 44 }}
        />
        <View
          style={{
            maxHeight: "88%",
            flexShrink: 1,
            borderTopLeftRadius: 24,
            borderTopRightRadius: 24,
            padding: 20,
            paddingBottom: Math.max(16, insets.bottom),
            backgroundColor: get("surface"),
          }}
        >
          <View className="flex-row items-center justify-between mb-3">
            <Text
              accessibilityRole="header"
              style={[typography.titleMd, { color: get("text") }]}
            >
              {title}
            </Text>
            {isNote && <ClearNoteButton note={note} />}
          </View>
          <ScrollView
            keyboardShouldPersistTaps="handled"
            style={{ flexShrink: 1 }}
            contentContainerStyle={{ paddingBottom: 16 }}
          >
            {sheet === "mood" && (
              <WeatherMoodGrid
                selected={mood ?? undefined}
                onPress={(mood) => dispatch({ type: "mood", mood })}
              />
            )}
            {isNote && fieldConfig.notes && (
              <NoteField
                note={note}
                placeholder={mood === null ? "What’s on your mind?" : getNotesPlaceholder(mood)}
              />
            )}
          </ScrollView>
          <Pressable
            onPress={close}
            accessibilityRole="button"
            accessibilityLabel={`Done with ${sheet}`}
            className="items-center justify-center rounded-2xl px-4 mt-2"
            style={{ minHeight: 48, backgroundColor: get("primary") }}
          >
            <Text
              style={[
                typography.bodyMd,
                { color: get("onPrimary"), fontWeight: "600" },
              ]}
            >
              Done
            </Text>
          </Pressable>
        </View>
      </KeyboardAvoidingView>
    </PrivateModal>
  );
}
