import { registerBackgroundBackupTask } from "@db/backgroundBackup";
import {
  classifyBackupFile,
  clearInternalBackups,
  createBackup,
  deleteCachedImportCopy,
  getAutomaticBackupsAllowed,
  getBackupFolder,
  getBackupInfo,
  setAutomaticBackupsAllowed,
  setBackupFolder,
  withBackupAccess,
  type BackupResult,
} from "@db/backup";
import {
  clearMoodData,
  exportMoods,
  importMoods,
  type ImportPreviewResult,
  type ImportResult,
} from "@db/db";
import type { MoodDateRange } from "@db/moods/range";
import type { Emotion } from "@db/types";
import { endOfLocalDay, formatLocalDateSlug } from "@/lib/localDay";
import { presetSyncService } from "@/services/presetSyncService";
import { reconcileRemindersAfterMoodChange } from "./reminderReconciliation";
import { InternalBackupDeleteError } from "./localDataErrors";
import { useMoodsStore } from "@/shared/state/moodsStore";

export { InternalBackupDeleteError } from "./localDataErrors";

export type ExportRange = "week" | "month" | "custom" | "full";
export type ExportRangePayload =
  | { preset: "week" | "month" }
  | { startDate: number; endDate: number }
  | undefined;

export type BackupInfoSummary = {
  damagedCount: number;
  unavailableCount: number;
  count: number;
  latestBackup: number | null;
  files: { uri: string; filename: string; timestamp: number }[];
};

export type ManualBackupOutcome =
  | { success: true; title: "Backup Created"; message: string }
  | { success: false; title: "Backup Failed" | "Backup Error"; message: string };

export type ExportRequest = {
  range: ExportRange;
  customStartDate: Date;
  customEndDate: Date;
  now?: Date;
};

export type ExportRequestResolution =
  | { ok: true; payload: ExportRangePayload; fileName: string }
  | { ok: false; title: string; message: string };

export type CreateExportOutcome =
  | { ok: true; payload: ExportRangePayload; fileName: string; jsonData: string }
  | { ok: false; title: string; message: string };

export type DataImportResult = ImportResult & {
  addedEmotions: Emotion[];
  addedContexts: string[];
};

function resolveExportRangePayload(
  range: ExportRange,
  customStartDate: Date,
  customEndDate: Date
): ExportRangePayload | null {
  if (range === "full") {
    return undefined;
  }
  if (range === "week" || range === "month") {
    return { preset: range };
  }

  const start = new Date(customStartDate);
  start.setHours(0, 0, 0, 0);
  const endDate = endOfLocalDay(customEndDate);

  if (endDate < start.getTime()) {
    return null;
  }

  return { startDate: start.getTime(), endDate };
}

function buildExportFileName(request: ExportRequest): string {
  const now = request.now ?? new Date();

  if (request.range === "custom") {
    return `moodinator-export-${formatLocalDateSlug(request.customStartDate)}-to-${formatLocalDateSlug(request.customEndDate)}.json`;
  }

  if (request.range === "full") {
    return `moodinator-export-full-${formatLocalDateSlug(now)}.json`;
  }

  return `moodinator-export-${request.range}-${formatLocalDateSlug(now)}.json`;
}

