import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  exportMoods: vi.fn(),
  importMoods: vi.fn(),
  classifyBackupFile: vi.fn(),
  clearInternalBackups: vi.fn(),
  clearMoodData: vi.fn(),
  createBackup: vi.fn(),
  deleteCachedImportCopy: vi.fn(),
  getBackupInfo: vi.fn(),
  getBackupFolder: vi.fn(),
  setBackupFolder: vi.fn(),
  withBackupAccess: vi.fn((op: () => Promise<unknown>) => op()),
  addMissingFromHistory: vi.fn(),
  invalidate: vi.fn(),
  ensureFresh: vi.fn(),
  reconcileRemindersAfterMoodChange: vi.fn(),
}));

vi.mock("../../src/services/reminderReconciliation", () => ({
  reconcileRemindersAfterMoodChange: mocks.reconcileRemindersAfterMoodChange,
}));

vi.mock("@db/db", () => ({
  exportMoods: mocks.exportMoods,
  importMoods: mocks.importMoods,
  clearMoodData: mocks.clearMoodData,
}));

vi.mock("@/services/presetSyncService", () => ({
  presetSyncService: {
    addMissingFromHistory: mocks.addMissingFromHistory,
  },
}));

vi.mock("@db/backgroundBackup", () => ({ registerBackgroundBackupTask: vi.fn() }));
vi.mock("@db/backup", () => ({
  classifyBackupFile: mocks.classifyBackupFile,
  clearInternalBackups: mocks.clearInternalBackups,
  createBackup: mocks.createBackup,
  deleteCachedImportCopy: mocks.deleteCachedImportCopy,
  getBackupInfo: mocks.getBackupInfo,
  getBackupFolder: mocks.getBackupFolder,
  setBackupFolder: mocks.setBackupFolder,
  withBackupAccess: mocks.withBackupAccess,
}));

vi.mock("@/shared/state/moodsStore", () => ({
  useMoodsStore: {
    getState: () => ({
      invalidate: mocks.invalidate,
      ensureFresh: mocks.ensureFresh,
    }),
  },
}));

import { dataPortabilityService, InternalBackupDeleteError } from "../../src/services/dataPortabilityService";

