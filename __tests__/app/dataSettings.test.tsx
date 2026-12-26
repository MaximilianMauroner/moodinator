import React from "react";
import { act, create, type ReactTestRenderer } from "react-test-renderer";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  alert: vi.fn(),
  getBackupInfo: vi.fn(),
  getBackupFolder: vi.fn(),
  setBackupFolder: vi.fn(),
  requestDirectoryPermissionsAsync: vi.fn(),
  getAutomaticBackupsAllowed: vi.fn(),
  setAutomaticBackupsAllowed: vi.fn(),
}));
const platform = vi.hoisted(() => ({ OS: "android" }));

vi.mock("react-native", () => ({
  View: "View",
  Text: "Text",
  ScrollView: "ScrollView",
  TouchableOpacity: "TouchableOpacity",
  ActivityIndicator: "ActivityIndicator",
  Platform: platform,
}));
vi.mock("react-native-safe-area-context", () => ({ SafeAreaView: "SafeAreaView" }));
vi.mock("nativewind", () => ({ useColorScheme: () => ({ colorScheme: "dark" }) }));
vi.mock("@expo/vector-icons/Ionicons", () => ({ default: "Ionicons" }));
vi.mock("expo-document-picker", () => ({ getDocumentAsync: vi.fn() }));
vi.mock("expo-file-system/legacy", () => ({
  StorageAccessFramework: { requestDirectoryPermissionsAsync: mocks.requestDirectoryPermissionsAsync },
}));
vi.mock("@/features/settings/components/SettingsPageHeader", () => ({ SettingsPageHeader: "SettingsPageHeader" }));
vi.mock("@/features/settings/components/SettingsSection", () => ({ SettingsSection: "SettingsSection" }));
vi.mock("@/features/settings/components/SettingRow", () => ({ SettingRow: "SettingRow" }));
vi.mock("@/features/settings/components/ToggleRow", () => ({ ToggleRow: "ToggleRow" }));
vi.mock("@/features/settings/components/ExportModal", () => ({ ExportModal: "ExportModal" }));
vi.mock("@/constants/colors", () => ({ getThemedColor: () => "#000" }));
vi.mock("@/components/ui/AppAlert", () => ({ Alert: { alert: mocks.alert } }));
vi.mock("@/services/dataPortabilityService", () => ({
  dataPortabilityService: {
    getBackupInfo: mocks.getBackupInfo,
    getBackupFolder: mocks.getBackupFolder,
    setBackupFolder: mocks.setBackupFolder,
    getAutomaticBackupsAllowed: mocks.getAutomaticBackupsAllowed,
    setAutomaticBackupsAllowed: mocks.setAutomaticBackupsAllowed,
  },
}));

import DataSettingsScreen from "@/app/settings/data";

let renderer: ReactTestRenderer;
const backupFolderRow = () => renderer.root.findByProps({ label: "Backup Folder" });

async function selectNewFolder() {
  await act(async () => {
    renderer = create(<DataSettingsScreen />);
  });
  mocks.requestDirectoryPermissionsAsync.mockResolvedValue({
    granted: true,
    directoryUri: "content://provider/tree/NewFolder",
  });
  await act(async () => backupFolderRow().props.onPress());
}

beforeEach(() => {
  Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });
  Object.values(mocks).forEach((mock) => mock.mockReset());
  platform.OS = "android";
  mocks.getAutomaticBackupsAllowed.mockResolvedValue(false);
  vi.spyOn(console, "error").mockImplementation(() => {});
  mocks.setBackupFolder.mockResolvedValue(undefined);
  mocks.getBackupInfo.mockResolvedValueOnce({ count: 2, latestBackup: null });
  mocks.getBackupFolder.mockResolvedValueOnce("content://provider/tree/OldFolder");
});

afterEach(async () => {
  if (renderer) await act(async () => renderer.unmount());
  vi.restoreAllMocks();
});

