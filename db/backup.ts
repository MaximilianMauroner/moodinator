import * as FileSystem from "expo-file-system/legacy";
import { requireNativeModule } from "expo";
import { Platform } from "react-native";
import AsyncStorage from "@react-native-async-storage/async-storage";
import { exportMoods } from "./db";
import {
  BACKUP_INTERVAL_MS,
  WEEKS_TO_KEEP,
  getBackupFilename,
  parseBackupFilename,
  parseBackupUri,
  selectBackupsForDeletion,
  sortBackupsNewestFirst,
  type BackupFileSummary,
} from "./backupPolicy";

export type BackupResult<T> =
  | { success: true; data: T; warning?: string }
  | { success: false; error: string };

const LAST_BACKUP_KEY = "lastBackupTimestamp";
const BACKUP_FOLDER_KEY = "backupFolderUri"; // User-selected backup folder URI
const AUTOMATIC_BACKUPS_KEY = "automaticBackupsEnabled"; // iOS only

// Default backup directory (fallback if user hasn't selected one).
// Use documentDirectory so automatic backups are durable and survive OS cache eviction.
// iOS file sharing / open-in-place is disabled in app config, which reduces user-browsable exposure.
const DEFAULT_BACKUP_DIR = `${FileSystem.documentDirectory}MoodinatorBackups/`;

// Legacy location introduced previously on iOS. Keep a migration path so existing backups remain visible.
const LEGACY_IOS_CACHE_BACKUP_DIR =
  Platform.OS === "ios" && FileSystem.cacheDirectory
    ? `${FileSystem.cacheDirectory}MoodinatorBackups/`
    : null;

async function migrateLegacyIosCacheBackupsIfNeeded(targetDir: string): Promise<void> {
  if (
    Platform.OS !== "ios" ||
    !LEGACY_IOS_CACHE_BACKUP_DIR ||
    targetDir !== DEFAULT_BACKUP_DIR ||
    LEGACY_IOS_CACHE_BACKUP_DIR === DEFAULT_BACKUP_DIR
  ) {
    return;
  }

  try {
    const legacyDirInfo = await FileSystem.getInfoAsync(LEGACY_IOS_CACHE_BACKUP_DIR);
    if (!legacyDirInfo.exists) {
      return;
    }

    const files = await FileSystem.readDirectoryAsync(LEGACY_IOS_CACHE_BACKUP_DIR);
    let migratedCount = 0;

    for (const file of files) {
      if (!file.startsWith("moodinator-backup-") || !file.endsWith(".json")) {
        continue;
      }

      const from = `${LEGACY_IOS_CACHE_BACKUP_DIR}${file}`;
      const to = `${DEFAULT_BACKUP_DIR}${file}`;
      const targetInfo = await FileSystem.getInfoAsync(to);

      if (targetInfo.exists) {
        continue;
      }

      try {
        await FileSystem.moveAsync({ from, to });
        migratedCount++;
      } catch (moveError) {
        try {
          await FileSystem.copyAsync({ from, to });
          migratedCount++;
        } catch (copyError) {
          console.warn(`Failed to migrate legacy backup ${file}:`, copyError);
        }
      }
    }

    if (migratedCount > 0) {
      console.log(`Migrated ${migratedCount} legacy iOS backup(s) from cache to documents`);
    }
  } catch (error) {
    console.warn("Error migrating legacy iOS cache backups:", error);
  }
}

/** Marks the private backup folder, and so every file in it, as left out of iCloud and computer backups. */
async function excludeDefaultBackupsFromICloud(): Promise<void> {
  if (Platform.OS !== "ios") return;
  await requireNativeModule<{ excludeFromBackup(uri: string): Promise<void> }>("BackupExclusion")
    .excludeFromBackup(DEFAULT_BACKUP_DIR);
}

/** Covers copies that an earlier version saved. Call this when the app starts. */
export async function keepExistingBackupsOutOfICloud(): Promise<void> {
  if (Platform.OS !== "ios") return;
  try {
    if ((await FileSystem.getInfoAsync(DEFAULT_BACKUP_DIR)).exists) {
      await excludeDefaultBackupsFromICloud();
    }
  } catch (error) {
    console.error("Could not keep existing backups out of iCloud:", error);
  }
}

/** On Android, selecting a folder is what allows automatic backups. iOS has a switch that starts off. */
export async function getAutomaticBackupsAllowed(): Promise<boolean> {
  if (Platform.OS !== "ios") return true;
  return (await AsyncStorage.getItem(AUTOMATIC_BACKUPS_KEY)) === "true";
}

