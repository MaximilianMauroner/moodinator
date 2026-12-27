import React from "react";
import AsyncStorage from "@react-native-async-storage/async-storage";
import { act, create, type ReactTestRenderer } from "react-test-renderer";
import { afterEach, expect, it, vi } from "vitest";

vi.mock("react-native", () => ({ View: "View", Text: "Text", ScrollView: "ScrollView" }));
vi.mock("react-native-safe-area-context", () => ({ SafeAreaView: "SafeAreaView" }));
vi.mock("@expo/vector-icons/Ionicons", () => ({ default: "Ionicons" }));
vi.mock("@/features/settings/components/SettingsPageHeader", () => ({ SettingsPageHeader: "SettingsPageHeader" }));
vi.mock("@/features/settings/components/SettingsSection", () => ({ SettingsSection: "SettingsSection" }));
vi.mock("@/features/settings/components/ToggleRow", () => ({ ToggleRow: "ToggleRow" }));
vi.mock("@/lib/haptics", () => ({ setHapticsEnabled: vi.fn() }));

import QuickEntrySettingsScreen from "@/app/settings/quick-entry";
import { useSettingsStore } from "@/shared/state/settingsStore";

let renderer: ReactTestRenderer;
const toggle = () => renderer.root.findAllByType("ToggleRow")
  .find((row) => row.props.title === "Energy − and + buttons")!;

afterEach(async () => {
  await act(async () => renderer.unmount());
  vi.unstubAllGlobals();
});

it("keeps the energy buttons off until turned on, and remembers it across a reload", async () => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  await AsyncStorage.clear();
  await useSettingsStore.getState().hydrate();
  await act(async () => { renderer = create(<QuickEntrySettingsScreen />); });
  expect(toggle().props.value).toBe(false);

  await act(async () => toggle().props.onChange(true));
  expect(toggle().props.value).toBe(true);

  await act(async () => useSettingsStore.setState({ quickEntryPrefs: { ...useSettingsStore.getState().quickEntryPrefs, energyButtons: undefined } }));
  await act(async () => useSettingsStore.getState().hydrate());
  expect(toggle().props.value).toBe(true);
});
