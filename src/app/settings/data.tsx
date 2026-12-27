import React, { useCallback, useEffect, useRef, useState } from "react";
import { View, Text, ScrollView, TouchableOpacity, Platform, ActivityIndicator } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { useColorScheme } from "nativewind";
import Ionicons from "@expo/vector-icons/Ionicons";
import * as DocumentPicker from "expo-document-picker";
import * as FileSystem from "expo-file-system/legacy";
import * as Sharing from "expo-sharing";
import { SettingsPageHeader } from "@/features/settings/components/SettingsPageHeader";
import { SettingsSection } from "@/features/settings/components/SettingsSection";
import { SettingRow } from "@/features/settings/components/SettingRow";
import { ToggleRow } from "@/features/settings/components/ToggleRow";
import { ExportModal } from "@/features/settings/components/ExportModal";
import { formatBackupDate, formatBackupFolderPath } from "@/features/settings/utils/backupFormat";
import { confirmDeleteLocalMoodData } from "@/features/settings/utils/deleteLocalDataConfirmation";
import { dataPortabilityService, type BackupInfoSummary } from "@/services/dataPortabilityService";
import { Alert } from "@/components/ui/AppAlert";
import { getThemedColor } from "@/constants/colors";

export default function DataSettingsScreen() {
  const { colorScheme } = useColorScheme();
  const isDark = colorScheme === "dark";

  const [loading, setLoading] = useState<"import" | "backup" | "delete" | null>(null);
  const [exportModalVisible, setExportModalVisible] = useState(false);
  const [backupInfo, setBackupInfo] = useState<BackupInfoSummary | null>(null);
  const [backupFolderUri, setBackupFolderUri] = useState<string | null>(null);
  const [backupError, setBackupError] = useState(false);
  const [automaticBackups, setAutomaticBackups] = useState<boolean | "loading" | "error">("loading");
  const updatingBackups = useRef(false);

  const skipped = [
    backupInfo?.damagedCount && `${backupInfo.damagedCount} damaged`,
    backupInfo?.unavailableCount && `${backupInfo.unavailableCount} unavailable`,
  ].filter(Boolean).join(", ");

  /** Returns false when the backup status could not be read. */
  const loadBackupInfo = useCallback(async () => {
    try {
      const folderUri = await dataPortabilityService.getBackupFolder();
      setBackupFolderUri(folderUri);
      const info = await dataPortabilityService.getBackupInfo();
      setBackupInfo(info);
      setBackupError(false);
      return true;
    } catch (error) {
      console.error("Error loading backup status:", error);
      setBackupInfo(null);
      setBackupError(true);
      return false;
    }
  }, []);

  useEffect(() => {
    loadBackupInfo();
  }, [loadBackupInfo]);

  const loadAutomaticBackups = useCallback(async () => {
    if (Platform.OS !== "ios" || updatingBackups.current) return;
    updatingBackups.current = true;
    setAutomaticBackups("loading");
    try {
      setAutomaticBackups(await dataPortabilityService.getAutomaticBackupsAllowed());
    } catch {
      setAutomaticBackups("error");
    } finally {
      updatingBackups.current = false;
    }
  }, []);

  useEffect(() => { void loadAutomaticBackups(); }, [loadAutomaticBackups]);

  const handleAutomaticBackupsChange = useCallback(async (allowed: boolean) => {
    if (updatingBackups.current) return;
    updatingBackups.current = true;
    setAutomaticBackups("loading");
    try {
      await dataPortabilityService.setAutomaticBackupsAllowed(allowed);
      setAutomaticBackups(allowed);
    } catch {
      setAutomaticBackups(automaticBackups);
      Alert.alert(allowed ? "Automatic backups are paused" : "Not Saved",
        "Could not apply the automatic backup setting. Check device storage and background access, then try again.");
    } finally {
      updatingBackups.current = false;
    }
  }, [automaticBackups]);

  const handleRunBackupNow = useCallback(async () => {
    try {
      setLoading("backup");
      const backupResult = await dataPortabilityService.runBackupNow();
      await loadBackupInfo();
      Alert.alert(backupResult.title, backupResult.message);
    } catch (error) {
      Alert.alert("Backup Error", "Could not create a backup. Check available storage and folder access, then try again.");
      console.error(error);
    } finally {
      setLoading(null);
    }
  }, [loadBackupInfo]);

  const handleShareBackup = useCallback(async (uri: string) => {
    try {
      if (!(await Sharing.isAvailableAsync())) {
        Alert.alert("Sharing Unavailable", "This device cannot share files right now. Try again later.");
        return;
      }
      await Sharing.shareAsync(uri, { mimeType: "application/json", UTI: "public.json" });
    } catch (error) {
      Alert.alert("Could Not Share Backup", "The backup could not be shared. Try again.");
      console.error(error);
    }
  }, []);

  const handleSelectBackupFolder = useCallback(async () => {
    try {
      if (Platform.OS === "android") {
        const permissions =
          await FileSystem.StorageAccessFramework.requestDirectoryPermissionsAsync();
        if (permissions.granted) {
          const folderUri = permissions.directoryUri;
          await dataPortabilityService.setBackupFolder(folderUri);
          setBackupFolderUri(folderUri);
          if (await loadBackupInfo()) {
            Alert.alert("Backup Folder Selected", "Backups will now be saved to the selected folder.");
          } else {
            Alert.alert(
              "Could Not Read Backups",
              "Moodinator saved this folder but could not read the backup status, so backups can fail. Check folder access and device storage, then try again."
            );
          }
        } else {
          Alert.alert("Permission Denied", "Please grant folder access to enable backup functionality.");
        }
      } else {
        Alert.alert("Backup Location", "On iOS, backups are saved to the app's Documents folder.");
      }
    } catch (error) {
      console.error("Error selecting backup folder:", error);
      Alert.alert("Error", "Failed to select backup folder.");
    }
  }, [loadBackupInfo]);

  const handleImport = useCallback(async () => {
    try {
      setLoading("import");
      const result = await DocumentPicker.getDocumentAsync({ type: "application/json" });
      if (result.canceled) {
        setLoading(null);
        return;
      }
      const { contents: fileContent, preview: importPreview } =
        await dataPortabilityService.readImportFile(result.assets[0].uri);
      Alert.alert(
        "Replace Current Data?",
        `${dataPortabilityService.summarizeImportPreview(importPreview)} This cannot be undone unless you have a separate Data Export or Backup.`,
        [
          {
            text: "Cancel",
            style: "cancel",
            onPress: () => setLoading(null),
          },
          {
            text: "Export Current Data First",
            onPress: () => {
              setLoading(null);
              setExportModalVisible(true);
            },
          },
          {
            text: "Replace Data",
            style: "destructive",
            onPress: async () => {
              try {
                const importResult = await dataPortabilityService.importData(fileContent);
                Alert.alert(
                  "Import Successful",
                  dataPortabilityService.summarizeImportResult(importResult)
                );
              } catch (error) {
                Alert.alert(
                  "Import Error",
                  error instanceof Error ? error.message : "Failed to import mood data."
                );
                console.error(error);
              } finally {
                setLoading(null);
              }
            },
          },
        ]
      );
      return;
    } catch (error) {
      Alert.alert(
        "Import Error",
        error instanceof Error ? error.message : "Failed to import mood data."
      );
      console.error(error);
      setLoading(null);
    }
  }, []);

  const handleDeleteLocalMoodData = useCallback(() => {
    confirmDeleteLocalMoodData({
      showAlert: Alert.alert,
      deleteLocalMoodData: dataPortabilityService.deleteLocalMoodData,
      loadBackupInfo,
      setLoading,
      onError: console.error,
    });
  }, [loadBackupInfo]);

  return (
    <SafeAreaView className="flex-1 bg-paper-100 dark:bg-paper-900" edges={["top"]}>
      <SettingsPageHeader
        title="Data & Backups"
        subtitle="Data"
        icon="folder-outline"
        accentColor="sage"
      />

      <ScrollView
        className="flex-1"
        contentContainerStyle={{ paddingBottom: 40, paddingTop: 16 }}
        showsVerticalScrollIndicator={false}
      >
        {/* Backup status banner */}
        <View className="mx-4 mb-4 p-4 rounded-2xl bg-sage-100 dark:bg-sage-600/20">
          <View className="flex-row items-center mb-2">
            <Ionicons
              name={backupInfo && backupInfo.count > 0 ? "folder-open-outline" : "folder-outline"}
              size={20}
              color={getThemedColor("iconAccent", isDark)}
              style={{ marginRight: 8 }}
            />
            <Text className="text-base font-bold text-sage-600 dark:text-sage-300">
              {backupError ? "Could not read backups" : backupInfo
                ? backupInfo.count > 0
                  ? `${backupInfo.count} backup${backupInfo.count === 1 ? "" : "s"} saved`
                  : skipped ? "No readable backups" : "No backups yet"
                : "Checking..."}
            </Text>
          </View>
          {backupError && (
            <Text className="text-xs text-paper-700 dark:text-sand-400">
              {Platform.OS === "android"
                ? "Select the backup folder again below, then retry."
                : "Could not verify backup storage. Older copies may be included in device backups."}
            </Text>
          )}
          {backupError && Platform.OS === "ios" && (
            <TouchableOpacity accessibilityRole="button" onPress={loadBackupInfo}>
              <Text className="text-sm text-paper-700 dark:text-sand-400">Retry backup protection and listing</Text>
            </TouchableOpacity>
          )}
          {Boolean(skipped) && (
            <TouchableOpacity accessibilityRole="button" accessibilityLabel="Retry skipped backups"
              accessibilityHint={`Skipped backup files: ${skipped}. Files were left in place.`} onPress={loadBackupInfo}>
              <Text className="text-sm text-paper-700 dark:text-sand-400" accessibilityRole="alert">
                {`Skipped backup files: ${skipped}. Files were left in place. Tap to retry.`}
              </Text>
            </TouchableOpacity>
          )}
          {backupInfo?.latestBackup && (
            <Text className="text-xs text-paper-700 dark:text-sand-400">
              Last backup: {formatBackupDate(backupInfo.latestBackup)}
            </Text>
          )}
        </View>

        <SettingsSection title="Data Export">
          <SettingRow
            label="Export Data"
            subLabel="Save your history as JSON file"
            icon="download-outline"
            onPress={() => setExportModalVisible(true)}
            isLast
          />
        </SettingsSection>

        <SettingsSection title="Data Import">
          <SettingRow
            label="Import Data"
            subLabel="Replace current data from a JSON export or backup"
            icon="document-outline"
            onPress={handleImport}
            isLast
            action={
              loading === "import" ? (
                <ActivityIndicator size="small" color={getThemedColor("iconAccent", isDark)} />
              ) : undefined
            }
          />
        </SettingsSection>

        <SettingsSection
          title="Delete Local Data"
          footer="This affects Moodinator data stored inside the app. It does not delete files you exported or backup files saved outside the app."
        >
          <SettingRow
            label="Delete Mood Data"
            subLabel="Permanently remove mood entries and in-app backups from this device"
            icon="trash-outline"
            destructive
            onPress={handleDeleteLocalMoodData}
            isLast
            action={
              loading === "delete" ? (
                <ActivityIndicator size="small" color={getThemedColor("iconDanger", isDark)} />
              ) : undefined
            }
          />
        </SettingsSection>

        <SettingsSection
          title="Periodic Backups"
          footer={
            Platform.OS === "ios"
              ? "Backups are not encrypted. The app requests exclusion from iCloud and computer backups. Older copies may still be included. You may lose copies if you delete the app or lose this device. iOS decides when automatic backups run."
              : "Backups are files saved on this device or in the folder you choose. The system may use network availability only to schedule background work; Moodinator does not upload your data."
          }
        >
          {Platform.OS === "android" && (
            <SettingRow
              label="Backup Folder"
              subLabel={
                backupFolderUri
                  ? `Location: ${formatBackupFolderPath(backupFolderUri)}`
                  : "Choose a folder for automatic unencrypted backups. Its provider may sync them online."
              }
              icon="folder-outline"
              onPress={handleSelectBackupFolder}
            />
          )}
          {Platform.OS === "ios" && automaticBackups === "loading" && (
            <SettingRow label="Checking Automatic Backups…" />
          )}
          {Platform.OS === "ios" && automaticBackups === "error" && (
            <>
              <SettingRow label="Retry Automatic Backups" subLabel="Could not confirm the setting or schedule. Backups may still run." onPress={loadAutomaticBackups} />
              <SettingRow label="Turn Off Automatic Backups" onPress={() => handleAutomaticBackupsChange(false)} />
            </>
          )}
          {Platform.OS === "ios" && typeof automaticBackups === "boolean" && (
            <ToggleRow
              title="Automatic Backups"
              description="Save a copy of your entries about once a week"
              icon="time-outline"
              value={automaticBackups}
              onChange={handleAutomaticBackupsChange}
            />
          )}
          <SettingRow
            label="Backup Status"
            subLabel={
              backupError ? "Check folder access, then retry" : backupInfo
                ? `${backupInfo.count} backup(s), last: ${formatBackupDate(backupInfo.latestBackup)}`
                : "Checking backup status..."
            }
            icon="cloud-done-outline"
            isLast
            action={
              <TouchableOpacity onPress={handleRunBackupNow} disabled={loading === "backup"}>
                <View className="px-3 py-1.5 rounded-full bg-sage-100 dark:bg-sage-600/20">
                  {loading === "backup" ? (
                    <ActivityIndicator size="small" color={getThemedColor("iconAccent", isDark)} />
                  ) : (
                    <Text className="font-semibold text-xs text-sage-600 dark:text-sage-300">
                      Run Backup
                    </Text>
                  )}
                </View>
              </TouchableOpacity>
            }
          />
        </SettingsSection>

        {Platform.OS === "ios" && backupInfo && backupInfo.files.length > 0 && (
          <SettingsSection
            title="Saved Backups"
            footer="Shared copies are not encrypted. Save one to Files to restore it later with Import Data."
          >
            {backupInfo.files.map((file, index) => (
              <SettingRow
                key={file.uri}
                label={`Share backup from ${formatBackupDate(file.timestamp)}`}
                subLabel={file.filename}
                icon="share-outline"
                onPress={() => handleShareBackup(file.uri)}
                isLast={index === backupInfo.files.length - 1}
              />
            ))}
          </SettingsSection>
        )}
      </ScrollView>

      <ExportModal visible={exportModalVisible} onClose={() => setExportModalVisible(false)} />
    </SafeAreaView>
  );
}
