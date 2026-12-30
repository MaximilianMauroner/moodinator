import React from "react";
import { Pressable, Text, View } from "react-native";
import Ionicons from "@expo/vector-icons/Ionicons";
import { useThemeColors } from "@/constants/colors";
import { typography } from "@/constants/typography";
import type { CheckInPart } from "./calmCheckInDraft";
import { useHasNote, type NoteDraft } from "./noteDraft";

const TITLES: Record<CheckInPart, string> = { feelings: "Feelings", context: "Context" };

type Props = {
  /** The parts Settings turns on. A single part is always open, so it needs no switch. */
  parts: readonly CheckInPart[];
  active: CheckInPart | undefined;
  /** How many answers each part holds, since the closed one is out of sight. */
  counts: Record<CheckInPart, number>;
  onChange: (part: CheckInPart) => void;
  /** Left out when notes are off. */
  note?: NoteDraft;
  onNote: () => void;
};

/** Stays above Save, so context and the note are one tap away however far the feelings scroll. */
export function CheckInSwitch({ parts, active, counts, onChange, note, onNote }: Props) {
  const { get } = useThemeColors();
  if (parts.length < 2 && !note) return null;
  return (
    <View className="flex-row gap-2">
      {parts.length > 1 && (
        <View accessibilityRole="tablist" className="flex-1 flex-row p-1"
          style={{ borderRadius: 16, backgroundColor: get("surfaceAlt") }}>
          {parts.map((part) => {
            const selected = part === active;
            const count = counts[part];
            return (
              <Pressable key={part} testID={`check-in-part-${part}`} accessibilityRole="tab"
                accessibilityLabel={count ? `${TITLES[part]}, ${count} chosen` : TITLES[part]}
                accessibilityState={{ selected }}
                className="flex-1 flex-row flex-wrap content-center items-center justify-center gap-x-1.5 active:opacity-70"
                style={{
                  minHeight: 44, borderRadius: 12, borderWidth: 1,
                  // The outline marks the open part in dark mode, where the two surfaces are close.
                  borderColor: selected ? get("primary") : "transparent",
                  backgroundColor: selected ? get("surface") : undefined,
                }}
                onPress={() => onChange(part)}>
                <Text style={[typography.bodySm, { color: get(selected ? "text" : "textMuted"), fontWeight: selected ? "700" : "600" }]}>
                  {TITLES[part]}
                </Text>
                {count > 0 && (
                  <Text style={[typography.bodySm, { color: get("primary"), fontWeight: "700" }]}>{count}</Text>
                )}
              </Pressable>
            );
          })}
        </View>
      )}
      {note && <NoteTrigger note={note} wide={parts.length < 2} onPress={onNote} />}
    </View>
  );
}

/** Opens the note sheet, and shows whether there is a note. */
function NoteTrigger({ note, wide, onPress }: { note: NoteDraft; wide: boolean; onPress: () => void }) {
  const { get } = useThemeColors();
  const hasNote = useHasNote(note);
  return (
    <Pressable testID="check-in-note-trigger" accessibilityRole="button"
      accessibilityLabel={hasNote ? "Edit note" : "Add a note (optional)"}
      className={`flex-row items-center justify-center gap-1.5 px-4 active:opacity-70${wide ? " flex-1" : ""}`}
      style={{ minHeight: 52, borderRadius: 16, backgroundColor: get("surfaceAlt") }}
      onPress={onPress}>
      <Ionicons name={hasNote ? "checkmark-circle" : "create-outline"} size={17} color={get("primary")} />
      <Text style={[typography.bodySm, { color: get("primary"), fontWeight: "600" }]}>Note</Text>
    </Pressable>
  );
}
