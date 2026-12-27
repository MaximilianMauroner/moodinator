import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  files: new Map<string, string>(),
  directories: new Set<string>(),
  settings: new Map<string, string>(),
  platform: { OS: "android" },
  getItem: vi.fn(),
  setItem: vi.fn(),
  removeItem: vi.fn(),
  getInfo: vi.fn(),
  makeDirectory: vi.fn(),
  readDirectory: vi.fn(),
  readSafDirectory: vi.fn(),
  createSafFile: vi.fn(),
  move: vi.fn(),
  copy: vi.fn(),
  writeFile: vi.fn(),
  deleteFile: vi.fn(),
  deleteSafFile: vi.fn(),
  exportMoods: vi.fn(),
  excludeFromBackup: vi.fn(),
}));

vi.mock("react-native", () => ({ Platform: mocks.platform }));
vi.mock("expo", () => ({
  requireNativeModule: (name: string) => {
    if (name !== "BackupExclusion" || mocks.platform.OS !== "ios") throw new Error(`No native module ${name}`);
    return {
      excludeFromBackup: mocks.excludeFromBackup,
      moveWithoutReplacing: async (from: string, to: string) => {
        if (mocks.files.has(to)) throw new Error("Destination exists");
        mocks.files.set(to, mocks.files.get(from)!);
        mocks.files.delete(from);
      },
    };
  },
}));
vi.mock("@react-native-async-storage/async-storage", () => ({
  default: { getItem: mocks.getItem, setItem: mocks.setItem, removeItem: mocks.removeItem },
}));
vi.mock("../../db/client", () => ({ getDb: vi.fn() }));
vi.mock("../../db/db", () => ({ exportMoods: mocks.exportMoods }));
vi.mock("expo-file-system/legacy", () => ({
  documentDirectory: "file:///documents/",
  cacheDirectory: "file:///cache/",
  EncodingType: { UTF8: "utf8" },
  getInfoAsync: mocks.getInfo,
  makeDirectoryAsync: mocks.makeDirectory,
  readDirectoryAsync: mocks.readDirectory,
  readAsStringAsync: async (uri: string) => mocks.files.get(uri),
  moveAsync: mocks.move,
  copyAsync: mocks.copy,
  writeAsStringAsync: mocks.writeFile,
  deleteAsync: mocks.deleteFile,
  StorageAccessFramework: {
    readDirectoryAsync: mocks.readSafDirectory,
    createFileAsync: mocks.createSafFile,
    deleteAsync: mocks.deleteSafFile,
  },
}));

import {
  checkBackupDue,
  cleanupOldBackups,
  clearInternalBackups,
  createBackup,
  deleteCachedImportCopy,
  getAutomaticBackupsAllowed,
  getBackupFolder,
  getBackupInfo,
  keepExistingBackupsOutOfICloud,
  setAutomaticBackupsAllowed,
  withBackupAccess,
} from "../../db/backup";

const SELECTED_FOLDER = "content://provider/tree/primary%3ABackups";
const PRIVATE_FOLDER = "file:///documents/MoodinatorBackups/";
const JSON_DATA = '[{"timestamp":1791474509513,"utcOffsetMinutes":0,"mood":3}]';
const nativeFailure = new Error("ExponentFileSystem.writeAsStringAsync EACCES /data/user/0/private/backups");

function safUri(filename: string): string {
  return `${SELECTED_FOLDER}/document/${encodeURIComponent(`primary:Backups/${filename}`)}`;
}

