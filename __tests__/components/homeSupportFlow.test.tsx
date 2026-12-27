import React from "react";
import { act, create, type ReactTestRenderer } from "react-test-renderer";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import type { MoodEntry, MoodEntryInput } from "@db/types";
import { createMockMoodEntry } from "../db/mockClient";
import { SUPPORT_HANDOFF_MS, SUPPORT_SHEET_DELAY_MS } from "@/lib/keepMoodTap";
import { toastService } from "@/services/toastService";

const mocks = vi.hoisted(() => ({
  detailedLabels: true,
  energy: false,
  useRings: false,
  energyButtons: undefined as boolean | undefined,
  lastEntry: undefined as MoodEntry | undefined,
  blur: undefined as (() => void) | undefined,
  alert: vi.fn(),
  support: vi.fn<(options: { onDecline?: () => void }) => void>(),
  navigate: vi.fn(),
  store: {
    setFilters: vi.fn(async () => {}),
    create: vi.fn<(input: MoodEntryInput) => Promise<MoodEntry>>(),
    refreshMoods: vi.fn(async () => {}),
    update: vi.fn(async () => {}),
    remove: vi.fn(async () => {}),
    updateTimestamp: vi.fn(async () => {}),
  },
}));

vi.mock("expo-router", () => ({
  useRouter: () => ({ navigate: mocks.navigate }),
  useFocusEffect: (effect: () => (() => void) | void) => { mocks.blur = effect() || undefined; },
}));
vi.mock("react-native", () => ({
  KeyboardAvoidingView: "KeyboardAvoidingView", View: "View", Pressable: "Pressable", RefreshControl: "RefreshControl", ScrollView: "ScrollView", Text: "Text",
  Alert: { alert: vi.fn() },
  Keyboard: { addListener: vi.fn(() => ({ remove: vi.fn() })) },
  Platform: { OS: "android", select: (values: Record<string, unknown>) => values.android ?? values.default },
}));
vi.mock("@/components/entry/CalmCheckIn", () => ({ CalmCheckIn: "CalmCheckIn" }));
vi.mock("@/components/entry/CheckInDock", () => ({ CheckInDock: "CheckInDock" }));
vi.mock("@/components/entry/WeatherMoodGrid", () => ({ WeatherMoodGrid: "WeatherPicker" }));
vi.mock("@expo/vector-icons/Ionicons", () => ({ default: "Ionicons" }));
vi.mock("@react-navigation/bottom-tabs", () => ({ useBottomTabBarHeight: () => 56 }));
vi.mock("react-native-gesture-handler", () => ({ GestureHandlerRootView: "GestureRoot" }));
vi.mock("react-native-safe-area-context", () => ({
  SafeAreaView: "SafeArea",
  useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }),
}));
vi.mock("@/components/ErrorBoundary", () => ({ ErrorBoundary: "ErrorBoundary" }));
vi.mock("@/components/ScreenErrorFallback", () => ({ createScreenErrorFallback: () => "ScreenFallback" }));
vi.mock("@/components/DateTimePickerModal", () => ({ DateTimePickerModal: "DateTimePicker" }));
vi.mock("@/components/MoodEntryModal", () => ({
  DetailedMoodEntryModal: "DetailedEntry", EditMoodEntryModal: "EditEntry", QuickEntryDetailModal: "QuickDetail",
}));
vi.mock("@/components/ui/EmptyState", () => ({ EmptyState: "EmptyState" }));
vi.mock("@/components/layout/ScreenBackgroundAccent", () => ({ ScreenBackgroundAccent: "Accent" }));
vi.mock("@/components/ui/TabSceneTransition", () => ({ TabSceneTransition: "Scene" }));
vi.mock("@/components/home", () => ({
  DetailedMoodButtonSelector: "DetailedPicker", HomeHeader: "HomeHeader", TodayNow: "TodayNow", EarlierToday: "EarlierToday",
}));
vi.mock("@/features/week/useWeekLandscape", () => {
  const today = { dayKey: "2026-10-04", date: new Date(2026, 9, 4), entries: [], lightest: null, heaviest: null, average: null };
  return { useWeekLandscape: () => ({ today, selected: today, week: 0, weekStatus: "loaded", loaded: true, error: null, reload: vi.fn(), showToday: vi.fn() }) };
});
vi.mock("@/features/week/WeekLandscape", () => ({ WeekLandscape: "WeekLandscape" }));
vi.mock("@/features/week/DayEntries", () => ({ DayEntries: "DayEntries" }));
vi.mock("@/shared/state/moodsStore", () => ({
  useMoodsStore: <T,>(select: (state: typeof mocks.store) => T) => select(mocks.store),
}));
vi.mock("@/hooks/useEntrySettings", () => ({
  useEntrySettings: () => ({
    showDetailedLabels: mocks.detailedLabels,
    checkInHand: "left",
    quickEntryPrefs: { useRings: mocks.useRings, energyButtons: mocks.energyButtons },
    quickEntryFieldConfig: { emotions: true, context: false, energy: mocks.energy, notes: false },
    detailedFieldConfig: { emotions: true, context: false, energy: mocks.energy, notes: false },
    emotionOptions: [], contextOptions: [], createEmotionOption: vi.fn(), createContextOption: vi.fn(),
  }),
}));
vi.mock("@/hooks/useColorScheme", () => ({ useColorScheme: () => "dark" }));
vi.mock("@/hooks/useMoodQuery", () => ({
  useMoodQuery: () => ({ data: mocks.lastEntry && { data: [mocks.lastEntry], total: 1, hasMore: false } }),
}));
vi.mock("@/services/moodQueries", () => ({ moodQueries: { recent: () => ({}) } }));
vi.mock("@/hooks/usePullToRefresh", () => ({ usePullToRefresh: () => ({ refreshing: false, onRefresh: vi.fn() }) }));
vi.mock("@/lib/haptics", () => ({ haptics: { commit: vi.fn(), reject: vi.fn() } }));
vi.mock("@/lib/showCrisisSupportAlert", () => ({ showCrisisSupportAlert: mocks.support }));
vi.mock("@/components/ui/AppAlert", () => ({ Alert: { alert: mocks.alert } }));
vi.mock("@/services/toastService", () => ({ toastService: { showKeptMood: vi.fn(), error: vi.fn() } }));

