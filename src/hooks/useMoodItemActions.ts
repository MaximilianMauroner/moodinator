import { useCallback } from "react";
import type { MoodEntry } from "@db/types";
import type { SwipeDirection } from "@/types/mood";
import { haptics } from "@/lib/haptics";
import { toastService } from "@/services/toastService";
import { useMoodsStore } from "@/shared/state/moodsStore";

interface UseMoodItemActionsParams {
  setEditingEntry: (entry: MoodEntry) => void;
}

/**
 * Hook for handling mood item actions (delete, swipe, long press).
 */
export function useMoodItemActions({
  setEditingEntry,
}: UseMoodItemActionsParams) {
  const SWIPE_THRESHOLD = 100;
  const removeMood = useMoodsStore((state) => state.remove);
  const restoreMood = useMoodsStore((state) => state.restore);

  const handleDeleteMood = useCallback(
    async (mood: MoodEntry) => {
      haptics.reject();
      let removed: MoodEntry | null | undefined;
      try {
        removed = await removeMood(mood.id);
      } catch (error) {
        console.error("Failed to delete mood entry:", error);
        toastService.error("Delete failed", "The entry was not removed.");
        return;
      }
      toastService.showDeletedMood(removed ?? mood, async (deletedMood) => {
        haptics.commit();
        await restoreMood({
          mood: deletedMood.mood,
          note: deletedMood.note,
          timestamp: deletedMood.timestamp,
          utcOffsetMinutes: deletedMood.utcOffsetMinutes ?? null,
          emotions: deletedMood.emotions,
          contextTags: deletedMood.contextTags,
          contextWith: deletedMood.contextWith,
          contextDoing: deletedMood.contextDoing,
          energy: deletedMood.energy,
          moodScale: deletedMood.moodScale,
          basedOnEntryId: deletedMood.basedOnEntryId,
        });
      });
    },
    [removeMood, restoreMood]
  );

  const onSwipeableWillOpen = useCallback(
    (direction: SwipeDirection, mood: MoodEntry) => {
      if (direction === "left") {
        setEditingEntry(mood);
      } else if (direction === "right") {
        handleDeleteMood(mood);
      }
    },
    [handleDeleteMood, setEditingEntry]
  );

  const handleMoodItemLongPress = useCallback(
    (mood: MoodEntry, openDateModal: (mood: MoodEntry) => void) => {
      openDateModal(mood);
    },
    []
  );

  return {
    SWIPE_THRESHOLD,
    handleDeleteMood,
    onSwipeableWillOpen,
    handleMoodItemLongPress,
  };
}