beforeEach(() => {
  vi.resetAllMocks();
  mocks.files.clear();
  mocks.directories.clear();
  mocks.settings.clear();
  mocks.settings.set("backupFolderUri", SELECTED_FOLDER);
  mocks.platform.OS = "android";
  vi.useFakeTimers();
  vi.setSystemTime(new Date("2026-10-08T12:00:00Z"));
  vi.spyOn(console, "log").mockImplementation(() => {});
  vi.spyOn(console, "error").mockImplementation(() => {});

  mocks.getItem.mockImplementation(async (key: string) => mocks.settings.get(key) ?? null);
  mocks.setItem.mockImplementation(async (key: string, value: string) => { mocks.settings.set(key, value); });
  mocks.removeItem.mockImplementation(async (key: string) => { mocks.settings.delete(key); });
  mocks.getInfo.mockImplementation(async (uri: string) => ({
    exists: mocks.files.has(uri) || mocks.directories.has(uri),
    size: mocks.files.get(uri)?.length ?? 0,
  }));
  mocks.makeDirectory.mockImplementation(async (uri: string) => { mocks.directories.add(uri); });
  mocks.readDirectory.mockImplementation(async (uri: string) =>
    [...mocks.files.keys()].filter((file) => file.startsWith(uri)).map((file) => file.slice(uri.length))
  );
  mocks.readSafDirectory.mockImplementation(async () =>
    [...mocks.files.keys()].filter((uri) => uri.startsWith(`${SELECTED_FOLDER}/document/`))
  );
  mocks.createSafFile.mockImplementation(async (_directory: string, filename: string) => {
    let uri = safUri(filename);
    let copy = 1;
    while (mocks.files.has(uri)) {
      uri = safUri(filename.replace(".json", ` (${copy++}).json`));
    }
    mocks.files.set(uri, "");
    return uri;
  });
  mocks.writeFile.mockImplementation(async (uri: string, data: string) => { mocks.files.set(uri, data); });
  mocks.deleteFile.mockImplementation(async (uri: string) => { mocks.files.delete(uri); });
  mocks.deleteSafFile.mockImplementation(async (uri: string) => { mocks.files.delete(uri); });
  mocks.exportMoods.mockResolvedValue(JSON_DATA);
});

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe("physical backup discovery and retention", () => {
  it("counts two real same-day SAF copies independently", async () => {
    const first = await createBackup();
    const second = await createBackup();

    expect(first).toEqual({ success: true, data: safUri("moodinator-backup-2026-10-08.json") });
    expect(second).toEqual({ success: true, data: safUri("moodinator-backup-2026-10-08 (1).json") });
    expect(await getBackupInfo()).toMatchObject({ count: 2, totalSize: JSON_DATA.length * 2 });
    expect([...mocks.files.values()]).toEqual([JSON_DATA, JSON_DATA]);
  });

  it("retains eight physical backups and preserves unrelated exports and lookalikes", async () => {
    const dates = ["2026-08-06", "2026-08-13", "2026-08-20", "2026-08-27", "2026-09-03", "2026-09-10", "2026-09-17", "2026-09-24", "2026-10-01"];
    for (const date of dates) {
      mocks.files.set(safUri(`moodinator-backup-${date}.json`), JSON_DATA);
    }
    mocks.files.set(safUri("moodinator-backup-2026-10-08.json"), JSON_DATA);
    mocks.files.set(safUri("moodinator-backup-2026-10-08 (1).json"), JSON_DATA);
    const unrelated = ["moodinator-export-full-2026-08-01.json", "moodinator-backup-2026-08-01.json.bak", "moodinator-backup-2026-08-01.txt"];
    for (const name of unrelated) {
      mocks.files.set(safUri(name), "keep unchanged");
    }

    expect(await createBackup()).toEqual({ success: true, data: safUri("moodinator-backup-2026-10-08 (2).json") });

    const info = await getBackupInfo();
    expect(info.count).toBe(8);
    expect(mocks.files.size).toBe(info.count + unrelated.length);
    expect(mocks.deleteSafFile).toHaveBeenCalledTimes(4);
    for (const date of dates.slice(0, 4)) {
      expect(mocks.files.has(safUri(`moodinator-backup-${date}.json`))).toBe(false);
    }
    for (const name of unrelated) {
      expect(mocks.files.get(safUri(name))).toBe("keep unchanged");
    }
  });

  it("keeps a just-created backup when older same-day copies fill the retention limit", async () => {
    for (let index = 0; index < 9; index++) {
      const suffix = index === 0 ? "" : ` (${index})`;
      mocks.files.set(safUri(`moodinator-backup-2026-10-08${suffix}.json`), JSON_DATA);
    }

    const result = await createBackup();

    expect(result).toEqual({ success: true, data: safUri("moodinator-backup-2026-10-08 (9).json") });
    expect(mocks.files.has(safUri("moodinator-backup-2026-10-08 (9).json"))).toBe(true);
    expect(mocks.files.size).toBe(8);
  });

  it("deduplicates only identical URIs and counts private copies with the same name", async () => {
    const filename = "moodinator-backup-2026-10-08.json";
    const uri = safUri(filename);
    mocks.files.set(uri, JSON_DATA);
    mocks.files.set(`${PRIVATE_FOLDER}${filename}`, JSON_DATA);
    mocks.directories.add(PRIVATE_FOLDER);
    mocks.readSafDirectory.mockResolvedValue([uri, uri]);

    expect(await getBackupInfo()).toMatchObject({ count: 2 });
  });

  it("keeps an invalid provider file out of the count and retention", async () => {
    const invalid = safUri("moodinator-backup-2026-10-07.json");
    mocks.files.set(invalid, '[{"mood":3}]');
    for (let day = 1; day <= 8; day++) {
      mocks.files.set(safUri(`moodinator-backup-2026-09-0${day}.json`), JSON_DATA);
    }
    expect(await cleanupOldBackups()).toBe(0);
    expect(await getBackupInfo()).toMatchObject({ count: 8, damagedCount: 1 });
    expect(mocks.files.size).toBe(9);
    expect(mocks.deleteSafFile).not.toHaveBeenCalled();
  });

  it("propagates folder discovery failures rather than reporting zero backups", async () => {
    mocks.readSafDirectory.mockRejectedValue(nativeFailure);

    await expect(getBackupInfo()).rejects.toBe(nativeFailure);
    await expect(cleanupOldBackups()).rejects.toBe(nativeFailure);
    expect(mocks.deleteSafFile).not.toHaveBeenCalled();
  });

  it("reports a saved backup with a visible warning when retention deletion fails", async () => {
    for (let day = 1; day <= 9; day++) {
      mocks.files.set(safUri(`moodinator-backup-2026-09-${String(day).padStart(2, "0")}.json`), JSON_DATA);
    }
    mocks.deleteSafFile.mockRejectedValue(nativeFailure);

    const result = await createBackup();

    expect(result).toMatchObject({ success: true, warning: expect.stringContaining("older backups could not be removed") });
    expect(mocks.files.get(safUri("moodinator-backup-2026-10-08.json"))).toBe(JSON_DATA);
    expect(mocks.settings.has("lastBackupTimestamp")).toBe(true);
    expect(console.error).toHaveBeenCalledWith("Backup saved, but retention cleanup failed:", nativeFailure);
  });

  it("keeps deleting older backups after the provider refuses one", async () => {
    const stale = [safUri("moodinator-backup-2026-09-01.json"), safUri("moodinator-backup-2026-09-02.json")];
    for (let day = 1; day <= 9; day++) {
      mocks.files.set(safUri(`moodinator-backup-2026-09-${String(day).padStart(2, "0")}.json`), JSON_DATA);
    }
    mocks.deleteSafFile.mockRejectedValueOnce(nativeFailure);

    const result = await createBackup();

    expect(result).toMatchObject({ success: true, warning: expect.stringContaining("older backups could not be removed") });
    expect(mocks.deleteSafFile).toHaveBeenCalledTimes(2);
    expect(stale.filter((uri) => mocks.files.has(uri))).toHaveLength(1);
    expect(await getBackupInfo()).toMatchObject({ count: 9 });
  });
});

