import React, { useEffect, useState } from "react";
import {
  View,
  Text,
  Pressable,
  Platform,
  TouchableOpacity,
  ActivityIndicator,
  StyleSheet,
} from "react-native";
import * as FileSystem from "expo-file-system/legacy";
import * as Sharing from "expo-sharing";
import * as Clipboard from "expo-clipboard";
import Ionicons from "@expo/vector-icons/Ionicons";
import { PrivateModal } from "@/components/ui/PrivateModal";
import { PrivateDateTimePicker } from "@/components/ui/PrivateDateTimePicker";
import { useModalAlert } from "@/components/ui/AppAlert";
import {
  dataPortabilityService,
  type ExportRange,
} from "@/services/dataPortabilityService";

async function shareJsonData(
  jsonData: string,
  fileName: string,
  alert: ReturnType<typeof useModalAlert>["alert"],
  onComplete: () => void
) {
  if (Platform.OS === "android") {
    const permissions =
      await FileSystem.StorageAccessFramework.requestDirectoryPermissionsAsync();
    if (!permissions.granted) {
      alert(
        "Permission Denied",
        "Please grant folder access to save the export."
      );
      return;
    }

    const fileUri = await FileSystem.StorageAccessFramework.createFileAsync(
      permissions.directoryUri,
      fileName,
      "application/json"
    );
    await FileSystem.writeAsStringAsync(fileUri, jsonData, {
      encoding: FileSystem.EncodingType.UTF8,
    });
    alert("Export Saved", "Your export was saved to the selected folder.", [{ text: "OK", onPress: onComplete }]);
    return;
  }

  const fileUri = `${FileSystem.cacheDirectory}${fileName}`;
  await FileSystem.writeAsStringAsync(fileUri, jsonData, {
    encoding: FileSystem.EncodingType.UTF8,
  });

  try {
    if (await Sharing.isAvailableAsync()) {
      await Sharing.shareAsync(fileUri, {
        mimeType: "application/json",
        dialogTitle: "Moodinator Export",
      });
      onComplete();
    } else {
      alert(
        "Copy sensitive data?",
        "Sharing is unavailable. Copying puts the full JSON export on your clipboard, where other apps may be able to read it.",
        [
          { text: "Cancel", style: "cancel" },
          {
            text: "Copy JSON",
            onPress: () => {
              void Clipboard.setStringAsync(jsonData)
                .then(() => alert("Copied", "The JSON export was copied to your clipboard.", [{ text: "OK", onPress: onComplete }]))
                .catch(() => alert("Error", "The export could not be copied."));
            },
          },
        ]
      );
    }
  } finally {
    try {
      await FileSystem.deleteAsync(fileUri, { idempotent: true });
    } catch (e) {
      console.warn("Cleanup failed:", e);
    }
  }
}

