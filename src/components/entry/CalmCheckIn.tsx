import React, { useCallback, useReducer, useRef, useState } from "react";
import { BackHandler, Pressable, ScrollView, Text, View } from "react-native";
import { useFocusEffect } from "expo-router";
import { Ionicons } from "@expo/vector-icons";
import type { Emotion } from "@db/types";
import { useThemeColors } from "@/constants/colors";
import { getMoodButtonLabel } from "@/constants/accessibility";
import { getMoodRatingLabel } from "@/constants/moodScaleInterpretation";
import { getMoodWeatherIcon } from "@/constants/moodWeather";
import { typography } from "@/constants/typography";
import { haptics } from "@/lib/haptics";
import { buildMoodEntrySubmitValues, type MoodEntryFieldConfig, type MoodEntryFormValues } from "./moodEntryDraft";
import { checkInReducer, EMPTY_CHECK_IN, MAX_CHECK_IN_FEELINGS, visibleCheckInFeelings } from "./calmCheckInDraft";
import { ContextSentenceLines } from "./ContextSentenceLines";
import { CheckInChip } from "./CheckInChip";
import { CheckInDetailSheet } from "./CheckInDetailSheet";
import { CheckInLandscape } from "./CheckInLandscape";
import { CheckInEnergy } from "./CheckInEnergy";

type Props = {
  fieldConfig: MoodEntryFieldConfig;
  emotionOptions: Emotion[];
  contextOptions: string[];
  contextWithOptions: string[];
  contextDoingOptions: string[];
  onKeep: (values: MoodEntryFormValues, onKept: () => void) => Promise<void>;
  header?: React.ReactNode;
  children?: React.ReactNode;
  scrollRef?: React.Ref<ScrollView>;
  refreshControl?: React.ComponentProps<typeof ScrollView>["refreshControl"];
  bottomPadding?: number;
};

const shortcuts = [1, 2, 4, 6, 8];

