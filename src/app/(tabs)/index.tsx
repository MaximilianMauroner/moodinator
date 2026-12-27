import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Keyboard, KeyboardAvoidingView, Platform, RefreshControl, ScrollView, Text, View } from "react-native";
import { useBottomTabBarHeight } from "@react-navigation/bottom-tabs";
import { useFocusEffect, useRouter } from "expo-router";
import { GestureHandlerRootView } from "react-native-gesture-handler";
import { SafeAreaView, useSafeAreaInsets } from "react-native-safe-area-context";

import { ErrorBoundary } from "@/components/ErrorBoundary";
import { createScreenErrorFallback } from "@/components/ScreenErrorFallback";
import { Alert } from "@/components/ui/AppAlert";
import { DateTimePickerModal } from "@/components/DateTimePickerModal";
import {
  DetailedMoodEntryModal,
  EditMoodEntryModal,
  QuickEntryDetailModal,
  MoodEntryFormValues,
} from "@/components/MoodEntryModal";
import { CalmCheckIn } from "@/components/entry/CalmCheckIn";
import { FEELING_HISTORY_LIMIT } from "@/components/entry/feelingSuggestions";
import { checkInMode } from "@/components/entry/checkInMode";
import { CheckInDock } from "@/components/entry/CheckInDock";
import { WeatherMoodGrid } from "@/components/entry/WeatherMoodGrid";
import { EmptyState } from "@/components/ui/EmptyState";
import { ScreenBackgroundAccent } from "@/components/layout/ScreenBackgroundAccent";
import { TabSceneTransition } from "@/components/ui/TabSceneTransition";
import { DetailedMoodButtonSelector, EarlierToday, HomeHeader, TodayNow } from "@/components/home";
import { getThemedColor, useThemeColors } from "@/constants/colors";
import { typography } from "@/constants/typography";

import { dayFilter } from "@/features/history/filterModel";
import type { ForecastDay } from "@/features/history/forecast";
import { DayEntries } from "@/features/week/DayEntries";
import { useWeekLandscape } from "@/features/week/useWeekLandscape";
import { WeekLandscape } from "@/features/week/WeekLandscape";
import { useMoodsStore } from "@/shared/state/moodsStore";
import { useEntrySettings } from "@/hooks/useEntrySettings";
import { useMoodQuery } from "@/hooks/useMoodQuery";
import { useMoodItemActions } from "@/hooks/useMoodItemActions";
import { useMoodModals } from "@/hooks/useMoodModals";
import { usePullToRefresh } from "@/hooks/usePullToRefresh";
import { haptics } from "@/lib/haptics";
import { beginMoodEntryFlow, keepMoodTap } from "@/lib/keepMoodTap";
import { showCrisisSupportAlert } from "@/lib/showCrisisSupportAlert";
import { moodQueries } from "@/services/moodQueries";
import { toastService } from "@/services/toastService";
import { addHomeTabDoublePressListener } from "@/lib/homeTabEvents";
import {
  commitThenRunPostCommitEffects,
  getMoodEntryPersistenceValues,
  updateMoodEntryOrThrow,
  updateMoodTimestampOrThrow,
} from "@/lib/moodEntryPersistence";

const HomeErrorFallback = createScreenErrorFallback("Home");
const CONTENT_HORIZONTAL_PADDING = 16;

/**
 * Today: where you are now and a short view of the day on top, and the
 * check-in docked above the tabs, within thumb reach. The full list of
 * entries lives in History.
 */