describe("backup folder selection", () => {
  it("keeps the saved folder on cold mount when backups cannot be read", async () => {
    mocks.getBackupInfo.mockReset();
    mocks.getBackupInfo.mockRejectedValueOnce(new Error("Provider I/O error"));

    await act(async () => {
      renderer = create(<DataSettingsScreen />);
    });

    expect(backupFolderRow().props.subLabel).toBe("Location: OldFolder");
    expect(
      renderer.root.findAllByType("Text").some((node) => node.props.children === "Could not read backups")
    ).toBe(true);
    expect(renderer.root.findByProps({ label: "Backup Status" }).props.subLabel)
      .toBe("Check folder access, then retry");
    expect(mocks.setBackupFolder).not.toHaveBeenCalled();
    expect(mocks.requestDirectoryPermissionsAsync).not.toHaveBeenCalled();
    expect(mocks.alert).not.toHaveBeenCalled();
  });

  it("reports success after the new folder is read", async () => {
    mocks.getBackupInfo.mockResolvedValueOnce({ count: 0, latestBackup: null });
    mocks.getBackupFolder.mockResolvedValueOnce("content://provider/tree/NewFolder");

    await selectNewFolder();

    expect(mocks.alert).toHaveBeenCalledExactlyOnceWith("Backup Folder Selected", expect.any(String));
  });

  it("shows the new folder without a success message when the folder cannot be read", async () => {
    mocks.getBackupInfo.mockRejectedValueOnce(new Error("Provider I/O error"));
    mocks.getBackupFolder.mockResolvedValueOnce("content://provider/tree/NewFolder");

    await selectNewFolder();

    expect(mocks.setBackupFolder).toHaveBeenCalledExactlyOnceWith("content://provider/tree/NewFolder");
    expect(mocks.alert).toHaveBeenCalledExactlyOnceWith("Could Not Read Backups", expect.any(String));
    expect(backupFolderRow().props.subLabel).toBe("Location: NewFolder");
  });
});

describe("automatic backups on an iPhone", () => {
  const automaticBackupsRow = () => renderer.root.findByProps({ title: "Automatic Backups" });

  async function openScreen() {
    await act(async () => {
      renderer = create(<DataSettingsScreen />);
    });
  }

  beforeEach(() => {
    platform.OS = "ios";
  });

  it("warns about skipped files without hiding healthy backups and clears the warning on retry", async () => {
    mocks.getBackupInfo.mockReset()
      .mockResolvedValueOnce({ count: 2, files: [], latestBackup: null, damagedCount: 2, unavailableCount: 1 })
      .mockResolvedValueOnce({ count: 5, files: [], latestBackup: null });
    await openScreen();
    const text = () => renderer.root.findAllByType("Text").map((node) => node.props.children).join(" ");
    expect(text()).toContain("2 backups saved");
    expect(text()).toContain("2 damaged");
    expect(text()).toContain("1 unavailable");
    await act(async () => { await renderer.root.findByProps({ accessibilityLabel: "Retry skipped backups" }).props.onPress(); });
    expect(text()).toContain("5 backups saved");
    expect(text()).not.toContain("damaged");
  });

  it("shows a retry instead of off after a failed read and serializes changes", async () => {
    mocks.getAutomaticBackupsAllowed.mockRejectedValueOnce(new Error("read failed")).mockResolvedValue(true);
    await openScreen();
    expect(renderer.root.findAllByProps({ title: "Automatic Backups" })).toHaveLength(0);
    await act(async () => renderer.root.findByProps({ label: "Retry Automatic Backups" }).props.onPress());
    expect(automaticBackupsRow().props.value).toBe(true);
    const change = automaticBackupsRow().props.onChange;
    mocks.setAutomaticBackupsAllowed.mockRejectedValueOnce(new Error("save failed"));
    await act(async () => Promise.all([change(false), change(false)]).then(() => undefined));
    expect(mocks.setAutomaticBackupsAllowed).toHaveBeenCalledTimes(1);
    expect(automaticBackupsRow().props.value).toBe(true);
  });

  it("starts off and saves the choice to turn it on", async () => {
    mocks.setAutomaticBackupsAllowed.mockResolvedValue(undefined);
    await openScreen();
    expect(automaticBackupsRow().props.value).toBe(false);

    await act(async () => automaticBackupsRow().props.onChange(true));

    expect(mocks.setAutomaticBackupsAllowed).toHaveBeenCalledExactlyOnceWith(true);
    expect(automaticBackupsRow().props.value).toBe(true);
  });

  it("shows the saved choice", async () => {
    mocks.getAutomaticBackupsAllowed.mockResolvedValue(true);
    await openScreen();
    expect(automaticBackupsRow().props.value).toBe(true);
  });

  it("goes back and says so when the choice cannot be saved", async () => {
    mocks.setAutomaticBackupsAllowed.mockRejectedValue(new Error("AsyncStorage unavailable"));
    await openScreen();

    await act(async () => automaticBackupsRow().props.onChange(true));

    expect(automaticBackupsRow().props.value).toBe(false);
    expect(mocks.alert).toHaveBeenCalledExactlyOnceWith("Not Saved", expect.any(String));
  });

  it("is not shown on Android", async () => {
    platform.OS = "android";
    await openScreen();
    expect(renderer.root.findAllByProps({ title: "Automatic Backups" })).toHaveLength(0);
  });
});
