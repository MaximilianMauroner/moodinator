import React, { useCallback, useReducer, useRef, useState } from "react";
import { BackHandler, Pressable, ScrollView, Text, View } from "react-native";
import { useFocusEffect } from "expo-router";
import Animated, { FadeInDown, FadeOut } from "react-native-reanimated";
import Ionicons from "@expo/vector-icons/Ionicons";
import type { Emotion } from "@db/types";
import { useThemeColors } from "@/constants/colors";
import { getMoodRatingLabel } from "@/constants/moodScaleInterpretation";
import { CheckInSection } from "./CheckInSection";
import { Reveal } from "@/components/ui/Reveal";
import { motion } from "@/constants/motion";
import { typography } from "@/constants/typography";
import { useReducedMotion } from "@/hooks/useReducedMotion";
import { buildMoodEntrySubmitValues, type MoodEntryFieldConfig, type MoodEntryFormValues } from "./moodEntryDraft";
import { checkInReducer, EMPTY_CHECK_IN } from "./calmCheckInDraft";
import { useNoteDraft, useTrimmedNote, type NoteDraft } from "./noteDraft";
import type { FeelingHistoryEntry } from "./feelingSuggestions";
import { CheckInContextChips } from "./CheckInContextChips";
import type { ContextLine } from "../../../domain/contextPhrases";
import { CheckInFeelings } from "./CheckInFeelings";
import { CheckInDetailSheet } from "./CheckInDetailSheet";
import { CheckInMoodStrip } from "./CheckInMoodStrip";
import { CheckInEnergy } from "./CheckInEnergy";

type Props = {
  fieldConfig: MoodEntryFieldConfig;
  emotionOptions: Emotion[];
  /** Earlier entries, which put the feelings this person uses at this mood first. */
  history?: readonly FeelingHistoryEntry[];
  contextOptions: string[];
  contextWithOptions: string[];
  contextDoingOptions: string[];
  /** The − and + energy buttons, which Settings turns on. */
  energyButtons?: boolean;
  onKeep: (values: MoodEntryFormValues, onKept: () => void) => Promise<void>;
  /** Saves a new context option for a line; resolves to the stored tag. */
  onAddContext?: (line: ContextLine, name: string) => Promise<string | null>;
  header?: React.ReactNode;
  /**
   * Top of the card. Gets the chosen mood, or null while no check-in is being
   * filled in, and the mood on show, which follows a finger sliding over the levels.
   */
  landscape?: (mood: number | null, shownMood: number | null) => React.ReactNode;
  /** A check-in is always about now, so the screen returns to today when one starts. */
  onStart?: () => void;
  children?: React.ReactNode;
  scrollRef?: React.Ref<ScrollView>;
  refreshControl?: React.ComponentProps<typeof ScrollView>["refreshControl"];
  bottomPadding?: number;
};

/** Opens the note sheet and previews the note. */
function NoteTrigger({ note, onPress }: { note: NoteDraft; onPress: () => void }) {
  const { get } = useThemeColors();
  const text = useTrimmedNote(note);
  return (
    <Pressable testID="check-in-note-trigger" accessibilityRole="button"
      accessibilityLabel={text ? "Edit note" : "Add a note (optional)"}
      className="min-h-12 justify-center rounded-xl px-3" style={{ backgroundColor: get("surfaceAlt") }}
      onPress={onPress}>
      <Text style={[typography.bodySm, { color: get("primary"), fontWeight: "600" }]}>{text ? "Edit note" : "Add note"}</Text>
      {!!text && <Text numberOfLines={2} style={{ color: get("text") }}>{text}</Text>}
    </Pressable>
  );
}