export async function setAutomaticBackupsAllowed(allowed: boolean): Promise<void> {
  await AsyncStorage.setItem(AUTOMATIC_BACKUPS_KEY, String(allowed));
}

/** Gets the selected destination, or the private default when none is selected. */
function getBackupDirectory(folderUri: string | null): string {
  if (!folderUri) {
    return DEFAULT_BACKUP_DIR;
  }
  return folderUri.endsWith("/") ? folderUri : `${folderUri}/`;
}

/**
 * Sets the user-selected backup folder URI
 */
export async function setBackupFolder(folderUri: string): Promise<void> {
  try {
    // Ensure URI ends with /
    const normalizedUri = folderUri.endsWith("/") ? folderUri : `${folderUri}/`;
    await AsyncStorage.setItem(BACKUP_FOLDER_KEY, normalizedUri);
    console.log("Backup folder set to:", normalizedUri);
  } catch (error) {
    console.error("Error setting backup folder:", error);
    throw error;
  }
}

/**
 * Gets the current backup folder URI
 */
export async function getBackupFolder(): Promise<string | null> {
  return AsyncStorage.getItem(BACKUP_FOLDER_KEY);
}

/** Checks the requested destination without changing it on failure. */
async function ensureBackupDirectory(backupDir: string): Promise<void> {
  if (backupDir.startsWith("content://")) {
    await FileSystem.StorageAccessFramework.readDirectoryAsync(backupDir);
    return;
  }

  const dirInfo = await FileSystem.getInfoAsync(backupDir);
  if (!dirInfo.exists) {
    await FileSystem.makeDirectoryAsync(backupDir, { intermediates: true });
  }
  if (backupDir === DEFAULT_BACKUP_DIR) {
    // A failure stops the backup, so no new copy can end up in iCloud.
    await excludeDefaultBackupsFromICloud();
  }
  await migrateLegacyIosCacheBackupsIfNeeded(backupDir);
}

/**
 * Sets the timestamp of the last backup
 */
async function setLastBackupTimestamp(timestamp: number): Promise<void> {
  try {
    await AsyncStorage.setItem(LAST_BACKUP_KEY, timestamp.toString());
  } catch (error) {
    console.error("Error setting last backup timestamp:", error);
  }
}

/**
 * Creates a new backup of all mood data
 * Saves to user-selected backup folder (or default if not selected)
 */
export async function createBackup(): Promise<BackupResult<string>> {
  try {
    const folderUri = await getBackupFolder();
    if (Platform.OS === "android" && !folderUri) {
      return {
        success: false,
        error: "Select a backup folder in Settings > Data & Backups, then run the backup again.",
      };
    }

    const backupDir = getBackupDirectory(folderUri);
    try {
      await ensureBackupDirectory(backupDir);
    } catch (error) {
      console.error("Error accessing backup directory:", error);
      return {
        success: false,
        error: folderUri
          ? "Moodinator cannot access the selected backup folder. Select the folder again in Settings > Data & Backups, then retry."
          : "Moodinator cannot access backup storage. Check available device storage, restart the app, then retry.",
      };
    }

    const timestamp = Date.now();
    const filename = getBackupFilename(timestamp);
    const jsonData = await exportMoods();
    const isSafDestination = backupDir.startsWith("content://");
    const fileUri = isSafDestination
      ? await FileSystem.StorageAccessFramework.createFileAsync(
          backupDir,
          filename,
          "application/json"
        )
      : `${backupDir}${filename}`;

    try {
      await FileSystem.writeAsStringAsync(fileUri, jsonData, {
        encoding: FileSystem.EncodingType.UTF8,
      });
    } catch (error) {
      // A failed write leaves the new SAF document empty or partial. Left behind, it
      // counts toward retention and could replace a valid backup. Private writes are
      // atomic and can target an earlier backup from the same day, so they are not deleted.
      if (isSafDestination) {
        await FileSystem.StorageAccessFramework.deleteAsync(fileUri).catch((deleteError: unknown) => {
          console.error("Could not remove the incomplete backup file:", deleteError);
        });
      }
      throw error;
    }
    await setLastBackupTimestamp(timestamp);
    console.log(`Backup created: ${filename} at ${fileUri}`);

    try {
      const deletedCount = await cleanupOldBackups(fileUri);
      if (deletedCount > 0) {
        console.log(`Cleaned up ${deletedCount} old backup(s)`);
      }
    } catch (error) {
      console.error("Backup saved, but retention cleanup failed:", error);
      return {
        success: true,
        data: fileUri,
        warning: "Backup saved, but older backups could not be removed. Check folder access and available storage, then run the backup again.",
      };
    }
    return { success: true, data: fileUri };
  } catch (error) {
    console.error("Error creating backup:", error);
    return {
      success: false,
      error: Platform.OS === "android"
        ? "Moodinator could not save the backup. Check available device storage and try again. Select the backup folder again in Settings > Data & Backups if access has changed."
        : "Moodinator could not save the backup. Check available device storage, restart the app, then try again.",
    };
  }
}