describe("backup destination and failure recovery", () => {
  it("requires a selected folder on Android", async () => {
    mocks.settings.delete("backupFolderUri");

    expect(await createBackup()).toMatchObject({ success: false, error: expect.stringContaining("Select a backup folder") });
    expect(mocks.writeFile).not.toHaveBeenCalled();
  });

  it("fails visibly after selected-folder access is revoked, then succeeds after reselection", async () => {
    mocks.readSafDirectory.mockRejectedValueOnce(nativeFailure);

    expect(await createBackup()).toMatchObject({ success: false, error: expect.stringContaining("Select the folder again") });
    expect(await getBackupFolder()).toBe(SELECTED_FOLDER);
    expect(mocks.writeFile).not.toHaveBeenCalled();
    expect(mocks.makeDirectory).not.toHaveBeenCalled();
    expect(mocks.settings.has("lastBackupTimestamp")).toBe(false);

    expect(await createBackup()).toMatchObject({ success: true });
    expect([...mocks.files.keys()].every((uri) => uri.startsWith("content://"))).toBe(true);
  });

  it.each(["create", "write"])("does not fall back to private storage after a SAF %s failure", async (step) => {
    if (step === "create") {
      mocks.createSafFile.mockRejectedValueOnce(nativeFailure);
    } else {
      mocks.writeFile.mockRejectedValueOnce(nativeFailure);
    }

    const result = await createBackup();

    expect(result).toMatchObject({ success: false, error: expect.stringContaining("Check available device storage") });
    expect(JSON.stringify(result)).not.toContain("ExponentFileSystem");
    expect(JSON.stringify(result)).not.toContain("/data/user");
    expect(mocks.makeDirectory).not.toHaveBeenCalled();
    expect([...mocks.files.keys()].some((uri) => uri.startsWith(PRIVATE_FOLDER))).toBe(false);
    expect(mocks.settings.has("lastBackupTimestamp")).toBe(false);
    expect(console.error).toHaveBeenCalledWith("Error creating backup:", nativeFailure);
    expect(mocks.files.size).toBe(0);
  });

  it("removes the empty SAF document after a failed write, so a retry keeps every valid backup", async () => {
    const dates = ["2026-08-13", "2026-08-20", "2026-08-27", "2026-09-03", "2026-09-10", "2026-09-17", "2026-09-24", "2026-10-01"];
    for (const date of dates) {
      mocks.files.set(safUri(`moodinator-backup-${date}.json`), JSON_DATA);
    }
    mocks.writeFile.mockRejectedValueOnce(nativeFailure);

    expect(await createBackup()).toMatchObject({ success: false });
    expect(await createBackup()).toEqual({ success: true, data: safUri("moodinator-backup-2026-10-08.json") });

    expect([...mocks.files.values()].every((data) => data === JSON_DATA)).toBe(true);
    expect(mocks.files.has(safUri("moodinator-backup-2026-08-13.json"))).toBe(false);
    expect(dates.slice(1).every((date) => mocks.files.has(safUri(`moodinator-backup-${date}.json`)))).toBe(true);
  });

  it("reports the write failure when the incomplete SAF document cannot be removed", async () => {
    const deleteFailure = new Error("provider refused delete");
    mocks.writeFile.mockRejectedValueOnce(nativeFailure);
    mocks.deleteSafFile.mockRejectedValueOnce(deleteFailure);

    expect(await createBackup()).toMatchObject({ success: false, error: expect.stringContaining("Check available device storage") });
    expect(console.error).toHaveBeenCalledWith("Could not remove the incomplete backup file:", deleteFailure);
    expect(console.error).toHaveBeenCalledWith("Error creating backup:", nativeFailure);
  });

  it("does not treat unreadable destination settings as no selection", async () => {
    mocks.getItem.mockRejectedValue(nativeFailure);

    await expect(getBackupFolder()).rejects.toBe(nativeFailure);
    expect(await createBackup()).toMatchObject({ success: false });
    expect(mocks.writeFile).not.toHaveBeenCalled();
    expect(mocks.makeDirectory).not.toHaveBeenCalled();
  });

  it("does not replace an inaccessible selected filesystem folder with the private default", async () => {
    mocks.platform.OS = "ios";
    mocks.settings.set("backupFolderUri", "file:///selected-backups/");
    mocks.getInfo.mockRejectedValueOnce(nativeFailure);

    expect(await createBackup()).toMatchObject({ success: false, error: expect.stringContaining("selected backup folder") });
    expect(mocks.makeDirectory).not.toHaveBeenCalled();
    expect(mocks.writeFile).not.toHaveBeenCalled();
  });

  it("keeps the earlier same-day private backup when its overwrite fails", async () => {
    const uri = `${PRIVATE_FOLDER}moodinator-backup-2026-10-08.json`;
    mocks.platform.OS = "ios";
    mocks.settings.delete("backupFolderUri");
    mocks.directories.add(PRIVATE_FOLDER);
    mocks.files.set(uri, JSON_DATA);
    mocks.exportMoods.mockResolvedValue("[]");
    mocks.writeFile.mockRejectedValueOnce(nativeFailure);

    expect(await createBackup()).toMatchObject({ success: false });
    expect(mocks.files.get(uri)).toBe(JSON_DATA);
  });

  it("uses private default storage on iOS when no external folder was selected", async () => {
    mocks.platform.OS = "ios";
    mocks.settings.delete("backupFolderUri");

    expect(await createBackup()).toEqual({ success: true, data: `${PRIVATE_FOLDER}moodinator-backup-2026-10-08.json` });
    expect(mocks.files.get(`${PRIVATE_FOLDER}moodinator-backup-2026-10-08.json`)).toBe(JSON_DATA);
  });

  it("hides a private write exception and permits retry after storage recovers", async () => {
    mocks.platform.OS = "ios";
    mocks.settings.delete("backupFolderUri");
    mocks.writeFile.mockRejectedValueOnce(nativeFailure);

    const result = await createBackup();

    expect(result).toMatchObject({ success: false, error: expect.stringContaining("try again") });
    expect(JSON.stringify(result)).not.toContain(nativeFailure.message);
    expect(mocks.settings.has("lastBackupTimestamp")).toBe(false);
    expect(await createBackup()).toMatchObject({ success: true });
  });
});

