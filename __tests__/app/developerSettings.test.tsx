import React from "react";
import { act, create, type ReactTestRenderer } from "react-test-renderer";
import { afterEach, expect, it, vi } from "vitest";

vi.mock("react-native", () => ({ View: "View", Text: "Text", ScrollView: "ScrollView" }));
vi.mock("react-native-safe-area-context", () => ({ SafeAreaView: "SafeAreaView" }));
vi.mock("expo-router", () => ({ Redirect: "Redirect" }));
vi.mock("@expo/vector-icons/Ionicons", () => ({ default: "Ionicons" }));
vi.mock("@/features/settings/components/SettingsPageHeader", () => ({ SettingsPageHeader: "SettingsPageHeader" }));
vi.mock("@/features/settings/components/SettingsSection", () => ({ SettingsSection: "SettingsSection" }));
vi.mock("@/features/settings/components/SettingRow", () => ({ SettingRow: "SettingRow" }));
vi.mock("@/features/settings/components/ToggleRow", () => ({ ToggleRow: "ToggleRow" }));
vi.mock("@/components/ui/AppAlert", () => ({ Alert: { alert: vi.fn() } }));
vi.mock("@/services/moodService", () => ({ moodService: {} }));
vi.mock("@/services/developerResetService", () => ({ resetDeveloperAppData: vi.fn() }));
vi.mock("@/features/onboarding", () => ({ useOnboardingStore: vi.fn() }));
vi.mock("@/features/appLock", () => ({ useAppLockStore: vi.fn() }));
vi.mock("@/shared/state/moodsStore", () => ({ useMoodsStore: vi.fn() }));
vi.mock("@/shared/state/settingsStore", () => ({
  useSettingsStore: (select: (state: { devOptionsEnabled: boolean }) => unknown) =>
    select({ devOptionsEnabled: true }),
}));

import DeveloperSettingsRoute from "@/app/settings/developer";

let renderer: ReactTestRenderer;
afterEach(async () => {
  if (renderer) await act(async () => renderer.unmount());
  vi.unstubAllGlobals();
});

it("shows the Developer testing and reset controls without Test Notification", async () => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  vi.stubGlobal("__DEV__", true);
  await act(async () => { renderer = create(<DeveloperSettingsRoute />); });

  const labels = renderer.root.findAllByType("SettingRow").map((row) => row.props.label);
  expect(labels).toContain("Add Sample Data");
  expect(labels).toContain("Reset Onboarding");
  expect(labels).toContain("Reset App to Setup");
  expect(labels).not.toContain("Test Notification");
});