export function ExportModal({
  visible,
  onClose,
}: {
  visible: boolean;
  onClose: () => void;
}) {
  const { alert, alertView, hasAlert, onRequestClose: alertBack } = useModalAlert(visible);
  const [loading, setLoading] = useState(false);
  const [exportRange, setExportRange] = useState<ExportRange>("week");
  const [customStartDate, setCustomStartDate] = useState(() => {
    const date = new Date();
    date.setDate(date.getDate() - 6);
    return date;
  });
  const [customEndDate, setCustomEndDate] = useState(() => new Date());
  const [showStartDatePicker, setShowStartDatePicker] = useState(false);
  const [showEndDatePicker, setShowEndDatePicker] = useState(false);

  useEffect(() => {
    if (!visible) {
      return;
    }
    const start = new Date();
    start.setDate(start.getDate() - 6);
    setCustomStartDate(start);
    setCustomEndDate(new Date());
    setExportRange("week");
    setShowStartDatePicker(false);
    setShowEndDatePicker(false);
    setLoading(false);
  }, [visible]);

  const performExportShare = async () => {
    try {
      setLoading(true);
      const exportResult = await dataPortabilityService.createExport({
        range: exportRange,
        customStartDate,
        customEndDate,
      });

      if (!exportResult.ok) {
        alert(exportResult.title, exportResult.message);
        return;
      }

      await shareJsonData(exportResult.jsonData, exportResult.fileName, alert, onClose);
    } catch (error) {
      alert("Export Error", "Failed to export mood data");
      console.error(error);
    } finally {
      setLoading(false);
    }
  };

  const handleExportShare = () => {
    const rangeLabel =
      exportRange === "week" ? "Last 7 days" :
      exportRange === "month" ? "Last 30 days" :
      exportRange === "full" ? "All mood history" :
      `${customStartDate.toLocaleDateString()} to ${customEndDate.toLocaleDateString()}`;
    alert(
      "Review data export",
      `${rangeLabel}\n\nThis unencrypted JSON may include sensitive mood entries and notes. It does not include app settings or standalone preset lists. After saving or sharing it, Moodinator cannot control where it is stored or forwarded.`,
      [
        { text: "Back and edit", style: "cancel" },
        { text: "Create export", onPress: () => void performExportShare() },
      ]
    );
  };

  return (
    <PrivateModal
      visible={visible}
      transparent
      animationType="slide"
      onRequestClose={alertBack ?? (loading ? () => {} : onClose)}
    >
      <View className="flex-1 justify-end bg-black/40">
        <View
          accessibilityElementsHidden={hasAlert}
          importantForAccessibility={hasAlert ? "no-hide-descendants" : "auto"}
          className="rounded-t-3xl p-6 pb-10 bg-paper-100 dark:bg-paper-900 border-t border-sand-300 dark:border-paper-800"
        >
          <View className="items-center mb-6">
            <View className="w-12 h-1.5 rounded-full mb-4 bg-sand-300 dark:bg-sand-800" />
            <Text className="text-xl font-bold text-paper-800 dark:text-paper-200">
              Export Data
            </Text>
          </View>

          <View className="rounded-xl p-3 mb-4 bg-coral-50 dark:bg-coral-900/20 border border-coral-200 dark:border-coral-700">
            <Text className="text-xs leading-5 text-coral-700 dark:text-coral-200">
              Your data stays local until you save, share, or copy this export. Review the range before continuing.
            </Text>
          </View>

          <View className="flex-row p-1 rounded-xl mb-6 bg-paper-200 dark:bg-paper-800">
            {(["week", "month", "custom", "full"] as const).map((opt) => (
              <Pressable
                key={opt}
                onPress={() => setExportRange(opt)}
                className={`flex-1 py-2 rounded-lg ${
                  exportRange === opt ? "bg-white dark:bg-sand-800" : ""
                }`}
                style={exportRange === opt ? localStyles.segmentShadow : undefined}
                accessibilityRole="radio"
                accessibilityState={{ selected: exportRange === opt }}
              >
                <Text
                  className={`text-center font-medium capitalize ${
                    exportRange === opt
                      ? "text-paper-800 dark:text-paper-200"
                      : "text-paper-700 dark:text-paper-400"
                  }`}
                >
                  {opt === "week"
                    ? "7 Days"
                    : opt === "month"
                      ? "30 Days"
                      : opt === "custom"
                        ? "Custom"
                        : "All history"}
                </Text>
              </Pressable>
            ))}
          </View>

          {exportRange === "custom" && (
            <View className="flex-row gap-3 mb-6">
              <Pressable
                onPress={() => setShowStartDatePicker(true)}
                className="flex-1 p-3 rounded-xl bg-paper-200 dark:bg-paper-800 border border-sand-300 dark:border-sand-800"
                accessibilityRole="button"
                accessibilityLabel={`Choose start date, currently ${customStartDate.toLocaleDateString()}`}
              >
                    <Text className="text-xs mb-1 text-paper-700 dark:text-paper-400">
                      From
                    </Text>
                <Text className="text-base font-medium text-paper-800 dark:text-paper-200">
                  {customStartDate.toLocaleDateString()}
                </Text>
              </Pressable>
              <Pressable
                onPress={() => setShowEndDatePicker(true)}
                className="flex-1 p-3 rounded-xl bg-paper-200 dark:bg-paper-800 border border-sand-300 dark:border-sand-800"
                accessibilityRole="button"
                accessibilityLabel={`Choose end date, currently ${customEndDate.toLocaleDateString()}`}
              >
                    <Text className="text-xs mb-1 text-paper-700 dark:text-paper-400">
                      To
                    </Text>
                <Text className="text-base font-medium text-paper-800 dark:text-paper-200">
                  {customEndDate.toLocaleDateString()}
                </Text>
              </Pressable>
            </View>
          )}

          {showStartDatePicker && (
            <PrivateDateTimePicker
              value={customStartDate}
              mode="date"
              display={Platform.OS === "ios" ? "spinner" : "default"}
              maximumDate={customEndDate}
              onChange={(e, d) => {
                if (Platform.OS !== "ios") {
                  setShowStartDatePicker(false);
                }
                if (d) {
                  setCustomStartDate(d);
                }
              }}
            />
          )}
          {showEndDatePicker && (
            <PrivateDateTimePicker
              value={customEndDate}
              mode="date"
              display={Platform.OS === "ios" ? "spinner" : "default"}
              minimumDate={customStartDate}
              maximumDate={new Date()}
              onChange={(e, d) => {
                if (Platform.OS !== "ios") {
                  setShowEndDatePicker(false);
                }
                if (d) {
                  setCustomEndDate(d);
                }
              }}
            />
          )}

          <View className="gap-3">
            <TouchableOpacity
              onPress={handleExportShare}
              accessibilityRole="button"
              accessibilityLabel="Share JSON"
              disabled={loading}
              className="p-4 rounded-xl flex-row justify-center items-center bg-sage-600 dark:bg-sage-600"
            >
              {loading ? (
                <ActivityIndicator color="white" />
              ) : (
                <>
                  <Ionicons
                    name="share-outline"
                    size={20}
                    color="white"
                    style={{ marginRight: 8 }}
                  />
                  <Text className="text-white font-bold text-base">
                    Share JSON
                  </Text>
                </>
              )}
            </TouchableOpacity>

            <TouchableOpacity
              onPress={onClose}
              accessibilityRole="button"
              accessibilityLabel="Cancel export"
              disabled={loading}
              className="p-4 rounded-xl items-center bg-paper-200 dark:bg-paper-800"
            >
              <Text className="font-semibold text-paper-700 dark:text-sand-400">
                Cancel
              </Text>
            </TouchableOpacity>
          </View>
        </View>
        {alertView}
      </View>
    </PrivateModal>
  );
}

const localStyles = StyleSheet.create({
  segmentShadow: {
    shadowColor: "#000",
    shadowOffset: { width: 0, height: 1 },
    shadowOpacity: 0.1,
    shadowRadius: 2,
    elevation: 2,
  },
});