import HomeScreen from "@/app/(tabs)/index";

let renderer: ReactTestRenderer;
const host = (type: string) => renderer.root.findAll((node) => node.type === type)[0]!;

beforeEach(() => {
  vi.mocked(toastService.showKeptMood).mockClear();
  Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });
  vi.useFakeTimers();
  mocks.detailedLabels = true;
  mocks.energy = false;
  mocks.useRings = false;
  mocks.energyButtons = undefined;
  mocks.lastEntry = undefined;
  mocks.store.create.mockImplementation(async (input) => createMockMoodEntry({
    id: mocks.store.create.mock.calls.length, mood: input.mood,
  }));
});

afterEach(async () => {
  if (renderer) await act(async () => renderer.unmount());
  vi.useRealTimers();
});

it("opens History on the day whose list was shortened", async () => {
  mocks.detailedLabels = false;
  mocks.energy = true;
  await act(async () => { renderer = create(<HomeScreen />); });
  const day = { dayKey: "2026-10-02", date: new Date(2026, 9, 2) };
  await act(async () => host("DayEntries").props.onShowAll(day));
  expect(mocks.store.setFilters).toHaveBeenCalledExactlyOnceWith({
    startDate: new Date(2026, 9, 2).getTime(), endDate: new Date(2026, 9, 3).getTime() - 1,
  });
  expect(mocks.navigate).toHaveBeenCalledExactlyOnceWith("/history");
});

