import React from "react";
import { act, create, type ReactTestRenderer } from "react-test-renderer";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  back: vi.fn(),
  alert: vi.fn<(title: string, message?: string, buttons?: { text: string; onPress?: () => void }[]) => void>(),
  getInRange: vi.fn(),
  writeAsStringAsync: vi.fn(),
  deleteAsync: vi.fn(),
  isAvailableAsync: vi.fn(async () => true),
  shareAsync: vi.fn(async () => {}),
}));
vi.mock("react-native", () => ({
  ActivityIndicator: "ActivityIndicator", Pressable: "Pressable", ScrollView: "ScrollView", Switch: "Switch",
  Text: "Text", TouchableOpacity: "TouchableOpacity", View: "View",
  Platform: { OS: "android" }, StyleSheet: { create: <T,>(styles: T) => styles },
}));
vi.mock("react-native-safe-area-context", () => ({ SafeAreaView: "SafeAreaView" }));
vi.mock("expo-router", () => ({ useRouter: () => ({ back: mocks.back }) }));
vi.mock("@/components/ui/AppAlert", () => ({ Alert: { alert: mocks.alert } }));
vi.mock("@expo/vector-icons", () => ({ Ionicons: "Ionicons" }));
vi.mock("@expo/vector-icons/Ionicons", () => ({ default: "Ionicons" }));
vi.mock("nativewind", () => ({ useColorScheme: () => ({ colorScheme: "light" }) }));
vi.mock("@/components/ui/PrivateDateTimePicker", () => ({ PrivateDateTimePicker: "DatePicker" }));
vi.mock("expo-file-system/legacy", () => ({
  cacheDirectory: "file:///cache/",
  EncodingType: { UTF8: "utf8" },
  writeAsStringAsync: mocks.writeAsStringAsync,
  deleteAsync: mocks.deleteAsync,
}));
vi.mock("expo-sharing", () => ({
  isAvailableAsync: mocks.isAvailableAsync,
  shareAsync: mocks.shareAsync,
}));
vi.mock("expo-clipboard", () => ({}));
vi.mock("@/lib/therapyExportPrefs", () => ({
  getTherapyExportPrefs: vi.fn(async () => ({ fields: ["timestamp", "mood"] })),
  saveTherapyExportPrefs: vi.fn(async () => {}),
}));
vi.mock("@/services/moodService", () => ({ moodService: { getInRange: mocks.getInRange } }));
vi.mock("@/services/therapyExportService", () => ({ buildTherapyExportCsv: vi.fn() }));
vi.mock("@/constants/colors", () => ({ getThemedColor: () => "#000" }));

import TherapyExportScreen from "@/app/therapy-export";

let renderer: ReactTestRenderer;
const all = (type: string) => renderer.root.findAll((node) => (node.type as unknown) === type);
const labelled = (label: string) => renderer.root.findAll(
  (node) => typeof node.type === "string" && node.props.accessibilityLabel === label)[0];

const today = new Date(2026, 5, 10, 0, 30);

beforeEach(async () => {
  vi.useFakeTimers({ toFake: ["Date"], now: today });
  Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });
  await act(async () => { renderer = create(<TherapyExportScreen />); });
});
afterEach(async () => {
  vi.useRealTimers();
  await act(async () => renderer.unmount());
});

it("names every field switch", () => {
  expect(all("Switch").map((node) => [node.props.accessibilityLabel, node.props.value])).toEqual([
    ["Timestamp", true], ["Mood Rating", true], ["Emotions", false],
    ["Context Tags", false], ["Energy Level", false], ["Notes", false],
  ]);
});

it("says which time range is chosen", async () => {
  const ranges = () => all("Pressable").filter((node) => node.props.accessibilityRole === "radio");
  const chosen = () => ranges().map((node) => node.props.accessibilityState.selected);
  expect(chosen()).toEqual([true, false, false, false]);
  await act(async () => ranges()[2]!.props.onPress());
  expect(chosen()).toEqual([false, false, true, false]);
});

