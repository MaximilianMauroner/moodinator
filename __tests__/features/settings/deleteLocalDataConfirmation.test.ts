import { beforeEach, describe, expect, it, vi } from "vitest";

import {
  confirmDeleteLocalMoodData,
  type DeleteLocalDataAlertButton,
} from "../../../src/features/settings/utils/deleteLocalDataConfirmation";
import { InternalBackupDeleteError } from "../../../src/services/localDataErrors";

describe("confirmDeleteLocalMoodData", () => {
  const showAlert = vi.fn();
  const deleteLocalMoodData = vi.fn();
  const loadBackupInfo = vi.fn();
  const setLoading = vi.fn();
  const onError = vi.fn();

  beforeEach(() => {
    vi.clearAllMocks();
    deleteLocalMoodData.mockResolvedValue(undefined);
    loadBackupInfo.mockResolvedValue(undefined);
  });

  function openConfirmation() {
    confirmDeleteLocalMoodData({
      showAlert,
      deleteLocalMoodData,
      loadBackupInfo,
      setLoading,
      onError,
    });
    return showAlert.mock.calls[0][2] as DeleteLocalDataAlertButton[];
  }

  it("does not delete data when the user cancels", () => {
    const buttons = openConfirmation();

    buttons[0].onPress?.();

    expect(buttons[0]).toMatchObject({ text: "Cancel", style: "cancel" });
    expect(deleteLocalMoodData).not.toHaveBeenCalled();
    expect(loadBackupInfo).not.toHaveBeenCalled();
    expect(setLoading).not.toHaveBeenCalled();
  });

  it("deletes local mood data, refreshes backup info, and clears loading when confirmed", async () => {
    const buttons = openConfirmation();

    expect(showAlert).toHaveBeenCalledWith(
      "Delete Local Mood Data?",
      "This permanently deletes your mood entries and in-app backups stored on this device. Separate exports or backup files saved outside the app are not deleted.",
      expect.any(Array)
    );

    await buttons[1].onPress?.();

    expect(buttons[1]).toMatchObject({ text: "Delete Data", style: "destructive" });
    expect(setLoading).toHaveBeenNthCalledWith(1, "delete");
    expect(deleteLocalMoodData).toHaveBeenCalledTimes(1);
    expect(loadBackupInfo).toHaveBeenCalledTimes(1);
    expect(showAlert).toHaveBeenLastCalledWith(
      "Data Deleted",
      "Your local mood entries and in-app backups have been deleted."
    );
    expect(setLoading).toHaveBeenLastCalledWith(null);
  });

  it("shows a plain partial-deletion message instead of Data Deleted when removing backups fails", async () => {
    const error = new InternalBackupDeleteError(new Error("permission denied"));
    deleteLocalMoodData.mockRejectedValue(error);
    const buttons = openConfirmation();

    await buttons[1].onPress?.();

    expect(loadBackupInfo).toHaveBeenCalledTimes(1);
    expect(showAlert).toHaveBeenLastCalledWith(
      "Could Not Delete Backups",
      "Your mood entries were deleted, but some in-app backups could not be removed. Try again or check device storage."
    );
    expect(onError).toHaveBeenCalledWith(error);
    expect(setLoading).toHaveBeenLastCalledWith(null);
  });

  it("shows an error and clears loading when deletion fails", async () => {
    const error = new Error("delete failed");
    deleteLocalMoodData.mockRejectedValue(error);
    const buttons = openConfirmation();

    await buttons[1].onPress?.();

    expect(loadBackupInfo).not.toHaveBeenCalled();
    expect(showAlert).toHaveBeenLastCalledWith(
      "Delete Error",
      "Failed to delete local mood data."
    );
    expect(onError).toHaveBeenCalledWith(error);
    expect(setLoading).toHaveBeenLastCalledWith(null);
  });
});