it.each(["DetailedPicker", "WeatherPicker"])("does not resume an old severe follow-up while a newer %s form is being filled", async (picker) => {
  mocks.detailedLabels = picker === "DetailedPicker";
  await act(async () => { renderer = create(<HomeScreen />); });
  await act(async () => host(picker).props[picker === "DetailedPicker" ? "onMoodPress" : "onPress"](9));
  await act(async () => { vi.advanceTimersByTime(SUPPORT_SHEET_DELAY_MS); });
  const oldDecline = mocks.support.mock.calls[0]![0].onDecline!;

  await act(async () => host(picker).props.onLongPress(4));
  expect(host("DetailedEntry").props.visible).toBe(true);
  await act(async () => {
    oldDecline();
    vi.advanceTimersByTime(SUPPORT_HANDOFF_MS * 2);
  });

  expect(host("QuickDetail").props.visible).toBe(false);
  expect(toastService.showKeptMood).not.toHaveBeenCalled();
  expect(host("DetailedEntry").props.visible).toBe(true);
  await act(async () => {
    await host("DetailedEntry").props.onSubmit({
      mood: 4, note: "", emotions: [], contextTags: [], energy: null, basedOnEntryId: null,
    });
    host("DetailedEntry").props.onClose();
  });
  // The severe tap kept its rating before support; the newer form saved the second entry.
  expect(mocks.store.create).toHaveBeenCalledTimes(2);
  expect(host("DetailedEntry").props.visible).toBe(false);
  expect(host("QuickDetail").props.visible).toBe(false);
  expect(toastService.showKeptMood).not.toHaveBeenCalled();
});


it.each(["TodayNow", "EarlierToday"])(
  "does not resume an old severe follow-up after a %s date or edit flow opens",
  async (overview) => {
    await act(async () => { renderer = create(<HomeScreen />); });
    await act(async () => host("DetailedPicker").props.onMoodPress(9));
    await act(async () => { vi.advanceTimersByTime(SUPPORT_SHEET_DELAY_MS); });
    const oldDecline = mocks.support.mock.calls[0]![0].onDecline!;
    const entry = createMockMoodEntry({ id: 100, mood: 4 });
    await act(async () => host(overview).props.onOpen(entry));
    expect(host("DateTimePicker").props.visible).toBe(true);
    await act(async () => {
      oldDecline();
      vi.advanceTimersByTime(SUPPORT_HANDOFF_MS * 2);
    });
    expect(host("QuickDetail").props.visible).toBe(false);
    expect(toastService.showKeptMood).not.toHaveBeenCalled();
  expect(toastService.showKeptMood).not.toHaveBeenCalled();
    expect(host("DateTimePicker").props.visible).toBe(true);
    await act(async () => host("DateTimePicker").props.onEdit(entry));
    expect(host("EditEntry").props.visible).toBe(true);
    expect(host("QuickDetail").props.visible).toBe(false);
    expect(toastService.showKeptMood).not.toHaveBeenCalled();
  expect(toastService.showKeptMood).not.toHaveBeenCalled();
  }
);

it("does not resume an old severe follow-up after Home loses focus", async () => {
  await act(async () => { renderer = create(<HomeScreen />); });
  await act(async () => host("DetailedPicker").props.onMoodPress(9));
  await act(async () => { vi.advanceTimersByTime(SUPPORT_SHEET_DELAY_MS); });
  const oldDecline = mocks.support.mock.calls[0]![0].onDecline!;
  await act(async () => {
    oldDecline();
    mocks.blur!();
    vi.advanceTimersByTime(SUPPORT_HANDOFF_MS * 2);
  });
  expect(host("QuickDetail").props.visible).toBe(false);
  expect(toastService.showKeptMood).not.toHaveBeenCalled();
});