describe("iPhone backups stay out of iCloud", () => {
  beforeEach(() => {
    mocks.platform.OS = "ios";
    mocks.settings.delete("backupFolderUri");
  });

  it("blocks cache migration until exclusion succeeds and retries without losing the source", async () => {
    vi.resetModules();
    const backup = await import("../../db/backup");
    const cache = "file:///cache/MoodinatorBackups/";
    const name = "moodinator-backup-2026-10-01.json";
    mocks.directories.add(cache);
    mocks.files.set(cache + name, JSON_DATA);
    mocks.excludeFromBackup.mockRejectedValueOnce(nativeFailure);
    await expect(backup.getBackupInfo()).rejects.toThrow();
    expect(mocks.move).not.toHaveBeenCalled();
    expect(mocks.copy).not.toHaveBeenCalled();
    expect(mocks.directories.has(PRIVATE_FOLDER)).toBe(true);
    mocks.copy.mockImplementation(async ({ from, to }) => mocks.files.set(to, mocks.files.get(from)!));
    expect(await backup.getBackupInfo()).toMatchObject({ count: 1 });
    expect(mocks.excludeFromBackup.mock.invocationCallOrder[1]).toBeLessThan(mocks.copy.mock.invocationCallOrder[0]);
    expect(mocks.files.has(cache + name)).toBe(false);
    expect(mocks.files.get(PRIVATE_FOLDER + name)).toBe(JSON_DATA);
  });

  it("marks the folder before the first copy is written", async () => {
    expect(await createBackup()).toMatchObject({ success: true });

    expect(mocks.excludeFromBackup).toHaveBeenCalledWith(PRIVATE_FOLDER);
    expect(mocks.makeDirectory.mock.invocationCallOrder[0]).toBeLessThan(mocks.excludeFromBackup.mock.invocationCallOrder[0]);
    expect(mocks.excludeFromBackup.mock.invocationCallOrder[0]).toBeLessThan(mocks.writeFile.mock.invocationCallOrder[0]);
  });

  it("writes no copy when the folder cannot be marked", async () => {
    mocks.excludeFromBackup.mockRejectedValue(nativeFailure);

    expect(await createBackup()).toMatchObject({ success: false });
    expect(mocks.writeFile).not.toHaveBeenCalled();
    expect(mocks.settings.has("lastBackupTimestamp")).toBe(false);
  });

  it("marks copies from an earlier version when the app starts and keeps them", async () => {
    mocks.directories.add(PRIVATE_FOLDER);
    mocks.files.set(`${PRIVATE_FOLDER}moodinator-backup-2026-10-01.json`, JSON_DATA);

    await keepExistingBackupsOutOfICloud();

    expect(mocks.excludeFromBackup).toHaveBeenCalledExactlyOnceWith(PRIVATE_FOLDER);
    expect(mocks.files.size).toBe(1);
  });

  it("does nothing at app start without a backup folder, or on Android", async () => {
    await keepExistingBackupsOutOfICloud();
    mocks.platform.OS = "android";
    mocks.directories.add(PRIVATE_FOLDER);
    await keepExistingBackupsOutOfICloud();

    expect(mocks.excludeFromBackup).not.toHaveBeenCalled();
    expect(mocks.makeDirectory).not.toHaveBeenCalled();
  });

  it("reports an exclusion failure to startup", async () => {
    mocks.directories.add(PRIVATE_FOLDER);
    mocks.excludeFromBackup.mockRejectedValue(nativeFailure);

    await expect(keepExistingBackupsOutOfICloud()).rejects.toThrow();
  });
});

