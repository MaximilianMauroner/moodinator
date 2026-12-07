import React, { useCallback, useEffect, useLayoutEffect, useMemo, useReducer, useRef, useState } from "react";
import {
  BackHandler,
  Keyboard,
  Pressable,
  ScrollView,
  Text,
  View,
} from "react-native";
import { useFocusEffect } from "expo-router";
import { Directions, Gesture, GestureDetector } from "react-native-gesture-handler";
import { Ionicons } from "@expo/vector-icons";
import Animated, { useAnimatedStyle, useSharedValue, withTiming } from "react-native-reanimated";
import type { Emotion, MoodEntry } from "@db/types";
import { useThemeColors } from "@/constants/colors";
import { getMoodRatingLabel } from "@/constants/moodScaleInterpretation";
import { typography } from "@/constants/typography";
import type { CheckInHand } from "@/lib/entrySettings";
import { useReducedMotion } from "@/hooks/useReducedMotion";
import {
  buildMoodEntrySubmitValues,
  type MoodEntryFieldConfig,
  type MoodEntryFormValues,
} from "./moodEntryDraft";
import {
  checkInReducer,
  checkInStages,
  checkInStartLevels,
  contextLineValue,
  EMPTY_CHECK_IN,
  MAX_CHECK_IN_FEELINGS,
  visibleCheckInStage,
  withLevels,
  type CheckInStage,
} from "./checkInDraft";
import { CheckInChip } from "./CheckInChip";
import { CheckInNoteSheet } from "./CheckInNoteSheet";
import { ContextSentenceLines } from "./ContextSentenceLines";
import { FeelingsMap } from "./FeelingsMap";
import { ThumbRings } from "./ThumbRings";

type Props = {
  fieldConfig: MoodEntryFieldConfig;
  emotionOptions: Emotion[];
  contextOptions: string[];
  contextWithOptions: string[];
  contextDoingOptions: string[];
  /** The newest entry. The rings rest at its mood and energy until a check-in starts. */
  lastEntry?: Pick<MoodEntry, "mood" | "moodScale" | "energy"> | null;
  hand: CheckInHand;
  onKeep: (values: MoodEntryFormValues, onKept: () => void) => Promise<void>;
  /** Called once per check-in, at the first change to a ring or the first tap on Next. */
  onStart?: () => void;
};

function getStageTitle(stage: CheckInStage, fieldConfig: MoodEntryFieldConfig): string {
  if (stage === "mood") return fieldConfig.energy ? "Mood and energy" : "Choose a mood";
  if (stage === "feelings") return "Choose feelings";
  return fieldConfig.context ? "Add context" : "Add a note";
}

function getNextStepLabel(next: CheckInStage, fieldConfig: MoodEntryFieldConfig): string {
  if (next === "feelings") return "Next · Feelings";
  return fieldConfig.context ? "Next · Context" : "Next · Note";
}