describe("dataPortabilityService", () => {
  beforeEach(() => {
    Object.values(mocks).forEach((mock) => mock.mockReset());
    mocks.withBackupAccess.mockImplementation((op: () => Promise<unknown>) => op());
  });

  it("resolves export ranges and file names", async () => {
    mocks.exportMoods.mockResolvedValue("[{\"mood\":4}]");

    const result = await dataPortabilityService.createExport({
      range: "week",
      customStartDate: new Date("2026-05-01T12:00:00Z"),
      customEndDate: new Date("2026-05-07T12:00:00Z"),
      now: new Date("2026-05-27T12:00:00Z"),
    });

    expect(result).toMatchObject({
      ok: true,
      fileName: "moodinator-export-week-2026-05-27.json",
      jsonData: "[{\"mood\":4}]",
    });
    expect(mocks.exportMoods).toHaveBeenCalledWith({ preset: "week" });
  });

  describe("the end of a custom range", () => {
    const originalTimeZone = process.env.TZ;
    afterEach(() => {
      if (originalTimeZone === undefined) delete process.env.TZ;
      else process.env.TZ = originalTimeZone;
    });

    it.each([
      ["America/Nuuk skips 23:00", "America/Nuuk", [2026, 2, 28], "2026-03-29T00:59:59.999Z"],
      ["America/Santiago repeats 23:00", "America/Santiago", [2026, 3, 4], "2026-04-05T03:59:59.999Z"],
      ["an ordinary day", "Europe/Vienna", [2026, 5, 10], "2026-06-10T21:59:59.999Z"],
    ] as const)("is the last moment of the day: %s", (_name, timeZone, [year, month, date], end) => {
      process.env.TZ = timeZone;
      const day = new Date(year, month, date, 12);
      const request = dataPortabilityService.resolveExportRequest({ range: "custom", customStartDate: day, customEndDate: day });
      expect(request).toMatchObject({ ok: true, payload: { endDate: Date.parse(end) } });
    });

    it("uses local calendar dates in export filenames after local midnight", () => {
      process.env.TZ = "Europe/Vienna";
      const customStartDate = new Date(2026, 5, 4, 0, 30);
      const customEndDate = new Date(2026, 5, 10, 0, 30);
      const now = new Date(2026, 5, 10, 0, 30);

      const custom = dataPortabilityService.resolveExportRequest({
        range: "custom",
        customStartDate,
        customEndDate,
        now,
      });
      const full = dataPortabilityService.resolveExportRequest({
        range: "full",
        customStartDate,
        customEndDate,
        now,
      });

      expect(custom).toMatchObject({
        ok: true,
        fileName: "moodinator-export-2026-06-04-to-2026-06-10.json",
      });
      expect(full).toMatchObject({
        ok: true,
        fileName: "moodinator-export-full-2026-06-10.json",
      });
    });
  });

  it("rejects invalid custom export ranges before exporting", async () => {
    const result = await dataPortabilityService.createExport({
      range: "custom",
      customStartDate: new Date("2026-05-08T12:00:00Z"),
      customEndDate: new Date("2026-05-07T12:00:00Z"),
    });

    expect(result).toEqual({
      ok: false,
      title: "Invalid Range",
      message: "End date must be after the start date.",
    });
    expect(mocks.exportMoods).not.toHaveBeenCalled();
  });

  it("summarizes import outcomes for the UI", () => {
    expect(
      dataPortabilityService.summarizeImportResult({
        imported: 2,
        skipped: 1,
        errors: ["Entry 3 invalid", "Entry 4 invalid", "Entry 5 invalid"],
      })
    ).toBe(
      "Imported 2 entries.\n\nSkipped 1 invalid entry.\n\nEntry 3 invalid\nEntry 4 invalid"
    );
  });

  it("summarizes imported preset additions for the UI", () => {
    expect(
      dataPortabilityService.summarizeImportResult({
        imported: 2,
        skipped: 0,
        errors: [],
        addedEmotions: [{ name: "Calm", category: "positive" }],
        addedContexts: ["Work", "Doctor"],
      })
    ).toBe(
      "Imported 2 entries.\n\nAdded 1 emotion to your Emotion List.\n\nAdded 2 context tags to your Context Tag List."
    );
  });

  it("syncs presets and invalidates mood history after importing data", async () => {
    mocks.importMoods.mockResolvedValue({ imported: 1, skipped: 0, errors: [] });
    mocks.addMissingFromHistory.mockResolvedValue({
      addedEmotions: [{ name: "Calm", category: "positive" }],
      addedContexts: ["Work"],
    });

    await expect(dataPortabilityService.importData("[]")).resolves.toEqual({
      imported: 1,
      skipped: 0,
      errors: [],
      addedEmotions: [{ name: "Calm", category: "positive" }],
      addedContexts: ["Work"],
    });
    expect(mocks.reconcileRemindersAfterMoodChange).toHaveBeenCalledTimes(1);
    expect(mocks.addMissingFromHistory).toHaveBeenCalledWith("all");
    expect(mocks.invalidate).toHaveBeenCalledTimes(1);
    expect(mocks.ensureFresh).not.toHaveBeenCalled(); // invalidate owns the refresh.
  });

  it("uses the checked contents and preview for the destructive replacement prompt", async () => {
    const file = { kind: "good", contents: "[]", preview: { entryCount: 0 } };
    mocks.classifyBackupFile.mockResolvedValue(file);
    expect(await dataPortabilityService.readImportFile("file:///cache/DocumentPicker/selected.json")).toEqual(file);
    expect(mocks.classifyBackupFile).toHaveBeenCalledWith("file:///cache/DocumentPicker/selected.json");
    expect(mocks.deleteCachedImportCopy).toHaveBeenCalledWith("file:///cache/DocumentPicker/selected.json");
    expect(dataPortabilityService.summarizeImportPreview(file.preview)).toBe(
      "The selected file contains 0 entries. Importing replaces your current local Moodinator data."
    );
  });

  it.each(["damaged", "unavailable"])("rejects a %s file before replacement and cleans up picker cache copy", async (kind) => {
    mocks.classifyBackupFile.mockResolvedValue({ kind, message: "Cannot restore" });
    await expect(dataPortabilityService.readImportFile("file:///cache/DocumentPicker/selected.json")).rejects.toThrow("Cannot restore");
    expect(mocks.deleteCachedImportCopy).toHaveBeenCalledWith("file:///cache/DocumentPicker/selected.json");
    expect(mocks.importMoods).not.toHaveBeenCalled();
  });

  it("deletes local mood data and in-app backups and refreshes mood history", async () => {
    mocks.clearMoodData.mockResolvedValue(undefined);
    mocks.clearInternalBackups.mockResolvedValue(undefined);
    mocks.ensureFresh.mockResolvedValue(undefined);

    await dataPortabilityService.deleteLocalMoodData();

    expect(mocks.withBackupAccess).toHaveBeenCalledTimes(1);
    expect(mocks.clearMoodData).toHaveBeenCalledTimes(1);
    expect(mocks.clearInternalBackups).toHaveBeenCalledTimes(1);
    expect(mocks.reconcileRemindersAfterMoodChange).toHaveBeenCalledTimes(1);
    expect(mocks.invalidate).toHaveBeenCalledTimes(1);
    expect(mocks.ensureFresh).toHaveBeenCalledTimes(1);
  });

  it("throws InternalBackupDeleteError after deleting mood data if clearing in-app backups fails", async () => {
    mocks.clearMoodData.mockResolvedValue(undefined);
    mocks.clearInternalBackups.mockRejectedValue(new Error("cannot unlink"));
    mocks.ensureFresh.mockResolvedValue(undefined);

    await expect(dataPortabilityService.deleteLocalMoodData()).rejects.toBeInstanceOf(
      InternalBackupDeleteError
    );

    expect(mocks.clearMoodData).toHaveBeenCalledTimes(1);
    expect(mocks.invalidate).toHaveBeenCalledTimes(1);
    expect(mocks.reconcileRemindersAfterMoodChange).toHaveBeenCalledTimes(1);
    expect(mocks.ensureFresh).toHaveBeenCalledTimes(1);
  });

  it("reconciles a committed import even when subsequent preset sync fails", async () => {
    mocks.importMoods.mockResolvedValue({ imported: 1, skipped: 0, errors: [] });
    mocks.addMissingFromHistory.mockRejectedValue(new Error("preset sync failed"));

    await expect(dataPortabilityService.importData("[]")).rejects.toThrow("preset sync failed");

    expect(mocks.reconcileRemindersAfterMoodChange).toHaveBeenCalledTimes(1);
    expect(mocks.importMoods.mock.invocationCallOrder[0]).toBeLessThan(
      mocks.reconcileRemindersAfterMoodChange.mock.invocationCallOrder[0],
    );
    expect(mocks.reconcileRemindersAfterMoodChange.mock.invocationCallOrder[0]).toBeLessThan(
      mocks.addMissingFromHistory.mock.invocationCallOrder[0],
    );
  });

  it("reconciles committed deletion even when subsequent history refresh fails", async () => {
    mocks.clearMoodData.mockResolvedValue(undefined);
    mocks.ensureFresh.mockRejectedValue(new Error("history refresh failed"));

    await expect(dataPortabilityService.deleteLocalMoodData()).rejects.toThrow("history refresh failed");
    expect(mocks.reconcileRemindersAfterMoodChange).toHaveBeenCalledTimes(1);
    expect(mocks.clearMoodData.mock.invocationCallOrder[0]).toBeLessThan(
      mocks.reconcileRemindersAfterMoodChange.mock.invocationCallOrder[0],
    );
  });

  it("does not change schedules after a rejected import or deletion", async () => {
    mocks.importMoods.mockRejectedValue(new Error("invalid import"));
    mocks.clearMoodData.mockRejectedValue(new Error("delete failed"));

    await expect(dataPortabilityService.importData("bad JSON")).rejects.toThrow("invalid import");
    await expect(dataPortabilityService.deleteLocalMoodData()).rejects.toThrow("delete failed");
    expect(mocks.reconcileRemindersAfterMoodChange).not.toHaveBeenCalled();
  });

  it("keeps the original backup filename with its share URI", async () => {
    const filename = "moodinator-backup-2026-11-01 (1).json";
    const file = { filename, uri: `file:///documents/${filename}`, timestamp: Date.UTC(2026, 10, 1) };
    mocks.getBackupInfo.mockResolvedValue({ count: 1, latestBackup: file.timestamp, files: [file] });
    expect((await dataPortabilityService.getBackupInfo()).files).toEqual([file]);
  });

  it("returns manual backup outcomes", async () => {
    mocks.createBackup.mockResolvedValueOnce({ success: true });
    await expect(dataPortabilityService.runBackupNow()).resolves.toEqual({
      success: true,
      title: "Backup Created",
      message: "Backup created successfully.",
    });

    mocks.createBackup.mockResolvedValueOnce({ success: false, error: "disk full" });
    await expect(dataPortabilityService.runBackupNow()).resolves.toEqual({
      success: false,
      title: "Backup Failed",
      message: "disk full",
    });
  });

  it("includes retention recovery guidance after a successful backup write", async () => {
    const warning = "Backup saved, but older backups could not be removed. Check folder access, then retry.";
    mocks.createBackup.mockResolvedValueOnce({ success: true, data: "content://backup", warning });

    await expect(dataPortabilityService.runBackupNow()).resolves.toEqual({
      success: true,
      title: "Backup Created",
      message: warning,
    });
  });

  it("keeps unexpected native backup exceptions in diagnostics", async () => {
    const error = new Error("native API /data/user/0/private/path");
    mocks.createBackup.mockRejectedValueOnce(error);
    const diagnostic = vi.spyOn(console, "error").mockImplementation(() => {});

    const result = await dataPortabilityService.runBackupNow();

    expect(result).toEqual({
      success: false,
      title: "Backup Error",
      message: "Could not create a backup. Check available storage and folder access, then try again.",
    });
    expect(diagnostic).toHaveBeenCalledWith("Error running manual backup:", error);
    diagnostic.mockRestore();
  });
});
