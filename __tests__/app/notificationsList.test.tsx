import React from "react";
import { act, create, type ReactTestRenderer } from "react-test-renderer";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({ getAllNotifications: vi.fn(), focus: () => {} }));
vi.mock("react-native", () => ({
  View: "View", Text: "Text", Pressable: "Pressable", ScrollView: "ScrollView",
  Switch: "Switch", ActivityIndicator: "ActivityIndicator", Linking: {},
  AppState: { addEventListener: () => ({ remove: () => undefined }) },
}));
vi.mock("expo-router", async () => {
  const React = await import("react");
  return {
    Link: ({ children }: { children: React.ReactNode }) => children,
    useRouter: () => ({ back: vi.fn() }),
    useFocusEffect: (callback: () => void) => React.useEffect(() => {
      mocks.focus = callback;
      callback();
    }, [callback]),
  };
});
vi.mock("react-native-safe-area-context", () => ({ SafeAreaView: "SafeAreaView" }));
vi.mock("@expo/vector-icons", () => ({ Ionicons: "Ionicons" }));
vi.mock("@/components/ui/IconSymbol", () => ({ IconSymbol: "IconSymbol" }));
vi.mock("@/components/ui/AppAlert", () => ({ Alert: { alert: vi.fn() } }));
vi.mock("@/components/ErrorBoundary", () => ({ ErrorBoundary: ({ children }: { children: React.ReactNode }) => children }));
vi.mock("@/components/ScreenErrorFallback", () => ({ createScreenErrorFallback: () => "Fallback" }));
vi.mock("@/features/reminders/NoEntryReminderSettings", () => ({ NoEntryReminderSettings: "NoEntryReminderSettings" }));
vi.mock("@/hooks/useNotifications", () => ({
  getAllNotifications: mocks.getAllNotifications,
  deleteNotification: vi.fn(), updateNotification: vi.fn(), ensureMoodReminderScheduled: vi.fn(),
}));
vi.mock("@/constants/colors", () => ({
  useThemeColors: () => ({ isDark: false, get: () => "#000" }), getThemedColor: () => "#000",
}));
vi.mock("@/lib/haptics", () => ({ haptics: { tap: vi.fn(), tick: vi.fn(), reject: vi.fn() } }));
vi.mock("expo-localization", () => ({
  useLocales: () => [{ languageTag: "en-GB" }], useCalendars: () => [{ uses24hourClock: true }],
}));

import NotificationsScreen from "@/app/notifications";

let renderer: ReactTestRenderer;
const texts = () => renderer.root.findAllByType("Text").map((node) => [node.props.children].flat().join(""));
const addButton = () => renderer.root.findAllByProps({ accessibilityLabel: "Add new reminder" });
async function render() { await act(async () => { renderer = create(<NotificationsScreen />); }); }

beforeEach(() => { Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true }); });
afterEach(async () => { await act(async () => renderer.unmount()); });

describe("reminders list", () => {
  it("warns before replacement and shows the new reminder when the list regains focus", async () => {
    mocks.getAllNotifications.mockResolvedValue({ kind: "unreadable" });

    await render();

    expect(texts()).toContain("Reminders unavailable");
    expect(texts()).not.toContain("No repeating reminders yet");
    expect(texts()).toContain("Your saved reminders could not be read. Saving a new reminder will replace the entire list.");
    expect(addButton()).toHaveLength(1);
    expect(renderer.root.findByProps({ href: "/notifications/new?warned=1" }).findByProps({
      accessibilityLabel: "Add new reminder",
    })).toBe(addButton()[0]);

    mocks.getAllNotifications.mockResolvedValue({
      kind: "ok",
      notifications: [{ id: "new-id", title: "Morning", body: "Check in", hour: 9, minute: 0, enabled: true }],
    });
    await act(async () => mocks.focus());

    expect(texts()).not.toContain("Reminders unavailable");
    expect(texts()).toContain("Morning");
  });

  it("keeps the empty state and the add button for a readable empty list", async () => {
    mocks.getAllNotifications.mockResolvedValue({ kind: "ok", notifications: [] });

    await render();

    expect(texts()).toContain("No repeating reminders yet");
    expect(texts()).not.toContain("Reminders unavailable");
    expect(addButton()).not.toHaveLength(0);
  });
});
