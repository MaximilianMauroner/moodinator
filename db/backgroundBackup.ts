import * as BackgroundTask from "expo-background-task";
import * as TaskManager from "expo-task-manager";
import { Platform } from "react-native";
import { checkBackupDue, createBackup, getAutomaticBackupsAllowed } from "./backup";

export const BACKGROUND_BACKUP_TASK = "MOODINATOR_WEEKLY_BACKUP";

/**
 * Worker body for the periodic backup task. Exported for direct testing —
 * the TaskManager.defineTask registration below just delegates here.
 */
export async function runBackgroundBackupTask(): Promise<BackgroundTask.BackgroundTaskResult> {
  try {
    console.log("[BackgroundBackup] Task started");

    if (!(await getAutomaticBackupsAllowed())) {
      console.log("[BackgroundBackup] Automatic backups are off");
      return BackgroundTask.BackgroundTaskResult.Success;
    }

    const due = await checkBackupDue();
    if (due.kind === "not-due") {
      console.log("[BackgroundBackup] Backup not needed yet");
      return BackgroundTask.BackgroundTaskResult.Success;
    }
    if (due.kind === "unknown") {
      console.error("[BackgroundBackup] Could not read the last backup time; backing up anyway:", due.error);
    }

    console.log("[BackgroundBackup] Creating backup...");
    // createBackup() runs cleanupOldBackups() internally on success, so no
    // extra cleanup call here.
    const result = await createBackup();

    if (!result.success) {
      console.error("[BackgroundBackup] Backup failed:", result.error);
      return BackgroundTask.BackgroundTaskResult.Failed;
    }

    console.log("[BackgroundBackup] Backup completed successfully");
    return BackgroundTask.BackgroundTaskResult.Success;
  } catch (error) {
    console.error("[BackgroundBackup] Task error:", error);
    return BackgroundTask.BackgroundTaskResult.Failed;
  }
}

TaskManager.defineTask(BACKGROUND_BACKUP_TASK, runBackgroundBackupTask);

export function isBackupTaskRegistered(): Promise<boolean> {
  return TaskManager.isTaskRegisteredAsync(BACKGROUND_BACKUP_TASK);
}

/** The OS controls execution. Expo can silently skip a restricted registration. */
export async function registerBackgroundBackupTask(): Promise<void> {
  if (Platform.OS === "ios" && await BackgroundTask.getStatusAsync() !== BackgroundTask.BackgroundTaskStatus.Available) {
    throw new Error("Background tasks unavailable");
  }
  if (await isBackupTaskRegistered()) return;
  await BackgroundTask.registerTaskAsync(BACKGROUND_BACKUP_TASK, { minimumInterval: 60 * 24 });
  if (!(await isBackupTaskRegistered())) {
    throw new Error("Background backup task was not registered");
  }
}
