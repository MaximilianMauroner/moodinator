import React, { useCallback, useImperativeHandle, useReducer, useRef, useState } from "react";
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
import { checkInReducer, EMPTY_CHECK_IN, type CheckInPart } from "./calmCheckInDraft";
import { useNoteDraft } from "./noteDraft";
import type { FeelingHistoryEntry } from "./feelingSuggestions";
import { CheckInContextChips } from "./CheckInContextChips";
import type { ContextLine } from "../../../domain/contextPhrases";
import { CheckInFeelings } from "./CheckInFeelings";
import { CheckInDetailSheet } from "./CheckInDetailSheet";
import { CheckInMoodStrip } from "./CheckInMoodStrip";
import { CheckInEnergy } from "./CheckInEnergy";
import { CheckInSwitch } from "./CheckInSwitch";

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

export function CalmCheckIn({
  fieldConfig, emotionOptions, history, contextOptions, contextWithOptions, contextDoingOptions, energyButtons, onKeep, onAddContext,
  header, landscape, onStart, children, scrollRef, refreshControl, bottomPadding = 12,
}: Props) {
  const { get } = useThemeColors();
  const [{ id, draft, sheet, part: chosenPart }, dispatch] = useReducer(checkInReducer, EMPTY_CHECK_IN);
  const { mood, energy, emotions, contextTags, contextWith = [], contextDoing = [] } = draft;
  const note = useNoteDraft();
  const [saving, setSaving] = useState(false);
  const savingRef = useRef(false);
  const activeSheet = sheet === "note" && !fieldConfig.notes ? null : sheet;
  const parts: CheckInPart[] = [];
  if (fieldConfig.emotions) parts.push("feelings");
  if (fieldConfig.context) parts.push("context");
  const firstPart = parts[0];
  const part = parts.includes(chosenPart) ? chosenPart : firstPart;
  const listRef = useRef<ScrollView>(null);
  const contentRef = useRef<View>(null);
  const partRef = useRef<View>(null);
  useImperativeHandle(scrollRef, () => listRef.current!, []);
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
      else if (part && firstPart && part !== firstPart) dispatch({ type: "part", part: firstPart });
      else return false;
      return true;
    });
    return () => subscription.remove();
  }, [activeSheet, firstPart, part]));

  const chooseMood = (level: number) => {
    if (!drafting) onStart?.();
    dispatch({ type: "mood", mood: level });
  };

  /** Opens a part and brings its start into view, from wherever the last one was scrolled to. */
  const showPart = (next: CheckInPart) => {
    dispatch({ type: "part", part: next });
    const content = contentRef.current;
    if (!content) return;
    partRef.current?.measureLayout(content, (_x, y) => {
      listRef.current?.scrollTo({ y: Math.max(0, y - 12), animated: !reducedMotion });
    });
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
        <ScrollView ref={listRef} innerViewRef={contentRef as React.RefObject<View>} refreshControl={refreshControl}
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
              <View ref={partRef}>
                {part === "feelings" && mood !== null && (
                  <CheckInFeelings options={emotionOptions} selected={emotions} mood={mood} energy={energy} history={history}
                    onChange={(emotions) => dispatch({ type: "emotions", emotions })} />
                )}
                {part === "context" && (
                  <View style={{ paddingTop: 12 }}>
                    <CheckInContextChips
                      options={{ at: contextOptions, with: contextWithOptions, doing: contextDoingOptions }}
                      values={{ at: contextTags, with: contextWith, doing: contextDoing }}
                      onChange={(line, tag, selected) => dispatch({ type: "context", id, line, tag, selected })}
                      onAdd={onAddContext}
                    />
                  </View>
                )}
              </View>
              </Reveal>
            </View>
          </View>
          {children}
        </ScrollView>
        {drafting && <Animated.View className="gap-2 px-4 pt-2"
          entering={reducedMotion ? undefined : FadeInDown.duration(motion.duration.slow)}
          exiting={reducedMotion ? undefined : FadeOut.duration(motion.duration.fast)}
          style={{ backgroundColor: get("background"), paddingBottom: bottomPadding }}>
          <CheckInSwitch parts={parts} active={part} onChange={showPart}
            counts={{ feelings: emotions.length, context: contextTags.length + contextWith.length + contextDoing.length }}
            note={fieldConfig.notes ? note : undefined} onNote={() => dispatch({ type: "sheet", sheet: "note" })} />
          <View className="flex-row items-center gap-2">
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
          </View>
        </Animated.View>}
      </View>
      {activeSheet && <CheckInDetailSheet mood={mood} note={note} sheet={activeSheet} fieldConfig={fieldConfig}
        dispatch={(action) => action.type === "mood" ? chooseMood(action.mood) : dispatch(action)} />}
    </>
  );
}