it("names the back, date and export buttons, and says when a report is being made", async () => {
  expect(labelled("Back to Settings")?.props.accessibilityRole).toBe("button");
  const custom = all("Pressable").filter((node) => node.props.accessibilityRole === "radio")[3]!;
  await act(async () => custom.props.onPress());
  expect(labelled("Start Date")?.props.accessibilityRole).toBe("button");
  expect(labelled("End Date")?.props).toMatchObject({ accessibilityRole: "button", accessibilityValue: { text: today.toLocaleDateString() } });

  const exportButton = () => labelled("Export CSV for Therapist")!;
  expect(exportButton().props).toMatchObject({ accessibilityRole: "button", accessibilityState: { disabled: false, busy: false } });
  mocks.getInRange.mockReturnValue(new Promise(() => {}));
  await act(async () => exportButton().props.onPress());
  await act(async () => mocks.alert.mock.calls[0]![2]!.find((button) => button.text === "Create report")!.onPress!());
  expect(exportButton().props.accessibilityState).toEqual({ disabled: true, busy: true });
});

it("uses local calendar dates in custom-range labels and exported CSV filename after midnight", async () => {
  const originalTz = process.env.TZ;
  process.env.TZ = "Europe/Vienna";
  vi.useFakeTimers();
  // 2026-06-10 00:30 CEST (2026-06-09 22:30 UTC)
  vi.setSystemTime(new Date("2026-06-09T22:30:00Z"));
  mocks.alert.mockReset();
  mocks.writeAsStringAsync.mockReset().mockResolvedValue(undefined);
  mocks.deleteAsync.mockReset().mockResolvedValue(undefined);
  mocks.getInRange.mockReset().mockResolvedValue([{ id: 1, mood: 3, timestamp: Date.parse("2026-06-09T22:30:00Z") }]);

  try {
    await act(async () => renderer.unmount());
    await act(async () => { renderer = create(<TherapyExportScreen />); });
    const custom = all("Pressable").filter((node) => node.props.accessibilityRole === "radio")[3]!;
    await act(async () => custom.props.onPress());

    const exportButton = labelled("Export CSV for Therapist")!;
    await act(async () => exportButton.props.onPress());
    expect(mocks.alert.mock.calls[0]?.[1]).toContain("2026-06-04 → 2026-06-10");

    await act(async () => mocks.alert.mock.calls[0]![2]!.find((button) => button.text === "Create report")!.onPress!());
    expect(mocks.writeAsStringAsync).toHaveBeenCalledWith(
      "file:///cache/therapy-export-2026-06-04-to-2026-06-10.csv",
      undefined,
      expect.anything()
    );
  } finally {
    vi.useRealTimers();
    if (originalTz === undefined) delete process.env.TZ;
    else process.env.TZ = originalTz;
  }
});

it("does not show an export error if cleaning up the temporary CSV fails after sharing", async () => {
  mocks.alert.mockReset();
  mocks.writeAsStringAsync.mockReset().mockResolvedValue(undefined);
  mocks.shareAsync.mockReset().mockResolvedValue(undefined);
  mocks.deleteAsync.mockReset().mockRejectedValueOnce(new Error("unlink failed"));
  mocks.getInRange.mockReset().mockResolvedValue([{ id: 1, mood: 3, timestamp: Date.parse("2026-06-10T12:00:00Z") }]);
  const warnSpy = vi.spyOn(console, "warn").mockImplementation(() => {});

  try {
    const exportButton = labelled("Export CSV for Therapist")!;
    await act(async () => exportButton.props.onPress());
    mocks.alert.mockClear();
    await act(async () => {
      await renderer.root.findByProps({ accessibilityLabel: "Export CSV for Therapist" }).props.onPress();
    });
    const confirmCall = mocks.alert.mock.calls[0]!;
    mocks.alert.mockClear();
    await act(async () => confirmCall[2]!.find((button) => button.text === "Create report")!.onPress!());

    expect(mocks.shareAsync).toHaveBeenCalledTimes(1);
    expect(mocks.alert).not.toHaveBeenCalledWith("Export failed", expect.anything());
  } finally {
    warnSpy.mockRestore();
  }
});

it("parses fractional SQLite DATETIME strings as UTC regardless of local timezone", async () => {
  const originalTz = process.env.TZ;
  process.env.TZ = "Europe/Vienna";
  try {
    const { parseStoredTimestamp } = await import("../../db/moods/serialization");
    expect(parseStoredTimestamp("2026-06-08 12:00:00.500")).toBe(Date.UTC(2026, 5, 8, 12, 0, 0, 500));
    expect(parseStoredTimestamp("2026-06-08 12:00:00.5")).toBe(Date.UTC(2026, 5, 8, 12, 0, 0, 500));
    expect(parseStoredTimestamp("2026-02-31 12:00:00.500")).toBeNull();
  } finally {
    if (originalTz === undefined) delete process.env.TZ;
    else process.env.TZ = originalTz;
  }
});
