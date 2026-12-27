import * as FileSystem from "expo-file-system/legacy";
import { requireNativeModule } from "expo";
import { Platform } from "react-native";
import AsyncStorage from "@react-native-async-storage/async-storage";
import { exportMoods } from "./db";
import { previewImportMoods, type ImportPreviewResult } from "./moods/importExport";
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
function getLegacyIosCacheBackupDir(): string | null {
  return Platform.OS === "ios" && FileSystem.cacheDirectory
    ? `${FileSystem.cacheDirectory}MoodinatorBackups/`
    : null;
}

// Listing, writing, retention, and local data deletion all share one queue so
// an in-flight backup cannot race with migration, retention, or deletion.
let backupAccessQueue = Promise.resolve();
export function withBackupAccess<T>(
  operation: (tools: { clearInternalBackups: () => Promise<void> }) => Promise<T>
): Promise<T> {
  const result = backupAccessQueue.then(() =>
    operation({ clearInternalBackups: clearInternalBackupsUnlocked })
  );
  backupAccessQueue = result.then(() => undefined, () => undefined);
  return result;
}

function backupExclusion() {
  return requireNativeModule<{
    excludeFromBackup(uri: string): Promise<void>;
    moveWithoutReplacing(from: string, to: string): Promise<void>;
  }>("BackupExclusion");
}

async function unusedBackupUri(directory: string, filename: string): Promise<string> {
  const stem = filename.replace(/(?: \([0-9]+\))?\.json$/, "");
  let uri = directory + filename;
  for (let suffix = 1; (await FileSystem.getInfoAsync(uri)).exists; suffix++) {
    uri = `${directory}${stem} (${suffix}).json`;
  }
  return uri;
}

type SkippedReason = "damaged" | "unavailable";
type SkippedBackups = Map<string, SkippedReason>;
type BackupFileCheck =
  | { kind: "good"; contents: string; preview: ImportPreviewResult }
  | { kind: SkippedReason; message: string };

/** Read and validate without touching the database. Only a restorable copy counts. */
export async function classifyBackupFile(uri: string): Promise<BackupFileCheck> {
  let contents: string;
  try {
    contents = await FileSystem.readAsStringAsync(uri);
  } catch {
    // Expo reports invalid UTF-8 and I/O failures alike. Check raw access,
    // then retry text once in case the first read failed transiently.
    try {
      await FileSystem.readAsStringAsync(uri, { encoding: FileSystem.EncodingType.Base64 });
    } catch {
      return { kind: "unavailable", message: "Cannot read this file right now. Check access and try again." };
    }
    try {
      contents = await FileSystem.readAsStringAsync(uri);
    } catch {
      return { kind: "damaged", message: "This file cannot be decoded as UTF-8." };
    }
  }
  try {
    return { kind: "good", contents, preview: previewImportMoods(contents) };
  } catch (error) {
    return { kind: "damaged", message: error instanceof Error ? error.message : "Invalid backup data." };
  }
}

// Keep the same decision for a skipped file throughout one scan. Retry next time.
async function readManagedBackup(uri: string, skipped: SkippedBackups): Promise<string | null> {
  if (skipped.has(uri)) return null;
  const file = await classifyBackupFile(uri);
  if (file.kind === "good") return file.contents;
  skipped.set(uri, file.kind);
  return null;
}

async function migrateLegacyIosCacheBackupsIfNeeded(skipped: SkippedBackups): Promise<void> {
  const cache = getLegacyIosCacheBackupDir();
  if (!cache || cache === DEFAULT_BACKUP_DIR || !(await FileSystem.getInfoAsync(cache)).exists) return;

  for (const name of await FileSystem.readDirectoryAsync(cache)) {
    const source = cache + name;
    const parsed = parseBackupFilename(name, source);
    if (!parsed) continue;
    const contents = await readManagedBackup(source, skipped);
    if (contents === null) continue;

    // A previous launch may have published a suffixed copy but stopped before
    // deleting the source. Search all same-day names, even if a suffix is free.
    const existing = await readBackupDirectory(DEFAULT_BACKUP_DIR);
    let verified = false;
    let pendingComparison = false;
    for (const file of existing) {
      if (file.timestamp !== parsed.timestamp) continue;
      if (await readManagedBackup(file.uri, skipped) === contents) {
        verified = true;
        break;
      }
      if (skipped.get(file.uri) === "unavailable") pendingComparison = true;
    }

    // A locked same-day file may already be the published copy. Leave the
    // source in cache until we can confirm a match or a genuine difference.
    if (!verified && pendingComparison) continue;
    if (!verified) {
      // Only this staging name may be reused after a crash. Expo's legacy
      // move/copy removes its destination first, so never use it to publish.
      const staging = DEFAULT_BACKUP_DIR + "." + name + ".migrating";
      const destination = await unusedBackupUri(DEFAULT_BACKUP_DIR, name);
      try {
        await FileSystem.copyAsync({ from: source, to: staging });
        if (await FileSystem.readAsStringAsync(staging) !== contents) {
          throw new Error("Incomplete backup migration");
        }
        await backupExclusion().moveWithoutReplacing(staging, destination);
        if (await FileSystem.readAsStringAsync(destination) !== contents) {
          throw new Error("Backup verification failed");
        }
      } finally {
        await FileSystem.deleteAsync(staging, { idempotent: true });
      }
    }
    await FileSystem.deleteAsync(source, { idempotent: true });
  }
}

