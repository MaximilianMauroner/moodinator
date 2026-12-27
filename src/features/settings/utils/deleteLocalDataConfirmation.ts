import { InternalBackupDeleteError } from "@/services/localDataErrors";

export type DeleteLocalDataLoadingState = "delete" | null;

export type DeleteLocalDataAlertButton = {
  text: string;
  style?: "cancel" | "destructive";
  onPress?: () => void | Promise<void>;
};

export type DeleteLocalDataConfirmationOptions = {
  showAlert: (
    title: string,
    message?: string,
    buttons?: DeleteLocalDataAlertButton[]
  ) => void;
  deleteLocalMoodData: () => Promise<void>;
  loadBackupInfo: () => Promise<unknown>;
  setLoading: (loading: DeleteLocalDataLoadingState) => void;
  onError?: (error: unknown) => void;
};

export function confirmDeleteLocalMoodData({
  showAlert,
  deleteLocalMoodData,
  loadBackupInfo,
  setLoading,
  onError = console.error,
}: DeleteLocalDataConfirmationOptions): void {
  showAlert(
    "Delete Local Mood Data?",
    "This permanently deletes your mood entries and in-app backups stored on this device. Separate exports or backup files saved outside the app are not deleted.",
    [
      { text: "Cancel", style: "cancel" },
      {
        text: "Delete Data",
        style: "destructive",
        onPress: async () => {
          try {
            setLoading("delete");
            await deleteLocalMoodData();
            await loadBackupInfo();
            showAlert(
              "Data Deleted",
              "Your local mood entries and in-app backups have been deleted."
            );
          } catch (error) {
            if (error instanceof InternalBackupDeleteError) {
              await loadBackupInfo().catch(() => undefined);
              showAlert(
                "Could Not Delete Backups",
                "Your mood entries were deleted, but some in-app backups could not be removed. Try again or check device storage."
              );
            } else {
              showAlert("Delete Error", "Failed to delete local mood data.");
            }
            onError(error);
          } finally {
            setLoading(null);
          }
        },
      },
    ]
  );
}