export type BackupDueCheck =
  | { kind: "due" }
  | { kind: "not-due" }
  | { kind: "unknown"; error: unknown };

export async function checkBackupDue(): Promise<BackupDueCheck> {
  let stored: string | null;
  try {
    stored = await AsyncStorage.getItem(LAST_BACKUP_KEY);
  } catch (error) {
    return { kind: "unknown", error };
  }

  const lastBackup = stored === null ? NaN : parseInt(stored, 10);
  const due = !Number.isFinite(lastBackup) || Date.now() - lastBackup >= BACKUP_INTERVAL_MS;
  return { kind: due ? "due" : "not-due" };
}

/** Lists supported physical backup files in one managed location. */
async function readBackupDirectory(backupDir: string): Promise<BackupFileSummary[]> {
  if (backupDir.startsWith("content://")) {
    const uris = await FileSystem.StorageAccessFramework.readDirectoryAsync(backupDir);
    return uris.flatMap((uri) => {
      const file = parseBackupUri(uri);
      return file ? [file] : [];
    });
  }

  const dirInfo = await FileSystem.getInfoAsync(backupDir);
  if (!dirInfo.exists) {
    return [];
  }
  const names = await FileSystem.readDirectoryAsync(backupDir);
  return names.flatMap((name) => {
    const file = parseBackupFilename(name, `${backupDir}${name}`);
    return file ? [file] : [];
  });
}

/** Counts each physical URI, including same-day copies and private legacy files. */
async function getBackupFiles(): Promise<BackupFileSummary[]> {
  const backupDir = getBackupDirectory(await getBackupFolder());
  await migrateLegacyIosCacheBackupsIfNeeded(backupDir);
  const directories = backupDir === DEFAULT_BACKUP_DIR
    ? [backupDir]
    : [backupDir, DEFAULT_BACKUP_DIR];
  const backupFiles: BackupFileSummary[] = [];
  const seenUris = new Set<string>();

  for (const directory of directories) {
    const files = await readBackupDirectory(directory);
    for (const file of files) {
      if (!seenUris.has(file.uri)) {
        backupFiles.push(file);
        seenUris.add(file.uri);
      }
    }
  }
  return sortBackupsNewestFirst(backupFiles);
}

/**
 * Keeps the eight newest dated physical backups, including the file just saved.
 * Tries every stale file, then rethrows the first deletion failure.
 */
export async function cleanupOldBackups(createdBackupUri?: string): Promise<number> {
  const backupFiles = await getBackupFiles();
  const filesToDelete = selectBackupsForDeletion(backupFiles, WEEKS_TO_KEEP, createdBackupUri);
  const failures: unknown[] = [];

  for (const file of filesToDelete) {
    try {
      if (file.uri.startsWith("content://")) {
        await FileSystem.StorageAccessFramework.deleteAsync(file.uri);
      } else {
        await FileSystem.deleteAsync(file.uri, { idempotent: true });
      }
      console.log(`Deleted old backup: ${file.filename}`);
    } catch (error) {
      // A provider can refuse one document and still allow the others.
      console.error(`Could not delete old backup ${file.filename}:`, error);
      failures.push(error);
    }
  }
  if (failures.length > 0) {
    throw failures[0];
  }
  return filesToDelete.length;
}

/**
 * Gets information about existing backups
 */
export async function getBackupInfo(): Promise<{
  count: number;
  latestBackup: number | null;
  totalSize: number;
  files: { uri: string; filename: string; timestamp: number; size: number }[];
  backupDirectory: string;
}> {
  const backupFiles = await getBackupFiles();
  const backupDir = getBackupDirectory(await getBackupFolder());
  let totalSize = 0;
  const files = [];

  for (const file of backupFiles) {
    let size = 0;
    try {
      const fileInfo = await FileSystem.getInfoAsync(file.uri);
      size = fileInfo.exists && "size" in fileInfo ? fileInfo.size : 0;
    } catch {
      // Some SAF providers can list files but cannot return their size.
    }
    totalSize += size;
    files.push({ uri: file.uri, filename: file.filename, timestamp: file.timestamp, size });
  }

  return {
    count: backupFiles.length,
    latestBackup: backupFiles[0]?.timestamp ?? null,
    totalSize,
    files,
    backupDirectory: backupDir,
  };
}