export function CheckInDock({
  fieldConfig,
  emotionOptions,
  contextOptions,
  contextWithOptions,
  contextDoingOptions,
  lastEntry,
  hand,
  onKeep,
  onStart,
}: Props) {
  const { get } = useThemeColors();
  const [state, dispatch] = useReducer(checkInReducer, EMPTY_CHECK_IN);
  const [saving, setSaving] = useState(false);
  const savingRef = useRef(false);
  const { draft } = state;
  const stages = checkInStages(fieldConfig);
  const stage = visibleCheckInStage(state.stage, stages);
  const previousStage = stages[stages.indexOf(stage) - 1];
  const nextStage = stages[stages.indexOf(stage) + 1];
  const startLevels = useMemo(() => checkInStartLevels(lastEntry), [lastEntry]);
  const levels = draft
    ? { mood: draft.mood, energy: draft.energy ?? startLevels.energy }
    : startLevels;
  const started = draft !== null;
  const onStartRef = useRef(onStart);
  useEffect(() => {
    onStartRef.current = onStart;
  });
  useEffect(() => {
    if (started) onStartRef.current?.();
  }, [started]);
  const activeSheet = state.sheet === "note" && fieldConfig.notes ? state.sheet : null;
  const reducedMotion = useReducedMotion();
  const opacity = useSharedValue(1);
  const stageStyle = useAnimatedStyle(() => ({ opacity: opacity.value }));
  useEffect(() => {
    if (reducedMotion) {
      opacity.value = 1;
      return;
    }
    opacity.value = 0;
    opacity.value = withTiming(1, { duration: 160 });
  }, [opacity, reducedMotion, stage]);
  const back = useCallback(() => {
    if (savingRef.current) return true;
    if (activeSheet) {
      Keyboard.dismiss();
      dispatch({ type: "sheet", sheet: null });
      return true;
    }
    if (!previousStage) return false;
    dispatch({ type: "stage", stage: previousStage });
    return true;
  }, [activeSheet, previousStage]);
  useFocusEffect(
    useCallback(() => {
      const subscription = BackHandler.addEventListener(
        "hardwareBackPress",
        back,
      );
      return () => subscription.remove();
    }, [back]),
  );

  const keep = async () => {
    if (savingRef.current) return;
    savingRef.current = true;
    setSaving(true);
    Keyboard.dismiss();
    try {
      await onKeep(
        buildMoodEntrySubmitValues(withLevels(draft, levels), fieldConfig),
        () => dispatch({ type: "clear" }),
      );
    } finally {
      savingRef.current = false;
      setSaving(false);
    }
  };
  const advance = () => {
    if (!draft) dispatch({ type: "levels", levels });
    if (nextStage) dispatch({ type: "stage", stage: nextStage });
    else void keep();
  };
  // A swipe moves between steps but never saves: Keep stays a deliberate tap.
  const swipeHandlers = useRef({ next: () => {}, back: () => {} });
  // Before paint, so a fling right after a step change uses the new step.
  useLayoutEffect(() => {
    swipeHandlers.current = {
      next: () => {
        if (nextStage && !savingRef.current) advance();
      },
      back: () => void back(),
    };
  });
  // Built once, so a render during a ring sweep does not rebuild the
  // native gesture handlers.
  const { swipe, mapOwns } = useMemo(() => {
    const left = Gesture.Fling().direction(Directions.LEFT).runOnJS(true).onEnd(() => swipeHandlers.current.next());
    const right = Gesture.Fling().direction(Directions.RIGHT).runOnJS(true).onEnd(() => swipeHandlers.current.back());
    const scroll = Gesture.Native();
    // A touch that starts on the feelings map moves the map, not the step or the sheet.
    return { swipe: Gesture.Race(left, right), mapOwns: { left, right, scroll } };
  }, []);
  const mapBlocks = useMemo(() => [mapOwns.left, mapOwns.right, mapOwns.scroll], [mapOwns]);
  const onLevels = useCallback(
    (next: { mood: number; energy: number }) => dispatch({ type: "levels", levels: next }),
    [],
  );
  const toggleFeeling = useCallback(
    (emotion: Emotion) => dispatch({ type: "toggleEmotion", emotion }),
    [],
  );
  const moodLabel = `${getMoodRatingLabel(levels.mood)} ${levels.mood}`;
  const title = getStageTitle(stage, fieldConfig);
  const primaryLabel = nextStage
    ? getNextStepLabel(nextStage, fieldConfig)
    : "Keep entry";
  const trimmedNote = draft ? draft.note.trim() : "";

  return (
    <>
      <View
        style={{ flexShrink: 1 }}
        pointerEvents={saving ? "none" : "auto"}
        accessibilityElementsHidden={activeSheet !== null}
        importantForAccessibility={activeSheet ? "no-hide-descendants" : "auto"}
      >
        {/* Before the check-in starts, the rings preview on their own. The
            bar appears once a ring moves or Next is tapped. */}
        {draft && (
          <View className="flex-row items-center gap-3 px-5 mb-2">
            <Text
              accessibilityRole="header"
              accessibilityLiveRegion="polite"
              style={[typography.titleMd, { flex: 1, color: get("text"), fontSize: 18, lineHeight: 24 }]}
            >
              {title}
            </Text>
            <View
              testID="check-in-steps"
              accessible
              accessibilityLabel={`Step ${stages.indexOf(stage) + 1} of ${stages.length}`}
              className="flex-row gap-1.5"
            >
              {stages.map((step) => (
                <View
                  key={step}
                  style={{
                    width: step === stage ? 16 : 6,
                    height: 6,
                    borderRadius: 3,
                    backgroundColor: get(step === stage ? "primary" : "border"),
                  }}
                />
              ))}
            </View>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Clear check-in"
              disabled={saving}
              hitSlop={8}
              onPress={() => dispatch({ type: "clear" })}
              className="items-center justify-center rounded-full"
              style={{ width: 36, height: 36, backgroundColor: get("surfaceAlt") }}
            >
              <Ionicons name="close" size={18} color={get("textMuted")} />
            </Pressable>
          </View>
        )}
        {draft && stage !== "mood" && (
          <View className="flex-row flex-wrap gap-2 px-5 mb-2">
            <CheckInChip
              label={`${moodLabel} · Change mood`}
              selected
              onPress={() => dispatch({ type: "stage", stage: "mood" })}
            />
            {fieldConfig.energy && (
              <CheckInChip
                label={`Energy ${levels.energy}/10 · Change energy`}
                onPress={() => dispatch({ type: "stage", stage: "mood" })}
              />
            )}
            {fieldConfig.emotions && stage !== "feelings" && (
              <CheckInChip
                label={`${draft.emotions.length ? draft.emotions.map((emotion) => emotion.name).join(", ") : "No feelings"} · Change feelings`}
                onPress={() => dispatch({ type: "stage", stage: "feelings" })}
              />
            )}
          </View>
        )}
        <GestureDetector gesture={swipe}>
          <View collapsable={false} style={{ flexShrink: 1 }}>
            {stage === "mood" ? (
              <Animated.View style={[{ flexShrink: 1, paddingHorizontal: 16 }, stageStyle]}>
                <ThumbRings
                  levels={levels}
                  showEnergy={fieldConfig.energy}
                  hand={hand}
                  onChange={onLevels}
                />
              </Animated.View>
            ) : (
              <GestureDetector gesture={mapOwns.scroll}>
              <ScrollView
                key={stage}
                keyboardShouldPersistTaps="handled"
                style={{ flexGrow: 0, flexShrink: 1 }}
                contentContainerStyle={{ paddingHorizontal: 20, paddingBottom: 8 }}
              >
                <Animated.View style={stageStyle}>
                  {stage === "feelings" && draft && (
                    <>
                      <Text
                        accessibilityLiveRegion="polite"
                        style={[typography.bodySm, { color: get("textMuted"), marginBottom: 8 }]}
                      >
                        {draft.emotions.length}/{MAX_CHECK_IN_FEELINGS} selected. Aim for 2–3, or
                        continue with fewer.
                      </Text>
                      <FeelingsMap
                        emotions={emotionOptions}
                        selected={draft.emotions}
                        mood={levels.mood}
                        energy={levels.energy}
                        onToggle={toggleFeeling}
                        blocks={mapBlocks}
                      />
                    </>
                  )}
                  {stage === "context" && draft && (
                    <>
                      {fieldConfig.context && (
                        <ContextSentenceLines
                          options={{ at: contextOptions, with: contextWithOptions, doing: contextDoingOptions }}
                          values={{
                            at: contextLineValue(draft, "at"),
                            with: contextLineValue(draft, "with"),
                            doing: contextLineValue(draft, "doing"),
                          }}
                          onChange={(line, value) => dispatch({ type: "contextLine", line, value })}
                        />
                      )}
                      {fieldConfig.notes && (
                        <View
                          style={{
                            marginTop: fieldConfig.context ? 10 : 0,
                            paddingTop: fieldConfig.context ? 10 : 0,
                            borderTopWidth: fieldConfig.context ? 1 : 0,
                            borderTopColor: get("borderSubtle"),
                            alignItems: trimmedNote ? "stretch" : "flex-start",
                          }}
                        >
                          <Pressable
                            testID="check-in-note-trigger"
                            onPress={() => dispatch({ type: "sheet", sheet: "note" })}
                            accessibilityRole="button"
                            accessibilityLabel={
                              trimmedNote ? "Edit note" : "Add a note (optional)"
                            }
                            className={
                              trimmedNote
                                ? "flex-row items-center gap-2.5 rounded-xl px-3.5 py-2.5"
                                : "flex-row items-center gap-2 rounded-xl px-3.5"
                            }
                            style={{
                              minHeight: 44,
                              borderWidth: 1,
                              borderColor: get(trimmedNote ? "primary" : "border"),
                              backgroundColor: get(
                                trimmedNote ? "primaryBg" : "surfaceAlt",
                              ),
                            }}
                          >
                            <Ionicons
                              name="document-text-outline"
                              size={16}
                              color={get(trimmedNote ? "primary" : "textSubtle")}
                            />
                            {trimmedNote ? (
                              <>
                                <View style={{ flex: 1, minWidth: 0 }}>
                                  <Text
                                    style={[
                                      typography.bodySm,
                                      { color: get("text"), fontWeight: "600" },
                                    ]}
                                  >
                                    Note
                                  </Text>
                                  <Text
                                    numberOfLines={2}
                                    style={[
                                      typography.bodySm,
                                      { color: get("textMuted"), marginTop: 2 },
                                    ]}
                                  >
                                    {trimmedNote}
                                  </Text>
                                </View>
                                <Text
                                  style={[
                                    typography.bodySm,
                                    { color: get("textSubtle") },
                                  ]}
                                >
                                  Edit
                                </Text>
                                <Ionicons
                                  name="chevron-forward"
                                  size={16}
                                  color={get("textSubtle")}
                                />
                              </>
                            ) : (
                              <Text
                                style={[
                                  typography.bodySm,
                                  { color: get("text"), fontWeight: "500" },
                                ]}
                              >
                                Add note
                              </Text>
                            )}
                          </Pressable>
                        </View>
                      )}
                    </>
                  )}
                </Animated.View>
              </ScrollView>
              </GestureDetector>
            )}
          </View>
        </GestureDetector>
        <View className="flex-row items-center gap-2 px-5 pt-2">
          {previousStage && (
            <CheckInChip label="Back" disabled={saving} onPress={back} />
          )}
          <Pressable
            testID={nextStage ? "check-in-next" : "check-in-keep"}
            accessibilityRole="button"
            accessibilityLabel={
              nextStage ? primaryLabel : `Keep ${moodLabel}`
            }
            accessibilityState={{ disabled: saving }}
            disabled={saving}
            onPress={advance}
            className="flex-1 items-center justify-center rounded-2xl px-3 py-3"
            style={{
              minHeight: 48,
              backgroundColor: get("primary"),
              opacity: saving ? 0.45 : 1,
            }}
          >
            <Text
              style={[
                typography.bodyMd,
                { color: get("onPrimary"), textAlign: "center" },
              ]}
            >
              {primaryLabel}
            </Text>
          </Pressable>
        </View>
      </View>
      {draft && activeSheet && (
        <CheckInNoteSheet draft={draft} dispatch={dispatch} />
      )}
    </>
  );
}