export function CalmCheckIn({
  fieldConfig, emotionOptions, contextOptions, contextWithOptions, contextDoingOptions, onKeep,
  header, children, scrollRef, refreshControl, bottomPadding = 12,
}: Props) {
  const { get } = useThemeColors();
  const [{ draft, sheet, details }, dispatch] = useReducer(checkInReducer, EMPTY_CHECK_IN);
  const { mood, energy, emotions, contextTags, note } = draft;
  const [saving, setSaving] = useState(false);
  const savingRef = useRef(false);
  const activeSheet = (sheet === "note" && !fieldConfig.notes) ||
    (sheet === "feelings" && !fieldConfig.emotions) ? null : sheet;
  const hasDraft = mood !== null || energy !== null || emotions.length > 0 || contextTags.length > 0 || !!draft.contextWith || !!draft.contextDoing || !!note.trim();
  const feelings = visibleCheckInFeelings(emotionOptions, emotions);
  const link = [typography.bodySm, { color: get("primary"), fontWeight: "600" as const }];
  const heading = [typography.bodyMd, { color: get("text"), fontWeight: "600" as const }];

  useFocusEffect(useCallback(() => {
    const subscription = BackHandler.addEventListener("hardwareBackPress", () => {
      if (savingRef.current) return true;
      if (activeSheet) dispatch({ type: "sheet", sheet: null });
      else if (details) dispatch({ type: "details" });
      else return false;
      return true;
    });
    return () => subscription.remove();
  }, [activeSheet, details]));

  const keep = async () => {
    if (mood === null || savingRef.current) return;
    savingRef.current = true;
    setSaving(true);
    try {
      await onKeep(buildMoodEntrySubmitValues({ ...draft, mood }, fieldConfig), () =>
        dispatch({ type: "clear" }),
      );
    } finally {
      savingRef.current = false;
      setSaving(false);
    }
  };

  return (
    <>
      <View style={{ flex: 1 }} pointerEvents={saving ? "none" : "auto"}
        accessibilityElementsHidden={!!activeSheet}
        importantForAccessibility={activeSheet ? "no-hide-descendants" : "auto"}>
        <ScrollView ref={scrollRef} refreshControl={refreshControl}
          contentContainerStyle={{ padding: 16, gap: 16 }}>
          {header}
          <View style={{ backgroundColor: get("surface"), borderRadius: 26, overflow: "hidden" }}>
            <CheckInLandscape mood={mood} />
            <View style={{ paddingHorizontal: 12, paddingBottom: 8 }}>
              <View className="flex-row items-center justify-between gap-2">
                <Text accessibilityLiveRegion="polite" style={[typography.titleMd, { fontSize: 20, color: get("text"), flex: 1 }]}>
                  {mood === null ? "Pick your weather" : `${getMoodRatingLabel(mood)} · ${mood}/10`}
                </Text>
                <Pressable accessibilityRole="button" accessibilityLabel="Adjust mood"
                  accessibilityHint="Choose from all eleven mood levels"
                  className="min-h-12 justify-center" onPress={() => dispatch({ type: "sheet", sheet: "mood" })}>
                  <Text style={link}>Adjust mood</Text>
                </Pressable>
              </View>
              <View className="flex-row gap-1">
                {shortcuts.map((level) => {
                  const selected = mood === level;
                  const label = getMoodRatingLabel(level);
                  const color = get(selected ? "onPrimary" : "text");
                  return (
                    <Pressable key={level} accessibilityRole="button" accessibilityState={{ selected }}
                      accessibilityLabel={getMoodButtonLabel(level, label)}
                      onPress={() => {
                        haptics.tick();
                        dispatch({ type: "mood", mood: level });
                      }}
                      className="flex-1 items-center justify-center rounded-2xl gap-1 py-2"
                      style={{ minHeight: 76, backgroundColor: get(selected ? "primary" : "primaryBg") }}>
                      <Ionicons name={getMoodWeatherIcon(level)} size={27} color={color} />
                      <Text style={{ color, fontSize: 12, textAlign: "center", fontWeight: "500" }}>
                        {level === 1 ? "Happy" : level === 8 ? "Rough" : label}
                      </Text>
                    </Pressable>
                  );
                })}
              </View>
              {fieldConfig.energy && (
                <CheckInEnergy value={energy} onChange={(energy) => dispatch({ type: "energy", energy })} />
              )}
              {fieldConfig.emotions && (
                <>
                  <View className="flex-row items-center justify-between mt-2">
                    <Text style={heading}>Feelings</Text>
                    <Pressable accessibilityRole="button" accessibilityLabel="All feelings" className="min-h-11 justify-center"
                      onPress={() => dispatch({ type: "sheet", sheet: "feelings" })}>
                      <Text style={link}>All feelings</Text>
                    </Pressable>
                  </View>
                  <View className="flex-row flex-wrap gap-1.5">
                    {feelings.map((emotion) => {
                      const selected = emotions.some((other) => other.name === emotion.name);
                      return (
                        <CheckInChip pill key={emotion.name} label={emotion.name} selected={selected}
                          disabled={!selected && emotions.length >= MAX_CHECK_IN_FEELINGS}
                          onPress={() => {
                            haptics.tick();
                            dispatch({ type: "emotions", emotions: selected
                              ? emotions.filter((other) => other.name !== emotion.name)
                              : [...emotions, emotion] });
                          }} />
                      );
                    })}
                  </View>
                </>
              )}
              {(fieldConfig.context || fieldConfig.notes) && (
                <Pressable accessibilityRole="button" accessibilityLabel={details ? "Hide details" : "Add details"}
                  accessibilityState={{ expanded: details }} className="flex-row gap-2 items-center min-h-12"
                  onPress={() => dispatch({ type: "details" })}>
                  <Ionicons name={details ? "remove" : "add"} color={get("primary")} size={20} />
                  <Text style={link}>{details ? "Hide details" : "Add details"}</Text>
                </Pressable>
              )}
              {details && fieldConfig.context && (
                <ContextSentenceLines
                  options={{ at: contextOptions, with: contextWithOptions, doing: contextDoingOptions }}
                  values={{ at: contextTags[0] ?? null, with: draft.contextWith ?? null, doing: draft.contextDoing ?? null }}
                  onChange={(line, value) => dispatch({ type: "context", line, value })}
                />
              )}
              {details && fieldConfig.notes && (
                <Pressable testID="check-in-note-trigger" accessibilityRole="button"
                  accessibilityLabel={note.trim() ? "Edit note" : "Add a note (optional)"}
                  className="min-h-12 justify-center rounded-xl px-3" style={{ backgroundColor: get("surfaceAlt") }}
                  onPress={() => dispatch({ type: "sheet", sheet: "note" })}>
                  <Text style={link}>{note.trim() ? "Edit note" : "Add note"}</Text>
                  {!!note.trim() && <Text numberOfLines={2} style={{ color: get("text") }}>{note.trim()}</Text>}
                </Pressable>
              )}
            </View>
          </View>
          {children}
        </ScrollView>
        <View className="flex-row items-center gap-3 px-5 pt-2" style={{ backgroundColor: get("surface"), paddingBottom: bottomPadding }}>
          <Pressable accessibilityRole="button" accessibilityLabel="Clear" className="min-h-12 min-w-12 justify-center"
            disabled={!hasDraft || saving} accessibilityState={{ disabled: !hasDraft || saving }}
            onPress={() => dispatch({ type: "clear" })}>
            <Text style={[link, { color: get(hasDraft ? "primary" : "textSubtle") }]}>Clear</Text>
          </Pressable>
          <Pressable testID="check-in-keep" accessibilityRole="button" accessibilityLabel="Save check-in"
            disabled={saving || mood === null} accessibilityState={{ disabled: saving || mood === null }}
            onPress={keep} className="flex-1 min-h-14 items-center justify-center rounded-2xl"
            style={{ backgroundColor: get(mood === null ? "primaryBg" : "primary") }}>
            <Text style={[heading, { color: get(mood === null ? "textMuted" : "onPrimary") }]}>
              {saving ? "Saving…" : "Save check-in"}
            </Text>
          </Pressable>
        </View>
      </View>
      {activeSheet && <CheckInDetailSheet draft={draft} sheet={activeSheet} fieldConfig={fieldConfig}
        emotionOptions={emotionOptions} dispatch={dispatch} />}
    </>
  );
}