export const dataPortabilityService = {
  resolveExportRequest(request: ExportRequest): ExportRequestResolution {
    const payload = resolveExportRangePayload(
      request.range,
      request.customStartDate,
      request.customEndDate
    );

    if (payload === null) {
      return {
        ok: false,
        title: "Invalid Range",
        message: "End date must be after the start date.",
      };
    }

    return {
      ok: true,
      payload,
      fileName: buildExportFileName(request),
    };
  },

  async exportData(range?: MoodDateRange): Promise<string> {
    return exportMoods(range);
  },

  async createExport(
    request: ExportRequest
  ): Promise<CreateExportOutcome> {
    const resolved = this.resolveExportRequest(request);
    if (!resolved.ok) {
      return resolved;
    }

    return {
      ...resolved,
      jsonData: await exportMoods(resolved.payload),
    };
  },

  async readImportFile(uri: string) {
    try {
      const file = await classifyBackupFile(uri);
      if (file.kind !== "good") throw new Error(file.message);
      return file;
    } finally {
      await deleteCachedImportCopy(uri);
    }
  },

  async importData(jsonData: string): Promise<DataImportResult> {
    const result = await importMoods(jsonData);
    useMoodsStore.getState().invalidate();
    await reconcileRemindersAfterMoodChange();
    const syncResult = await presetSyncService.addMissingFromHistory("all");
    return {
      ...result,
      addedEmotions: syncResult.addedEmotions,
      addedContexts: syncResult.addedContexts,
    };
  },

  summarizeImportPreview(preview: ImportPreviewResult): string {
    const entryLabel = `${preview.entryCount} entr${preview.entryCount === 1 ? "y" : "ies"}`;
    return `The selected file contains ${entryLabel}. Importing replaces your current local Moodinator data.`;
  },

  async deleteLocalMoodData(): Promise<void> {
    let backupDeleteError: unknown = null;
    await withBackupAccess(async (tools) => {
      await clearMoodData();
      try {
        if (tools?.clearInternalBackups) {
          await tools.clearInternalBackups();
        } else {
          await clearInternalBackups();
        }
      } catch (error) {
        backupDeleteError = error;
      }
    });
    useMoodsStore.getState().invalidate();
    await reconcileRemindersAfterMoodChange();
    if (backupDeleteError !== null) {
      await useMoodsStore.getState().ensureFresh().catch(() => undefined);
      throw new InternalBackupDeleteError(backupDeleteError);
    }
    await useMoodsStore.getState().ensureFresh();
  },

  summarizeImportResult(
    importResult: ImportResult &
      Partial<Pick<DataImportResult, "addedEmotions" | "addedContexts">>
  ): string {
    const addedEmotionCount = importResult.addedEmotions?.length ?? 0;
    const addedContextCount = importResult.addedContexts?.length ?? 0;

    return [
      `Imported ${importResult.imported} entr${importResult.imported === 1 ? "y" : "ies"}.`,
      importResult.skipped > 0
        ? `Skipped ${importResult.skipped} invalid entr${importResult.skipped === 1 ? "y" : "ies"}.`
        : null,
      addedEmotionCount > 0
        ? `Added ${addedEmotionCount} emotion${addedEmotionCount === 1 ? "" : "s"} to your Emotion List.`
        : null,
      addedContextCount > 0
        ? `Added ${addedContextCount} context tag${addedContextCount === 1 ? "" : "s"} to your Context Tag List.`
        : null,
      importResult.errors.length > 0
        ? importResult.errors.slice(0, 2).join("\n")
        : null,
    ]
      .filter(Boolean)
      .join("\n\n");
  },

  async createBackup(): Promise<BackupResult<string>> {
    return createBackup();
  },

  async runBackupNow(): Promise<ManualBackupOutcome> {
    try {
      const backupResult = await createBackup();
      if (backupResult.success) {
        return {
          success: true,
          title: "Backup Created",
          message: backupResult.warning ?? "Backup created successfully.",
        };
      }

      return {
        success: false,
        title: "Backup Failed",
        message: backupResult.error,
      };
    } catch (error) {
      console.error("Error running manual backup:", error);
      return {
        success: false,
        title: "Backup Error",
        message: "Could not create a backup. Check available storage and folder access, then try again.",
      };
    }
  },

  async getBackupInfo(): Promise<BackupInfoSummary> {
    const info = await getBackupInfo();
    return {
      damagedCount: info.damagedCount,
      unavailableCount: info.unavailableCount,
      count: info.count,
      latestBackup: info.latestBackup,
      files: info.files.map(({ uri, filename, timestamp }) => ({ uri, filename, timestamp })),
    };
  },

  async getAutomaticBackupsAllowed(): Promise<boolean> {
    const allowed = await getAutomaticBackupsAllowed();
    if (allowed) await registerBackgroundBackupTask();
    return allowed;
  },

  async setAutomaticBackupsAllowed(allowed: boolean): Promise<void> {
    if (allowed) await registerBackgroundBackupTask();
    await setAutomaticBackupsAllowed(allowed);
  },

  async getBackupFolder(): Promise<string | null> {
    return getBackupFolder();
  },

  async setBackupFolder(uri: string): Promise<void> {
    await setBackupFolder(uri);
  },
};
