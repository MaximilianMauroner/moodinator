import React from "react";
import { act, create, type ReactTestRenderer } from "react-test-renderer";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

vi.mock("react-native", () => ({
  RefreshControl: "RefreshControl", ScrollView: "ScrollView", Text: "Text", View: "View",
  Platform: { select: (values: Record<string, unknown>) => values.default },
}));
vi.mock("expo-router", () => ({ useFocusEffect: () => {} }));
vi.mock("@shopify/flash-list", () => ({
  FlashList: ({ ListHeaderComponent, data }: { ListHeaderComponent: React.ReactNode; data: unknown[] }) =>
    React.createElement("FlashList", { data }, ListHeaderComponent),
}));
vi.mock("react-native-gesture-handler", () => ({ GestureHandlerRootView: "GestureRoot" }));
vi.mock("react-native-safe-area-context", () => ({ SafeAreaView: "SafeArea" }));
vi.mock("@/components/ErrorBoundary", () => ({ ErrorBoundary: "ErrorBoundary" }));
vi.mock("@/components/ScreenErrorFallback", () => ({ createScreenErrorFallback: () => "ScreenFallback" }));
vi.mock("@/components/DateTimePickerModal", () => ({ DateTimePickerModal: "DateTimePicker" }));
vi.mock("@/components/DisplayMoodItem", () => ({ DisplayMoodItem: "MoodItem" }));
vi.mock("@/components/MoodEntryModal", () => ({ EditMoodEntryModal: "EditEntry" }));
vi.mock("@/components/calendar", () => ({ DayDetailModal: "DayDetail", MoodCalendar: "MoodCalendar" }));
vi.mock("@/components/home", () => ({ HistoryListHeader: "HistoryListHeader" }));
vi.mock("@/components/ui/EmptyState", () => ({ EmptyState: "EmptyState" }));
vi.mock("@/components/ui/LoadingSpinner", () => ({ LoadingSpinner: "LoadingSpinner" }));
vi.mock("@/components/ui/SegmentedControl", () => ({ SegmentedControl: "SegmentedControl" }));
vi.mock("@/components/ui/SettingsGearButton", () => ({ SettingsGearButton: "SettingsGear" }));
vi.mock("@/components/ui/TabSceneTransition", () => ({ TabSceneTransition: "Scene" }));
vi.mock("@/features/history/ActiveFilterChips", () => ({ ActiveFilterChips: "ActiveFilterChips" }));
vi.mock("@/features/history/ForecastCard", () => ({ ForecastCard: "ForecastCard" }));
vi.mock("@/features/history/HistoryFilterSheet", () => ({ HistoryFilterSheet: "HistoryFilterSheet" }));
vi.mock("@/features/history/useHistoryForecast", () => ({
  useHistoryForecast: () => ({ recent: { reload: vi.fn(), error: null, loaded: true }, days: [], selectedDay: null }),
}));
vi.mock("@/hooks/useColorScheme", () => ({ useColorScheme: () => "light" }));
vi.mock("@/hooks/useEntrySettings", () => ({ useEntrySettings: () => ({ quickEntryPrefs: {}, quickEntryFieldConfig: { energy: true } }) }));
vi.mock("@/hooks/useMoodItemActions", () => ({ useMoodItemActions: () => ({}) }));
vi.mock("@/hooks/useMoodModals", () => ({ useMoodModals: () => ({}) }));
vi.mock("@/hooks/usePullToRefresh", () => ({ usePullToRefresh: () => ({ refreshing: false }) }));
vi.mock("@/services/moodService", () => ({
  createMoodEntryWorkflow: () => ({}),
  moodService: { getPaginated: vi.fn(async () => ({ data: [{ id: 1 }], total: 1, hasMore: false })) },
}));

import HistoryScreen from "@/app/(tabs)/history";
import { dayFilter } from "@/features/history/filterModel";
import { useMoodsStore } from "@/shared/state/moodsStore";

let renderer: ReactTestRenderer;
const host = (type: string) => renderer.root.findAll((node) => (node.type as unknown) === type)[0];
beforeEach(() => { Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true }); });
afterEach(async () => { await act(async () => renderer.unmount()); });

it("shows the list of the day a link asks for, also when the calendar was open", async () => {
  await act(async () => { renderer = create(<HistoryScreen />); });
  const openCalendar = () => act(async () => host("SegmentedControl")!.props.onChange("month"));
  const day = dayFilter(new Date(2026, 9, 2));
  // The second link asks for the same day again.
  for (let visit = 0; visit < 2; visit++) {
    await openCalendar();
    expect(host("MoodCalendar")).toBeDefined();
    await act(async () => { await useMoodsStore.getState().setFilters({ ...day }); });
    expect(host("MoodCalendar")).toBeUndefined();
    expect(host("SegmentedControl")!.props.value).toBe("days");
    expect(host("ActiveFilterChips")).toBeDefined();
    expect(host("FlashList")!.props.data).toEqual([{ id: 1 }]);
  }
});