export function CalmCheckIn({
  fieldConfig, emotionOptions, history, contextOptions, contextWithOptions, contextDoingOptions, energyButtons, onKeep, onAddContext,
  header, landscape, onStart, children, scrollRef, refreshControl, bottomPadding = 12,
}: Props) {
  const { get } = useThemeColors();
  const [{ id, draft, sheet, details }, dispatch] = useReducer(checkInReducer, EMPTY_CHECK_IN);
  const { mood, energy, emotions, contextTags } = draft;
  const note = useNoteDraft();
  const [saving, setSaving] = useState(false);
  const savingRef = useRef(false);
  const activeSheet = sheet === "note" && !fieldConfig.notes ? null : sheet;
  // The mood comes first; everything else about a check-in follows from it.
  const drafting = mood !== null;
  const [slidMood, setSlidMood] = useState<number | null>(null);
  const shownMood = slidMood ?? mood;
  const reducedMotion = useReducedMotion();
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

  const chooseMood = (level: number) => {
    if (!drafting) onStart?.();
    dispatch({ type: "mood", mood: level });
  };

  const clear = () => {
    note.setState("");
    dispatch({ type: "clear" });
  };

  const keep = async () => {
    if (mood === null || savingRef.current) return;
    savingRef.current = true;
    setSaving(true);
    try {
      await onKeep(buildMoodEntrySubmitValues({ ...draft, mood, note: note.getState() }, fieldConfig), clear);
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
          contentContainerStyle={{ paddingHorizontal: 16, paddingTop: 12, paddingBottom: drafting ? 12 : bottomPadding, gap: 12 }}>
          {header}
          <View style={{ backgroundColor: get("surface"), borderRadius: 26, overflow: "hidden" }}>
            {landscape?.(mood, shownMood)}
            <View style={{ paddingHorizontal: 16, paddingBottom: 6 }}>
              <CheckInSection
                title={shownMood === null ? "How is it now?" : "Mood"}
                value={shownMood === null ? undefined : `${getMoodRatingLabel(shownMood)} · ${shownMood}/10`}
                action="All moods"
                hint="Shows all eleven levels as large buttons with their names"
                onPress={() => dispatch({ type: "sheet", sheet: "mood" })}
              />
              <CheckInMoodStrip value={mood} onSlide={setSlidMood} onChange={chooseMood} />
              <Reveal open={drafting}>
              {fieldConfig.energy && (
                <CheckInEnergy value={energy} showButtons={energyButtons} onChange={(energy) => dispatch({ type: "energy", energy })} />
              )}
              {fieldConfig.emotions && mood !== null && (
                <CheckInFeelings options={emotionOptions} selected={emotions} mood={mood} energy={energy} history={history}
                  onChange={(emotions) => dispatch({ type: "emotions", emotions })} />
              )}
              {(fieldConfig.context || fieldConfig.notes) && (
                <Pressable accessibilityRole="button" accessibilityLabel={details ? "Hide details" : "Add details"}
                  accessibilityState={{ expanded: details }} className="flex-row justify-between items-center mt-3" style={{ minHeight: 48, borderTopWidth: 1, borderTopColor: get("borderSubtle") }}
                  onPress={() => dispatch({ type: "details" })}>
                  <Text style={link}>{details ? "Hide details" : "Add details"}</Text>
                  <Ionicons name={details ? "chevron-up" : "chevron-down"} color={get("primary")} size={17} />
                </Pressable>
              )}
              {details && fieldConfig.context && (
                <CheckInContextChips
                  options={{ at: contextOptions, with: contextWithOptions, doing: contextDoingOptions }}
                  values={{ at: contextTags, with: draft.contextWith ?? [], doing: draft.contextDoing ?? [] }}
                  onChange={(line, tag, selected) => dispatch({ type: "context", id, line, tag, selected })}
                  onAdd={onAddContext}
                />
              )}
              {details && fieldConfig.notes && (
                <NoteTrigger note={note} onPress={() => dispatch({ type: "sheet", sheet: "note" })} />
              )}
              </Reveal>
            </View>
          </View>
          {children}
        </ScrollView>
        {drafting && <Animated.View className="flex-row items-center gap-2 px-4 pt-2"
          entering={reducedMotion ? undefined : FadeInDown.duration(motion.duration.slow)}
          exiting={reducedMotion ? undefined : FadeOut.duration(motion.duration.fast)}
          style={{ backgroundColor: get("background"), paddingBottom: bottomPadding }}>
          <Pressable accessibilityRole="button" accessibilityLabel="Clear" className="items-center justify-center" style={{ minHeight: 52, minWidth: 70, borderRadius: 16, backgroundColor: get("surfaceAlt") }}
            disabled={saving} accessibilityState={{ disabled: saving }}
            onPress={clear}>
            <Text style={link}>Clear</Text>
          </Pressable>
          <Pressable testID="check-in-keep" accessibilityRole="button" accessibilityLabel="Save check-in"
            disabled={saving} accessibilityState={{ disabled: saving }}
            onPress={keep} className="flex-1 flex-row gap-2 items-center justify-center rounded-2xl"
            style={{ minHeight: 52, backgroundColor: get("primary") }}>
            <Ionicons name="checkmark" size={19} color={get("onPrimary")} />
            <Text style={[heading, { color: get("onPrimary") }]}>
              {saving ? "Saving…" : "Save check-in"}
            </Text>
          </Pressable>
        </Animated.View>}
      </View>
      {activeSheet && <CheckInDetailSheet mood={mood} note={note} sheet={activeSheet} fieldConfig={fieldConfig}
        dispatch={(action) => action.type === "mood" ? chooseMood(action.mood) : dispatch(action)} />}
    </>
  );
}