function HomeScreenContent() {
  const { isDark, get } = useThemeColors();
  const router = useRouter();
  const tabBarHeight = useBottomTabBarHeight();
  const insets = useSafeAreaInsets();
  const [androidKeyboardHeight, setAndroidKeyboardHeight] = useState(0);

  useEffect(() => {
    if (Platform.OS !== "android") return;
    const show = Keyboard.addListener("keyboardDidShow", (event) => {
      setAndroidKeyboardHeight(event.endCoordinates.height);
    });
    const hide = Keyboard.addListener("keyboardDidHide", () => {
      setAndroidKeyboardHeight(0);
    });
    return () => {
      show.remove();
      hide.remove();
    };
  }, []);

  const refreshMoods = useMoodsStore((state) => state.refreshMoods);
  const setHistoryFilters = useMoodsStore((state) => state.setFilters);
  const createMood = useMoodsStore((state) => state.create);
  const updateMood = useMoodsStore((state) => state.update);
  const removeMood = useMoodsStore((state) => state.remove);
  const updateMoodTimestamp = useMoodsStore((state) => state.updateTimestamp);

  const landscape = useWeekLandscape();
  const { today, reload: reloadDays } = landscape;
  // Newest first.
  const todayEntries = useMemo(() => [...today.entries].reverse(), [today.entries]);
  const [latest, ...earlier] = todayEntries;
  const recentEntries = useMoodQuery(moodQueries.recent(FEELING_HISTORY_LIMIT)).data?.data;
  const lastEntry = recentEntries?.[0];

  const scrollRef = useRef<ScrollView>(null);
  const refreshToday = useCallback(async () => {
    reloadDays();
    await refreshMoods();
  }, [refreshMoods, reloadDays]);
  const { refreshing, onRefresh: handlePullToRefresh } = usePullToRefresh(refreshToday);

  const entrySettings = useEntrySettings();
  const tapStateRef = useRef({ inFlight: false, generation: 0 });
  const invalidateEntryFlow = useCallback(() => {
    beginMoodEntryFlow(tapStateRef.current);
  }, []);
  const modals = useMoodModals(invalidateEntryFlow);
  const { handleDeleteMood } = useMoodItemActions({ setEditingEntry: modals.setEditingEntry });
  useFocusEffect(useCallback(() => invalidateEntryFlow, [invalidateEntryFlow]));

  const handleEditEntrySave = useCallback(
    async (values: MoodEntryFormValues) => {
      if (!modals.editingEntry) return;
      await updateMoodEntryOrThrow(updateMood, modals.editingEntry, values);
    },
    [modals.editingEntry, updateMood]
  );

  const handleDateTimeSave = useCallback(
    async (moodId: number, newTimestamp: number, utcOffsetMinutes?: number | null) => {
      await updateMoodTimestampOrThrow(updateMoodTimestamp, moodId, newTimestamp, utcOffsetMinutes);
    },
    [updateMoodTimestamp]
  );

  const scrollToTop = useCallback(() => {
    scrollRef.current?.scrollTo({ y: 0, animated: true });
  }, []);

  const handleEntrySave = useCallback(async (values: MoodEntryFormValues) => {
    beginMoodEntryFlow(tapStateRef.current);
    await commitThenRunPostCommitEffects(
      () => createMood(getMoodEntryPersistenceValues(values)),
      [scrollToTop],
    );
  }, [createMood, scrollToTop]);

  const quickFields = entrySettings.quickEntryFieldConfig;
  const mode = checkInMode(entrySettings);
  const calm = mode === "calm";
  const offersDetailAfterKeep =
    quickFields.emotions || quickFields.context || quickFields.energy || quickFields.notes;

  const handleMoodTap = useCallback(
    (mood: number, values?: MoodEntryFormValues, onKept?: () => void) =>
      keepMoodTap(mood, {
        state: tapStateRef.current,
        create: createMood,
        afterCommit: onKept ? [scrollToTop, onKept] : [scrollToTop],
        values,
        offersDetail: offersDetailAfterKeep,
        openDetail: modals.setQuickMood,
        showUndoToast: (entry) =>
          toastService.showKeptMood(entry, async () => {
            await removeMood(entry.id);
          }),
        showSupport: (onDecline) => showCrisisSupportAlert({ onDecline }),
        feedback: haptics,
        onSaveError: (error) => {
          console.error("Failed to save mood entry:", error);
          Alert.alert("Save failed", "Unable to save your entry. Please try again.");
        },
      }),
    [createMood, modals.setQuickMood, offersDetailAfterKeep, removeMood, scrollToTop]
  );

  useEffect(
    () =>
      addHomeTabDoublePressListener(() => {
        scrollToTop();
        void handlePullToRefresh();
      }),
    [handlePullToRefresh, scrollToTop]
  );

  const showHistory = useCallback(() => router.navigate("/history"), [router]);
  const showDayInHistory = useCallback((day: ForecastDay) => {
    void setHistoryFilters(dayFilter(day.date));
    showHistory();
  }, [setHistoryFilters, showHistory]);

  // iOS draws the tab bar over the scene, so the dock pads for it there.
  const dockBottomPadding = 12 + (Platform.OS === "ios" ? tabBarHeight : 0);
  // Android reports IME height without the bottom inset. The scene ends above the tabs.
  const keyboardOverlap = androidKeyboardHeight > 0
    ? Math.max(0, androidKeyboardHeight + insets.bottom - tabBarHeight)
    : 0;

  const refreshControl = (
    <RefreshControl
      refreshing={refreshing}
      onRefresh={handlePullToRefresh}
      tintColor={getThemedColor("primary", isDark)}
      colors={[getThemedColor("primary", isDark)]}
      progressBackgroundColor={getThemedColor("surface", isDark)}
    />
  );
  // An older week that is not read yet says so itself. Its failed read is not about today.
  const olderWeekUnknown = calm && landscape.week > 0 && landscape.weekStatus !== "loaded";
  const todaySummary = (
    <>
      {landscape.error && !latest && !olderWeekUnknown ? (
        <EmptyState
          icon="warning-outline"
          tone="coral"
          title="Today's entries could not load"
          description="Your local mood history is still on this device. Try loading it again."
          actionLabel="Try Again"
          onAction={reloadDays}
        />
      ) : calm ? (
        <DayEntries day={landscape.selected} isToday={landscape.selected === today}
          status={landscape.weekStatus} onRetry={reloadDays} onOpen={modals.openDateModal}
          onShowAll={showDayInHistory} onShowToday={landscape.showToday} />
      ) : (
        <TodayNow latest={latest} loaded={landscape.loaded} onOpen={modals.openDateModal} />
      )}
      {!calm && <EarlierToday entries={earlier} onOpen={modals.openDateModal} onShowAll={showHistory} />}
      {landscape.error && latest && !olderWeekUnknown ? (
        <EmptyState
          icon="warning-outline"
          tone="coral"
          title="Today's entries could not refresh"
          description={landscape.error}
          actionLabel="Try again"
          onAction={reloadDays}
        />
      ) : null}
    </>
  );

  return (
    <>
      <GestureHandlerRootView style={{ flex: 1 }}>
        <SafeAreaView className="flex-1 bg-paper-100 dark:bg-paper-900" edges={["top", "left", "right"]}>
          <KeyboardAvoidingView style={{ flex: 1, marginBottom: keyboardOverlap }} behavior={Platform.OS === "ios" ? "padding" : undefined}>
            {!calm && <ScreenBackgroundAccent density="compact" />}
            {calm ? (
              <CalmCheckIn
                energyButtons={entrySettings.quickEntryPrefs.energyButtons === true}
                scrollRef={scrollRef}
                refreshControl={refreshControl}
                header={<HomeHeader />}
                landscape={(mood, shownMood) => <WeekLandscape state={landscape} draftMood={mood} shownMood={shownMood} />}
                onStart={landscape.showToday}
                history={recentEntries}
                bottomPadding={dockBottomPadding}
                fieldConfig={quickFields}
                emotionOptions={entrySettings.emotionOptions}
                contextOptions={entrySettings.contextOptions}
                contextWithOptions={entrySettings.contextWithOptions}
                contextDoingOptions={entrySettings.contextDoingOptions}
                onKeep={(values, onKept) => handleMoodTap(values.mood, values, onKept)}
                onAddContext={async (line, name) =>
                  (await entrySettings.createContextOption(name, line))?.value ?? null
                }
              >
                {todaySummary}
              </CalmCheckIn>
            ) : (
              <>
                <ScrollView
                  ref={scrollRef}
                  style={{ flex: 1 }}
                  contentContainerStyle={{ padding: CONTENT_HORIZONTAL_PADDING, gap: 18 }}
                  refreshControl={refreshControl}
                >
                  <HomeHeader />
                  {todaySummary}
                </ScrollView>
                <View
                  style={{
                    // The Detailed list always fills its cap, so a lower cap leaves room for today's entries.
                    // The check-in steps need the room for the feelings map; the screen above still scrolls.
                    maxHeight:
                      keyboardOverlap > 0 ? "100%" : entrySettings.showDetailedLabels ? "50%" : mode === "rings" ? "85%" : "65%",
                    flexShrink: 1,
                    backgroundColor: get("surface"),
                    borderTopLeftRadius: 24,
                    borderTopRightRadius: 24,
                    borderTopWidth: 1,
                    borderColor: get("border"),
                    paddingTop: 14,
                    paddingBottom: dockBottomPadding,
                  }}
                >
                  {mode === "rings" ? (
                    <CheckInDock
                      fieldConfig={quickFields}
                      emotionOptions={entrySettings.emotionOptions}
                      contextOptions={entrySettings.contextOptions}
                      contextWithOptions={entrySettings.contextWithOptions}
                      contextDoingOptions={entrySettings.contextDoingOptions}
                      lastEntry={lastEntry}
                      hand={entrySettings.checkInHand}
                      onKeep={(values, onKept) => handleMoodTap(values.mood, values, onKept)}
                    />
                  ) : (
                    <>
                      <Text accessibilityRole="header" style={[typography.titleMd, { color: get("text"), fontSize: 18, lineHeight: 24, marginHorizontal: 20, marginBottom: 10 }]}>
                        How is it now?
                      </Text>
                      <ScrollView
                        style={{ flexGrow: 0, flexShrink: 1 }}
                        contentContainerStyle={{ paddingHorizontal: 12 }}
                        showsVerticalScrollIndicator
                        scrollIndicatorInsets={{ right: 0 }}
                      >
                        {entrySettings.showDetailedLabels ? (
                          <DetailedMoodButtonSelector onMoodPress={handleMoodTap} onLongPress={modals.handleLongPress} />
                        ) : (
                          <WeatherMoodGrid size="dock" onPress={handleMoodTap} onLongPress={modals.handleLongPress} />
                        )}
                      </ScrollView>
                    </>
                  )}
                </View>
              </>
            )}
          </KeyboardAvoidingView>
        </SafeAreaView>
      </GestureHandlerRootView>

      {modals.showDateModal && (
        <DateTimePickerModal
          visible={modals.showDateModal}
          mood={modals.selectedMood}
          onClose={modals.closeDateModal}
          onSave={handleDateTimeSave}
          onEdit={(mood) => {
            modals.closeDateModal();
            modals.setEditingEntry(mood);
          }}
          onDelete={handleDeleteMood}
        />
      )}
      <QuickEntryDetailModal
        visible={modals.quickMood !== null}
        initialMood={modals.quickMood ?? modals.pendingMood}
        emotionOptions={entrySettings.emotionOptions}
        contextOptions={entrySettings.contextOptions}
        fieldConfig={entrySettings.quickEntryFieldConfig}
        onClose={modals.closeQuickEntry}
        onSubmit={handleEntrySave}
        onCreateEmotion={entrySettings.createEmotionOption}
        onCreateContextTag={entrySettings.createContextOption}
      />
      <DetailedMoodEntryModal
        visible={modals.detailedEntryVisible}
        initialMood={modals.pendingMood}
        emotionOptions={entrySettings.emotionOptions}
        contextOptions={entrySettings.contextOptions}
        fieldConfig={entrySettings.detailedFieldConfig}
        onClose={modals.closeDetailedEntry}
        onSubmit={handleEntrySave}
        onCreateEmotion={entrySettings.createEmotionOption}
        onCreateContextTag={entrySettings.createContextOption}
      />
      <EditMoodEntryModal
        visible={Boolean(modals.editingEntry)}
        initialMood={modals.editingInitialValues?.mood ?? modals.pendingMood}
        emotionOptions={entrySettings.emotionOptions}
        contextOptions={entrySettings.contextOptions}
        contextWithOptions={entrySettings.contextWithOptions}
        contextDoingOptions={entrySettings.contextDoingOptions}
        fieldConfig={entrySettings.detailedFieldConfig}
        initialValues={modals.editingInitialValues}
        currentEntryId={modals.editingEntry?.id}
        onClose={modals.closeEditEntry}
        onSubmit={handleEditEntrySave}
        onCreateEmotion={entrySettings.createEmotionOption}
        onCreateContextTag={entrySettings.createContextOption}
      />
    </>
  );
}

export default function HomeScreen() {
  return (
    <ErrorBoundary FallbackComponent={HomeErrorFallback}>
      <TabSceneTransition>
        <HomeScreenContent />
      </TabSceneTransition>
    </ErrorBoundary>
  );
}