it("uses the staged check-in only with energy on and detailed labels off, and keeps through the shared save path", async () => {
  mocks.energy = true;
  mocks.detailedLabels = false;
  mocks.useRings = true;
  mocks.lastEntry = createMockMoodEntry({ id: 7, mood: 3, energy: 8 });
  await act(async () => { renderer = create(<HomeScreen />); });
  expect(renderer.root.findAll((node) => node.type === "WeatherPicker")).toHaveLength(0);
  expect(host("CheckInDock").props).toMatchObject({ lastEntry: mocks.lastEntry, hand: "left" });
  const onKept = vi.fn();
  await act(async () => host("CheckInDock").props.onKeep({
    mood: 6, energy: 1, emotions: [], contextTags: ["Home"], note: "Rest", basedOnEntryId: null,
  }, onKept));
  expect(mocks.store.create).toHaveBeenCalledWith(expect.objectContaining({ mood: 6, energy: 1, note: "Rest" }));
  expect(onKept).toHaveBeenCalledTimes(1);
  expect(toastService.showKeptMood).toHaveBeenCalledTimes(1);
  const undo = vi.mocked(toastService.showKeptMood).mock.calls[0]![1]!;
  await undo();
  expect(mocks.store.remove).toHaveBeenCalledTimes(1);
  expect(host("QuickDetail").props.visible).toBe(false);
});


it.each([[undefined, false], [true, true]])("passes the energy button setting %s to the check-in", async (setting, shown) => {
  mocks.energy = true;
  mocks.detailedLabels = false;
  mocks.energyButtons = setting;
  await act(async () => { renderer = create(<HomeScreen />); });
  expect(host("CalmCheckIn").props.energyButtons).toBe(shown);
});

it.each([9, 10])("saves the full severe check-in %s before support and offers Undo after Not now", async (mood) => {
  mocks.energy = true;
  mocks.detailedLabels = false;
  let finish!: (entry: MoodEntry) => void;
  mocks.store.create.mockImplementationOnce(() => new Promise<MoodEntry>((resolve) => { finish = resolve; }));
  await act(async () => { renderer = create(<HomeScreen />); });
  const onKept = vi.fn();
  const values = {
    mood, energy: null, emotions: [{ name: "Sad", category: "negative" }],
    contextTags: ["My place"], note: "Need some rest", basedOnEntryId: null,
  };
  let pending!: Promise<void>;
  await act(async () => { pending = host("CalmCheckIn").props.onKeep(values, onKept); });
  expect(mocks.store.create).toHaveBeenCalledExactlyOnceWith(values);
  expect(onKept).not.toHaveBeenCalled();
  expect(mocks.support).not.toHaveBeenCalled();
  await act(async () => {
    finish(createMockMoodEntry({ mood }));
    await pending;
  });
  expect(onKept).toHaveBeenCalledTimes(1);
  expect(mocks.support).not.toHaveBeenCalled();
  expect(toastService.showKeptMood).not.toHaveBeenCalled();
  await act(async () => { vi.advanceTimersByTime(SUPPORT_SHEET_DELAY_MS); });
  expect(mocks.support).toHaveBeenCalledTimes(1);
  await act(async () => {
    mocks.support.mock.calls[0]![0].onDecline!();
    vi.advanceTimersByTime(SUPPORT_HANDOFF_MS);
  });
  expect(toastService.showKeptMood).toHaveBeenCalledTimes(1);
  expect(host("QuickDetail").props.visible).toBe(false);
  await vi.mocked(toastService.showKeptMood).mock.calls[0]![1]!();
  expect(mocks.store.remove).toHaveBeenCalledTimes(1);
});

// The app's own dialog closes when the app locks. The phone's dialog would stay above the lock screen.
it("reports a failed save in the app's own dialog", async () => {
  const log = vi.spyOn(console, "error").mockImplementation(() => {});
  mocks.store.create.mockRejectedValueOnce(new Error("disk full"));
  await act(async () => { renderer = create(<HomeScreen />); });
  await act(async () => host("DetailedPicker").props.onMoodPress(9));
  expect(mocks.alert).toHaveBeenCalledExactlyOnceWith("Save failed", expect.any(String));
  log.mockRestore();
});
