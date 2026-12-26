import { getMoodCount } from "@db/db";
import { Platform } from "react-native";
import { Alert } from "@/components/ui/AppAlert";
import { getAutomaticBackupChoice, hasPreviousBackup, keepExistingBackupsOutOfICloud, setAutomaticBackupsAllowed } from "@db/backup";
import { isBackupTaskRegistered, registerBackgroundBackupTask } from "@db/backgroundBackup";

async function protectExistingCopies() {
  try {
    await keepExistingBackupsOutOfICloud();
  } catch {
    Alert.alert("Backup protection unavailable",
      "Older unencrypted copies may be included in iCloud or computer backups. New private copies are blocked until the folder can be protected.",
      [{ text: "Later" }, { text: "Retry", onPress: protectExistingCopies }]);
  }
}

async function saveChoice(allowed: boolean) {
  try {
    if (allowed) {
      try {
        await registerBackgroundBackupTask();
      } catch (error) {
        // Remember that the question was answered without claiming a schedule.
        await setAutomaticBackupsAllowed(false);
        throw error;
      }
    }
    await setAutomaticBackupsAllowed(allowed);
  } catch {
    Alert.alert("Automatic backups are paused",
      "Could not apply your choice. Try again in Settings → Data & Backups.");
  }
}

const INVITATION_ENTRY_COUNT = 3;

export async function shouldOfferAutomaticBackups(): Promise<boolean> {
  try {
    // Settings may have changed while another dialog was open.
    return await getMoodCount() >= INVITATION_ENTRY_COUNT && await getAutomaticBackupChoice() === null;
  } catch {
    // An optional invitation can wait until the next launch.
    return false;
  }
}

export function offerAutomaticBackups() {
  Alert.alert("Turn on automatic backups?",
    "Save an unencrypted copy of your entries in this app about once a week. iOS decides when backups run. You can change this in Settings → Data & Backups.",
    [{ text: "Keep Off", onPress: () => saveChoice(false) },
      { text: "Turn On", onPress: () => saveChoice(true) }]);
}

async function checkSchedule(onUndecided: () => void) {
  try {
    const choice = await getAutomaticBackupChoice();
    if (choice === true) {
      await registerBackgroundBackupTask();
    } else if (choice === null && (await hasPreviousBackup() || await isBackupTaskRegistered())) {
      Alert.alert("Automatic backups are paused",
        "After this update, choose whether to save unencrypted copies in the app about once a week. iOS decides when they run. Your existing copies are unchanged.",
        [{ text: "Keep Off", onPress: () => saveChoice(false) },
          { text: "Turn On", onPress: () => saveChoice(true) }]);
    } else if (choice === null) {
      onUndecided();
    }
  } catch {
    Alert.alert("Automatic backups unavailable",
      "Moodinator could not confirm your backup schedule. Do not rely on automatic copies until you check Data & Backups.",
      [{ text: "Later" }, { text: "Retry", onPress: () => checkSchedule(onUndecided) }]);
  }
}

export function startBackups(onUndecided: () => void) {
  if (Platform.OS === "ios") {
    void protectExistingCopies();
    void checkSchedule(onUndecided);
  } else {
    void registerBackgroundBackupTask().catch((error) => console.error("Could not register backups", error));
  }
}