/** Marks the private backup folder, and so every file in it, as left out of iCloud and computer backups. */
async function excludeDefaultBackupsFromICloud(): Promise<void> {
  if (Platform.OS !== "ios") return;
  await backupExclusion().excludeFromBackup(DEFAULT_BACKUP_DIR);
}

/** Covers copies that an earlier version saved. Call this when the app starts. */
export async function keepExistingBackupsOutOfICloud(): Promise<void> {
  if (Platform.OS !== "ios") return;
  if ((await FileSystem.getInfoAsync(DEFAULT_BACKUP_DIR)).exists) {
    await excludeDefaultBackupsFromICloud();
  }
}

/** A previous manual backup can justify asking, never opting someone in. */
export async function hasPreviousBackup(): Promise<boolean> {
  return (await AsyncStorage.getItem(LAST_BACKUP_KEY)) !== null;
}

export async function getAutomaticBackupChoice(): Promise<boolean | null> {
  const saved = await AsyncStorage.getItem(AUTOMATIC_BACKUPS_KEY);
  return saved === null ? null : saved === "true";
}

export async function getAutomaticBackupsAllowed(): Promise<boolean> {
  return Platform.OS !== "ios" || (await getAutomaticBackupChoice()) === true;
}

export async function setAutomaticBackupsAllowed(allowed: boolean): Promise<void> {
  await withBackupAccess(async () => {
    if (allowed && Platform.OS === "ios") {
      await ensureBackupDirectory(DEFAULT_BACKUP_DIR);
      await FileSystem.readDirectoryAsync(DEFAULT_BACKUP_DIR);
    }
    await AsyncStorage.setItem(AUTOMATIC_BACKUPS_KEY, String(allowed));
  });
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
async function ensureBackupDirectory(backupDir: string, skipped: SkippedBackups = new Map()): Promise<void> {
  if (backupDir.startsWith("content://")) {
    await FileSystem.StorageAccessFramework.readDirectoryAsync(backupDir);
    return;
  }

  const dirInfo = await FileSystem.getInfoAsync(backupDir);
  if (!dirInfo.exists) {
    await FileSystem.makeDirectoryAsync(backupDir, { intermediates: true });
  }
  if (backupDir === DEFAULT_BACKUP_DIR) {
    // Do not write or migrate into an unmarked folder.
    await excludeDefaultBackupsFromICloud();
    await migrateLegacyIosCacheBackupsIfNeeded(skipped);
  }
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
export function createBackup(): Promise<BackupResult<string>> {
  return withBackupAccess(writeBackup);
}

async function writeBackup(): Promise<BackupResult<string>> {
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
      : Platform.OS === "ios"
        ? await unusedBackupUri(backupDir, filename)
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
      const deletedCount = await applyRetention(fileUri);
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
async function getBackupFiles(skipped: SkippedBackups = new Map()): Promise<BackupFileSummary[]> {
  const backupDir = getBackupDirectory(await getBackupFolder());
  if (Platform.OS === "ios") await ensureBackupDirectory(DEFAULT_BACKUP_DIR, skipped);
  const directories = backupDir === DEFAULT_BACKUP_DIR
    ? [backupDir]
    : [backupDir, DEFAULT_BACKUP_DIR];
  const backupFiles: BackupFileSummary[] = [];
  const seenUris = new Set<string>();

  for (const directory of directories) {
    const files = await readBackupDirectory(directory);
    for (const file of files) {
      if (!seenUris.has(file.uri)) {
        if (await readManagedBackup(file.uri, skipped) === null) continue;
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
export function cleanupOldBackups(createdBackupUri?: string): Promise<number> {
  return withBackupAccess(() => applyRetention(createdBackupUri));
}

async function applyRetention(createdBackupUri?: string): Promise<number> {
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

const TEMP_EXPORT_FILE_PATTERN = /^(?:moodinator-export-.*\.json|therapy-export-.*\.csv)$/;

function isInsideAppCache(uri: string): boolean {
  const cacheDir = FileSystem.cacheDirectory;
  if (!cacheDir || !uri || uri.startsWith("content://")) return false;
  const normalizedCache = cacheDir.endsWith("/") ? cacheDir : `${cacheDir}/`;
  if (!uri.startsWith(normalizedCache)) return false;

  const relative = uri.slice(normalizedCache.length);
  if (!relative || relative.split("/").includes("..")) return false;

  let decoded: string;
  try {
    decoded = decodeURIComponent(uri);
  } catch {
    return false;
  }
  if (!decoded.startsWith(normalizedCache)) return false;
  const decodedRelative = decoded.slice(normalizedCache.length);
  return Boolean(decodedRelative) && !decodedRelative.split("/").includes("..");
}

/**
 * Deletes an Expo DocumentPicker cache copy after reading an import file.
 * Strictly refuses any path outside the app's own cache directory so a
 * user's original file is never touched.
 */
export async function deleteCachedImportCopy(uri: string): Promise<void> {
  if (!isInsideAppCache(uri)) return;
  try {
    await FileSystem.deleteAsync(uri, { idempotent: true });
  } catch (error) {
    console.warn("Could not delete cached import copy:", error);
  }
}

async function clearDirectoryFiles(directory: string, filter?: (name: string) => boolean): Promise<unknown[]> {
  const failures: unknown[] = [];
  let dirInfo: FileSystem.FileInfo;
  try {
    dirInfo = await FileSystem.getInfoAsync(directory);
  } catch (error) {
    failures.push(error);
    return failures;
  }
  if (!dirInfo.exists) return failures;

  let names: string[];
  try {
    names = await FileSystem.readDirectoryAsync(directory);
  } catch (error) {
    failures.push(error);
    return failures;
  }

  for (const name of names) {
    if (filter && !filter(name)) continue;
    try {
      await FileSystem.deleteAsync(`${directory}${name}`, { idempotent: true });
    } catch (error) {
      console.error(`Could not delete in-app file ${name}:`, error);
      failures.push(error);
    }
  }
  return failures;
}

/**
 * Deletes private in-app backups, leftover temporary cache exports, and
 * leftover DocumentPicker cache copies. Never touches user-selected SAF
 * (content://) folders or external exports.
 */
async function clearInternalBackupsUnlocked(): Promise<void> {
  const failures: unknown[] = [];

  failures.push(...(await clearDirectoryFiles(DEFAULT_BACKUP_DIR)));

  const legacyDir = getLegacyIosCacheBackupDir();
  if (legacyDir && legacyDir !== DEFAULT_BACKUP_DIR) {
    failures.push(...(await clearDirectoryFiles(legacyDir)));
  }

  if (FileSystem.cacheDirectory) {
    const cacheDir = FileSystem.cacheDirectory.endsWith("/")
      ? FileSystem.cacheDirectory
      : `${FileSystem.cacheDirectory}/`;
    failures.push(
      ...(await clearDirectoryFiles(cacheDir, (name) =>
        TEMP_EXPORT_FILE_PATTERN.test(name)
      ))
    );
    failures.push(...(await clearDirectoryFiles(`${cacheDir}DocumentPicker/`)));
  }

  if (failures.length > 0) {
    throw failures[0];
  }

  const folderUri = await getBackupFolder();
  if (!folderUri) {
    await AsyncStorage.removeItem(LAST_BACKUP_KEY);
  }
}

export function clearInternalBackups(): Promise<void> {
  return withBackupAccess(clearInternalBackupsUnlocked);
}

/**
 * Gets information about existing backups
 */
export function getBackupInfo() {
  return withBackupAccess(readBackupInfo);
}

async function readBackupInfo(): Promise<{
  damagedCount: number;
  unavailableCount: number;
  count: number;
  latestBackup: number | null;
  totalSize: number;
  files: { uri: string; filename: string; timestamp: number; size: number }[];
  backupDirectory: string;
}> {
  const skipped: SkippedBackups = new Map();
  const backupFiles = await getBackupFiles(skipped);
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

  const damagedCount = [...skipped.values()].filter((reason) => reason === "damaged").length;
  return {
    damagedCount,
    unavailableCount: skipped.size - damagedCount,
    count: backupFiles.length,
    latestBackup: backupFiles[0]?.timestamp ?? null,
    totalSize,
    files,
    backupDirectory: backupDir,
  };
}
