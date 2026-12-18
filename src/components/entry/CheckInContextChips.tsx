import React, { useState } from "react";
import { Pressable, Text, TextInput, View } from "react-native";
import { Ionicons } from "@expo/vector-icons";
import { useThemeColors } from "@/constants/colors";
import { typography } from "@/constants/typography";
import { haptics } from "@/lib/haptics";
import { CONTEXT_LINES, type ContextLine } from "../../../domain/contextPhrases";
import { CheckInChip } from "./CheckInChip";

type Props = {
  options: Record<ContextLine, readonly string[]>;
  /** One tag per line, or null when the line is not set. */
  values: Record<ContextLine, string | null>;
  /** A null value clears the line: tap its chosen chip again. */
  onChange: (line: ContextLine, value: string | null) => void;
  /**
   * Saves a new option for a line and resolves to the stored tag, which may be
   * an existing one with other casing. Without it, lines offer no Add chip.
   */
  onAdd?: (line: ContextLine, name: string) => Promise<string | null>;
};

const TITLES: Record<ContextLine, string> = { at: "Where", with: "With", doing: "Doing" };
const PLACEHOLDERS: Record<ContextLine, string> = { at: "e.g. Gym", with: "e.g. Kids", doing: "e.g. Reading" };
const NOUNS: Record<ContextLine, string> = { at: "place", with: "person", doing: "activity" };
export const MAX_CONTEXT_OPTION_LENGTH = 30;

/** Context in Today's check-in: one row of chips per line, one choice each. */
export function CheckInContextChips({ options, values, onChange, onAdd }: Props) {
  const { get } = useThemeColors();
  const [adding, setAdding] = useState<ContextLine | null>(null);
  const [text, setText] = useState("");

  const stopAdding = () => {
    setAdding(null);
    setText("");
  };
  const submit = async (line: ContextLine) => {
    const name = text.trim();
    stopAdding();
    if (!name || !onAdd) return;
    let value: string | null;
    try {
      value = await onAdd(line, name);
    } catch {
      // Keep what was typed, so a failed save can be retried.
      setAdding(line);
      setText(name);
      return;
    }
    if (value == null) return;
    haptics.tick();
    onChange(line, value);
  };

  return (
    <View style={{ gap: 12, paddingBottom: 12 }}>
      {CONTEXT_LINES.map((line) => {
        const value = values[line];
        // A saved tag that settings no longer offer still shows, first.
        const words = value != null && !options[line].includes(value) ? [value, ...options[line]] : options[line];
        if (words.length === 0 && !onAdd) return null;
        return (
          <View key={line} testID={`context-chips-${line}`} style={{ gap: 6 }}>
            <Text accessibilityRole="header" style={[typography.bodySm, { color: get("textMuted"), fontWeight: "600" }]}>
              {TITLES[line]}
            </Text>
            <View className="flex-row flex-wrap gap-1.5">
              {words.map((word) => (
                <CheckInChip tile fit key={word} label={word} selected={word === value}
                  onPress={() => {
                    haptics.tick();
                    onChange(line, word === value ? null : word);
                  }} />
              ))}
              {onAdd && (adding === line ? (
                <TextInput
                  testID={`context-add-input-${line}`}
                  autoFocus
                  accessibilityLabel={`New ${NOUNS[line]}`}
                  value={text}
                  onChangeText={setText}
                  maxLength={MAX_CONTEXT_OPTION_LENGTH}
                  placeholder={PLACEHOLDERS[line]}
                  placeholderTextColor={get("textSubtle")}
                  returnKeyType="done"
                  submitBehavior="blurAndSubmit"
                  onSubmitEditing={() => void submit(line)}
                  onBlur={stopAdding}
                  cursorColor={get("primary")}
                  style={[typography.bodySm, {
                    minHeight: 44, minWidth: 120, borderRadius: 14, paddingHorizontal: 14,
                    borderWidth: 1, borderColor: get("primary"), color: get("text"), backgroundColor: get("surface"),
                  }]}
                />
              ) : (
                <Pressable testID={`context-add-${line}`} accessibilityRole="button"
                  accessibilityLabel={line === "doing" ? "Add an activity" : `Add a ${NOUNS[line]}`}
                  onPress={() => {
                    setText("");
                    setAdding(line);
                  }}
                  className="flex-row items-center gap-1 active:opacity-70"
                  style={{ minHeight: 44, borderRadius: 14, paddingHorizontal: 12, borderWidth: 1, borderStyle: "dashed", borderColor: get("border") }}>
                  <Ionicons name="add" size={16} color={get("primary")} />
                  <Text style={[typography.bodySm, { color: get("primary"), fontWeight: "600" }]}>Add</Text>
                </Pressable>
              ))}
            </View>
          </View>
        );
      })}
    </View>
  );
}
