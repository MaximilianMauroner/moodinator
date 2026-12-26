import { useCallback, useMemo, useState } from "react";

import { buildForecastDays, type ForecastDay } from "@/features/history/forecast";
import { useRecentMoodEntries } from "@/features/history/useRecentMoodEntries";
import { useMoodQuery } from "@/hooks/useMoodQuery";
import { moodQueries } from "@/services/moodQueries";
import { countWeeks, daysOfWeek, defaultDay } from "./weeks";

const WEEKS_PER_LOAD = 8;
const FIRST_LOAD = 4;

/**
 * The weeks behind Today's landscape. Week 0 ends today. Older weeks load
 * before the user reaches them, and entries already on screen stay there
 * while a longer range or a changed entry loads.
 */
export function useWeekLandscape() {
  const [loadedWeeks, setLoadedWeeks] = useState(FIRST_LOAD);
  const recent = useRecentMoodEntries(loadedWeeks * 7);
  const summary = useMoodQuery(moodQueries.summary(undefined));
  const [week, setWeek] = useState(0);
  const [pickedKey, setPickedKey] = useState<string | null>(null);

  /** The latest entries that were read, and how many weeks that read covered. */
  const [{ entries: held, weeks: heldWeeks }, setHeld] = useState({ entries: recent.entries, weeks: 0 });
  const [everLoaded, setEverLoaded] = useState(recent.loaded);
  if (recent.loaded && (held !== recent.entries || heldWeeks !== loadedWeeks)) {
    setHeld({ entries: recent.entries, weeks: loadedWeeks });
  }
  if (recent.loaded && !everLoaded) setEverLoaded(true);
  const summaryAnswered = summary.data !== undefined || summary.error !== null;
  const [everSummarized, setEverSummarized] = useState(summaryAnswered);
  if (summaryAnswered && !everSummarized) setEverSummarized(true);

  const days = useMemo(
    () => buildForecastDays(held, recent.asOf, loadedWeeks * 7),
    [held, recent.asOf, loadedWeeks],
  );
  const history = summary.data?.days;
  const weekCount = useMemo(() => countWeeks(history ?? held, recent.asOf), [history, held, recent.asOf]);

  const shownWeek = Math.min(week, weekCount - 1);
  const weekDays = useMemo(() => daysOfWeek(days, shownWeek), [days, shownWeek]);
  const selected: ForecastDay | undefined =
    weekDays.find((day) => day.dayKey === pickedKey) ?? defaultDay(weekDays, shownWeek);

  const showWeek = useCallback((next: number) => {
    const target = Math.max(0, Math.min(weekCount - 1, next));
    setWeek(target);
    setPickedKey(null);
    // Keep the two weeks before the target loaded, so a swipe never meets empty hills.
    if (target === 0) setLoadedWeeks(FIRST_LOAD);
    else if (target + 3 > loadedWeeks) setLoadedWeeks(target + WEEKS_PER_LOAD);
  }, [loadedWeeks, weekCount]);
  const showToday = useCallback(() => {
    setWeek(0);
    // Every save reads the loaded weeks again, so older ones do not stay loaded.
    setLoadedWeeks(FIRST_LOAD);
    setPickedKey(null);
  }, []);
  const { reload: reloadDays } = recent;
  const { error: summaryError, refresh: refreshSummary } = summary;
  const reload = useCallback(() => {
    reloadDays();
    if (summaryError !== null) void refreshSummary();
  }, [refreshSummary, reloadDays, summaryError]);
  const selectDay = useCallback((day: ForecastDay) => setPickedKey(day.dayKey), []);

  return {
    /** Newest first, starting today. */
    days,
    today: days[0]!,
    week: shownWeek,
    weekCount,
    selected: selected ?? days[0]!,
    /** Whether the days of the week on screen are known. Until then they must not be called empty. */
    weekStatus: shownWeek < heldWeeks ? "loaded" as const : recent.error ? "failed" as const : "loading" as const,
    /** Weeks that were read, counted back from this one. */
    knownWeeks: heldWeeks,
    /** The first entries and the length of the history are known. */
    ready: everLoaded && everSummarized,
    loaded: recent.loaded,
    error: recent.error,
    /** How far back the history goes is unknown, so older weeks may be missing. */
    historyFailed: summary.data === undefined && summary.error !== null,
    /** Reads the days again, and the length of the history if that failed. */
    reload,
    showWeek,
    showToday,
    selectDay,
  };
}

export type WeekLandscapeState = ReturnType<typeof useWeekLandscape>;
