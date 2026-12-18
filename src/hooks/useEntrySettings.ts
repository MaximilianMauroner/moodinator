import { useCallback, useMemo } from "react";
import { useSettingsStore } from "@/shared/state/settingsStore";
import type { Emotion } from "@db/types";
import type { ContextLine } from "../../domain/contextPhrases";

// detailedFieldConfig never changes — all fields are always shown in
// detailed mode. Module-level constant avoids re-creating it each render.
const detailedFieldConfig = {
    emotions: true,
    context: true,
    energy: true,
    notes: true,
} as const;

export type EntryPresetCreateResult<T> = {
    value: T;
    created: boolean;
};

function normalizePresetKey(value: string): string {
    return value.trim().toLowerCase();
}

/**
 * Selector hook for entry form settings.
 *
 * Reads from useSettingsStore — no AsyncStorage reads, no focus effects.
 * The store is guaranteed hydrated before any screen mounts (see _layout.tsx).
 */
export function useEntrySettings() {
    const emotions = useSettingsStore((state) => state.emotions);
    const contexts = useSettingsStore((state) => state.contexts);
    const quickEntryPrefs = useSettingsStore((state) => state.quickEntryPrefs);
    const showDetailedLabels = useSettingsStore((state) => state.showDetailedLabels);
    const checkInHand = useSettingsStore((state) => state.checkInHand);
    const contextWithOptions = useSettingsStore((state) => state.contextWithOptions);
    const contextDoingOptions = useSettingsStore((state) => state.contextDoingOptions);

    const createEmotionOption = useCallback(
        async (
            name: string,
            category: Emotion["category"]
        ): Promise<EntryPresetCreateResult<Emotion> | null> => {
            const trimmed = name.trim();
            if (!trimmed) return null;

            const settings = useSettingsStore.getState();
            const existing = settings.emotions.find(
                (emotion) => normalizePresetKey(emotion.name) === normalizePresetKey(trimmed)
            );
            if (existing) {
                return { value: existing, created: false };
            }

            const value: Emotion = { name: trimmed, category, energy: "neutral" };
            await settings.setEmotions([...settings.emotions, value]);
            return { value, created: true };
        },
        []
    );

    /** Adds a tag to one context line's options; "at" is the Where list. */
    const createContextOption = useCallback(
        async (name: string, line: ContextLine = "at"): Promise<EntryPresetCreateResult<string> | null> => {
            const trimmed = name.trim();
            if (!trimmed) return null;

            const settings = useSettingsStore.getState();
            const [current, save] =
                line === "at"
                    ? [settings.contexts, settings.setContexts]
                    : line === "with"
                      ? [settings.contextWithOptions, settings.setContextWithOptions]
                      : [settings.contextDoingOptions, settings.setContextDoingOptions];
            const existing = current.find(
                (context) => normalizePresetKey(context) === normalizePresetKey(trimmed)
            );
            if (existing) {
                return { value: existing, created: false };
            }

            await save([...current, trimmed]);
            return { value: trimmed, created: true };
        },
        []
    );

    const quickEntryFieldConfig = useMemo(
        () => ({
            emotions: quickEntryPrefs.showEmotions,
            context: quickEntryPrefs.showContext,
            energy: quickEntryPrefs.showEnergy,
            notes: quickEntryPrefs.showNotes,
        }),
        [quickEntryPrefs]
    );

    return {
        showDetailedLabels,
        checkInHand,
        emotionOptions: emotions,
        contextOptions: contexts,
        contextWithOptions,
        contextDoingOptions,
        quickEntryPrefs,
        quickEntryFieldConfig,
        detailedFieldConfig,
        createEmotionOption,
        createContextOption,
    };
}