describe("permission for automatic backups", () => {
  it.each(["create", "exclude", "read"])("does not enable iPhone backups when the folder cannot be prepared: %s", async (step) => {
    mocks.platform.OS = "ios";
    mocks.settings.delete("backupFolderUri");
    if (step === "create") mocks.makeDirectory.mockRejectedValueOnce(nativeFailure);
    else if (step === "exclude") mocks.excludeFromBackup.mockRejectedValueOnce(nativeFailure);
    else mocks.readDirectory.mockRejectedValueOnce(nativeFailure);

    await expect(setAutomaticBackupsAllowed(true)).rejects.toBe(nativeFailure);
    expect(await getAutomaticBackupsAllowed()).toBe(false);
    expect(mocks.setItem).not.toHaveBeenCalledWith("automaticBackupsEnabled", "true");
    await setAutomaticBackupsAllowed(true);
    expect(mocks.excludeFromBackup).toHaveBeenCalledWith(PRIVATE_FOLDER);
    expect(mocks.excludeFromBackup.mock.invocationCallOrder.at(-1)).toBeLessThan(mocks.setItem.mock.invocationCallOrder[0]);
    expect(await getAutomaticBackupsAllowed()).toBe(true);
    expect(mocks.exportMoods).not.toHaveBeenCalled();
  });

  it("is off on an iPhone until it is turned on, also after earlier automatic copies", async () => {
    mocks.platform.OS = "ios";
    mocks.settings.set("lastBackupTimestamp", "1");

    expect(await getAutomaticBackupsAllowed()).toBe(false);
    await setAutomaticBackupsAllowed(true);
    expect(await getAutomaticBackupsAllowed()).toBe(true);
    await setAutomaticBackupsAllowed(false);
    expect(await getAutomaticBackupsAllowed()).toBe(false);
  });

  it("still depends only on the folder on Android", async () => {
    expect(await getAutomaticBackupsAllowed()).toBe(true);
  });
});

