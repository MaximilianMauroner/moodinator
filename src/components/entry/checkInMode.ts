import type { MoodEntryFieldConfig } from "./moodEntryDraft";

type CheckInSettings = {
  quickEntryFieldConfig: Pick<MoodEntryFieldConfig, "energy">;
  showDetailedLabels: boolean;
  quickEntryPrefs: { useRings?: boolean };
};

/**
 * How Today takes a check-in. The rings and the single-screen check-in need
 * energy; Detailed mode keeps the labelled buttons. Only "calm" shows the
 * week landscape, so History keeps its seven-day card for the other modes.
 */
export function checkInMode(settings: CheckInSettings): "calm" | "rings" | "buttons" {
  if (!settings.quickEntryFieldConfig.energy || settings.showDetailedLabels) return "buttons";
  return settings.quickEntryPrefs.useRings ? "rings" : "calm";
}
