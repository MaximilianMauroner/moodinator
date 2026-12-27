import { create } from "zustand";
import type { CheckInHand, HistoryCardStyle, QuickEntryPrefs } from "@/lib/entrySettings";
import type { Emotion } from "@db/types";
import {
    DEFAULT_SETTINGS_SNAPSHOT,
    settingsService,
    type SettingsSnapshot,
} from "@/services/settingsService";
import { setHapticsEnabled as setHapticsEnabledGlobal } from "@/lib/haptics";

// Note: therapyExportPrefs are intentionally absent. They have only one
// subscriber (therapy-export.tsx) and do not need a global reactive store.
// Storage helpers live in src/lib/therapyExportPrefs.ts.
export type SettingsStore = {
    hydrated: boolean;

    showDetailedLabels: boolean;
    devOptionsEnabled: boolean;
    hapticsEnabled: boolean;
    historyCardStyle: HistoryCardStyle;
    checkInHand: CheckInHand;

    emotions: Emotion[];
    contexts: string[];
    contextWithOptions: string[];
    contextDoingOptions: string[];
    quickEntryPrefs: QuickEntryPrefs;

    hydrate: () => Promise<void>;
    setShowDetailedLabels: (value: boolean) => Promise<void>;
    setDevOptionsEnabled: (value: boolean) => Promise<void>;
    setHapticsEnabled: (value: boolean) => Promise<void>;
    setHistoryCardStyle: (value: HistoryCardStyle) => Promise<void>;
    setCheckInHand: (value: CheckInHand) => Promise<void>;

    setEmotions: (values: Emotion[]) => Promise<void>;
    setContexts: (values: string[]) => Promise<void>;
    setContextWithOptions: (values: string[]) => Promise<void>;
    setContextDoingOptions: (values: string[]) => Promise<void>;
    setQuickEntryPrefs: (prefs: QuickEntryPrefs) => Promise<void>;
};

const writeVersions = new Map<keyof SettingsSnapshot, number>();
const inFlightCounts = new Map<keyof SettingsSnapshot, number>();
const lastCommittedValues = new Map<keyof SettingsSnapshot, unknown>();
const lastCommittedVersions = new Map<keyof SettingsSnapshot, number>();

function bumpWriteVersion(key: keyof SettingsSnapshot): number {
    const next = (writeVersions.get(key) ?? 0) + 1;
    writeVersions.set(key, next);
    return next;
}

export const useSettingsStore = create<SettingsStore>((set, get) => {
    async function persistSetting<K extends keyof SettingsSnapshot>(
        key: K,
        value: SettingsSnapshot[K],
        persist: (next: SettingsSnapshot[K]) => Promise<void>,
        onApply?: (applied: SettingsSnapshot[K]) => void
    ): Promise<void> {
        const activeCount = inFlightCounts.get(key) ?? 0;
        if (activeCount === 0) {
            lastCommittedValues.set(key, get()[key]);
        }
        inFlightCounts.set(key, activeCount + 1);
        const version = bumpWriteVersion(key);

        onApply?.(value);
        set({ [key]: value } as Pick<SettingsStore, K>);

        try {
            await persist(value);
            if (version >= (lastCommittedVersions.get(key) ?? 0)) {
                lastCommittedVersions.set(key, version);
                lastCommittedValues.set(key, value);
            }
        } catch (error) {
            if (writeVersions.get(key) === version) {
                const rollback = lastCommittedValues.get(key) as SettingsSnapshot[K];
                onApply?.(rollback);
                set({ [key]: rollback } as Pick<SettingsStore, K>);
            }
            throw error;
        } finally {
            const remaining = (inFlightCounts.get(key) ?? 1) - 1;
            inFlightCounts.set(key, Math.max(0, remaining));
        }
    }

    return {
        hydrated: false,

        showDetailedLabels: DEFAULT_SETTINGS_SNAPSHOT.showDetailedLabels,
        devOptionsEnabled: DEFAULT_SETTINGS_SNAPSHOT.devOptionsEnabled,
        hapticsEnabled: DEFAULT_SETTINGS_SNAPSHOT.hapticsEnabled,
        historyCardStyle: DEFAULT_SETTINGS_SNAPSHOT.historyCardStyle,
        checkInHand: DEFAULT_SETTINGS_SNAPSHOT.checkInHand,

        emotions: DEFAULT_SETTINGS_SNAPSHOT.emotions,
        contexts: DEFAULT_SETTINGS_SNAPSHOT.contexts,
        contextWithOptions: DEFAULT_SETTINGS_SNAPSHOT.contextWithOptions,
        contextDoingOptions: DEFAULT_SETTINGS_SNAPSHOT.contextDoingOptions,
        quickEntryPrefs: DEFAULT_SETTINGS_SNAPSHOT.quickEntryPrefs,

        hydrate: async () => {
            const snapshot = await settingsService.load();
            setHapticsEnabledGlobal(snapshot.hapticsEnabled);

            for (const key of Object.keys(snapshot) as (keyof SettingsSnapshot)[]) {
                const version = bumpWriteVersion(key);
                lastCommittedVersions.set(key, version);
                lastCommittedValues.set(key, snapshot[key]);
            }

            set({
                hydrated: true,
                ...snapshot,
            });
        },

        setShowDetailedLabels: (value) =>
            persistSetting("showDetailedLabels", value, settingsService.setShowDetailedLabels),

        setDevOptionsEnabled: (value) =>
            persistSetting("devOptionsEnabled", value, settingsService.setDevOptionsEnabled),

        setHapticsEnabled: (value) =>
            persistSetting(
                "hapticsEnabled",
                value,
                settingsService.setHapticsEnabled,
                setHapticsEnabledGlobal
            ),

        setHistoryCardStyle: (value) =>
            persistSetting("historyCardStyle", value, settingsService.setHistoryCardStyle),

        setCheckInHand: (value) =>
            persistSetting("checkInHand", value, settingsService.setCheckInHand),

        setEmotions: (values) =>
            persistSetting("emotions", values, settingsService.setEmotions),

        setContexts: (values) =>
            persistSetting("contexts", values, settingsService.setContexts),

        setContextWithOptions: (values) =>
            persistSetting("contextWithOptions", values, settingsService.setContextWithOptions),

        setContextDoingOptions: (values) =>
            persistSetting("contextDoingOptions", values, settingsService.setContextDoingOptions),

        setQuickEntryPrefs: (prefs) =>
            persistSetting("quickEntryPrefs", prefs, settingsService.setQuickEntryPrefs),
    };
});