describe("backup due check", () => {
  const now = Date.parse("2026-10-08T12:00:00Z");
  const day = 24 * 60 * 60 * 1000;

  it("reports an unreadable last backup time as unknown, not as not due", async () => {
    const storageFailure = new Error("AsyncStorage unavailable");
    mocks.getItem.mockRejectedValueOnce(storageFailure);

    expect(await checkBackupDue()).toEqual({ kind: "unknown", error: storageFailure });
  });

  it.each([
    [undefined, "due"],
    ["not a time", "due"],
    [String(now - 7 * day), "due"],
    [String(now - 7 * day + 1), "not-due"],
  ])("with stored last backup time %s is %s", async (stored, kind) => {
    if (stored !== undefined) mocks.settings.set("lastBackupTimestamp", stored);

    expect(await checkBackupDue()).toEqual({ kind });
  });
});

describe("deleting in-app backups", () => {
  it("deletes private backups, legacy iOS cache backups, and leftover temp exports without touching SAF folders", async () => {
    mocks.platform.OS = "ios";
    mocks.settings.set("lastBackupTimestamp", String(Date.parse("2026-10-01T12:00:00Z")));
    const legacyDir = "file:///cache/MoodinatorBackups/";
    const pickerDir = "file:///cache/DocumentPicker/";
    const safFile = safUri("moodinator-backup-2026-10-01.json");
    mocks.directories.add(PRIVATE_FOLDER);
    mocks.directories.add(legacyDir);
    mocks.directories.add(pickerDir);
    mocks.directories.add("file:///cache/");
    mocks.files.set(`${PRIVATE_FOLDER}moodinator-backup-2026-10-01.json`, JSON_DATA);
    mocks.files.set(`${PRIVATE_FOLDER}moodinator-backup-2026-10-08.json`, JSON_DATA);
    mocks.files.set(`${PRIVATE_FOLDER}.moodinator-backup-2026-10-01.json.migrating`, JSON_DATA);
    mocks.files.set(`${legacyDir}moodinator-backup-2026-09-24.json`, JSON_DATA);
    mocks.files.set(`${pickerDir}picked-import-123.json`, JSON_DATA);
    mocks.files.set("file:///cache/moodinator-export-full-2026-10-08.json", JSON_DATA);
    mocks.files.set("file:///cache/therapy-export-week.csv", "date,mood\n");
    mocks.files.set("file:///cache/unrelated-cache.txt", "keep");
    mocks.files.set(safFile, JSON_DATA);

    // Without external folder set, lastBackupTimestamp is cleared too.
    mocks.settings.delete("backupFolderUri");
    await clearInternalBackups();

    expect(mocks.files.has(`${PRIVATE_FOLDER}moodinator-backup-2026-10-01.json`)).toBe(false);
    expect(mocks.files.has(`${PRIVATE_FOLDER}moodinator-backup-2026-10-08.json`)).toBe(false);
    expect(mocks.files.has(`${PRIVATE_FOLDER}.moodinator-backup-2026-10-01.json.migrating`)).toBe(false);
    expect(mocks.files.has(`${legacyDir}moodinator-backup-2026-09-24.json`)).toBe(false);
    expect(mocks.files.has(`${pickerDir}picked-import-123.json`)).toBe(false);
    expect(mocks.files.has("file:///cache/moodinator-export-full-2026-10-08.json")).toBe(false);
    expect(mocks.files.has("file:///cache/therapy-export-week.csv")).toBe(false);
    expect(mocks.files.get("file:///cache/unrelated-cache.txt")).toBe("keep");
    expect(mocks.files.get(safFile)).toBe(JSON_DATA);
    expect(mocks.deleteSafFile).not.toHaveBeenCalled();
    expect(mocks.settings.has("lastBackupTimestamp")).toBe(false);
    expect(await getBackupInfo()).toMatchObject({ count: 0, latestBackup: null, files: [] });
  });

  it("attempts every in-app backup and throws if deleting any file fails", async () => {
    mocks.platform.OS = "ios";
    mocks.settings.delete("backupFolderUri");
    mocks.directories.add(PRIVATE_FOLDER);
    const first = `${PRIVATE_FOLDER}moodinator-backup-2026-10-01.json`;
    const second = `${PRIVATE_FOLDER}moodinator-backup-2026-10-08.json`;
    mocks.files.set(first, JSON_DATA);
    mocks.files.set(second, JSON_DATA);
    mocks.deleteFile.mockRejectedValueOnce(nativeFailure);

    await expect(clearInternalBackups()).rejects.toBe(nativeFailure);
    expect(mocks.files.has(first)).toBe(true);
    expect(mocks.files.has(second)).toBe(false);
  });

  it("serializes an in-flight backup and a follow-up backup so deleted entries are never brought back", async () => {
    mocks.platform.OS = "ios";
    mocks.settings.delete("backupFolderUri");

    let entries = JSON_DATA;
    mocks.exportMoods.mockImplementation(async () => entries);

    let releaseFirstWrite!: () => void;
    const firstWriteStarted = new Promise<void>((resolve) => {
      mocks.writeFile.mockImplementationOnce(async (uri: string, data: string) => {
        resolve();
        await new Promise<void>((done) => { releaseFirstWrite = done; });
        mocks.files.set(uri, data);
      });
    });

    const inFlightBackup = createBackup();
    await firstWriteStarted;

    const deleteOp = withBackupAccess(async ({ clearInternalBackups: clear }) => {
      entries = "[]";
      await clear();
    });
    const followUpBackup = createBackup();

    releaseFirstWrite();
    await Promise.all([inFlightBackup, deleteOp, followUpBackup]);

    // Every remaining in-app backup file must contain only empty data (no deleted entries).
    const privateFiles = [...mocks.files.entries()].filter(([uri]) => uri.startsWith(PRIVATE_FOLDER));
    expect(privateFiles.every(([, data]) => data === "[]")).toBe(true);
  });

  it("deleteCachedImportCopy deletes only paths strictly inside the app cache directory", async () => {
    const cacheCopy = "file:///cache/DocumentPicker/picked-1.json";
    const userSaf = safUri("user-export.json");
    const userExternal = "file:///storage/emulated/0/Download/user-export.json";
    const docBackup = `${PRIVATE_FOLDER}moodinator-backup-2026-10-08.json`;
    const traversal = "file:///cache/../documents/MoodinatorBackups/moodinator-backup-2026-10-08.json";
    const encodedTraversal = "file:///cache/%2e%2e/documents/keep.json";

    for (const uri of [cacheCopy, userSaf, userExternal, docBackup]) {
      mocks.files.set(uri, JSON_DATA);
    }

    await deleteCachedImportCopy(cacheCopy);
    expect(mocks.files.has(cacheCopy)).toBe(false);
    expect(mocks.deleteFile).toHaveBeenCalledTimes(1);
    expect(mocks.deleteFile).toHaveBeenCalledWith(cacheCopy, { idempotent: true });

    mocks.deleteFile.mockClear();
    for (const outsideUri of [userSaf, userExternal, docBackup, traversal, encodedTraversal]) {
      await deleteCachedImportCopy(outsideUri);
    }
    expect(mocks.deleteFile).not.toHaveBeenCalled();
    expect(mocks.deleteSafFile).not.toHaveBeenCalled();
    expect(mocks.files.get(userSaf)).toBe(JSON_DATA);
    expect(mocks.files.get(userExternal)).toBe(JSON_DATA);
    expect(mocks.files.get(docBackup)).toBe(JSON_DATA);
  });
});
