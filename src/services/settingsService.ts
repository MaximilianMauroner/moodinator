import type { Emotion } from "@db/types";
import {
  DEFAULT_CHECK_IN_HAND,
  DEFAULT_CONTEXTS,
  DEFAULT_CONTEXT_DOING,
  DEFAULT_CONTEXT_WITH,
  DEFAULT_EMOTIONS,
  DEFAULT_HISTORY_CARD_STYLE,
  DEFAULT_QUICK_ENTRY_PREFS,
  parseEmotionList,
  parseStringList,
  sanitizeCheckInHand,
  sanitizeHistoryCardStyle,
  type CheckInHand,
  type HistoryCardStyle,
  type QuickEntryPrefs,
} from "@/lib/entrySettings";
import {
  CHECK_IN_HAND_KEY,
  CONTEXT_DOING_OPTIONS_KEY,
  CONTEXT_TAGS_KEY,
  CONTEXT_WITH_OPTIONS_KEY,
  DEV_OPTIONS_KEY,
  EMOTION_PRESETS_KEY,
  HAPTICS_ENABLED_KEY,
  HISTORY_CARD_STYLE_KEY,
  QUICK_ENTRY_PREFS_KEY,
  SHOW_LABELS_KEY,
} from "@/shared/storage/keys";
import {
  getBoolean,
  getJson,
  getString,
  setBoolean,
  setJson,
  setString,
} from "@/shared/storage/asyncStorage";

export type SettingsSnapshot = {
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
};

export const DEFAULT_SETTINGS_SNAPSHOT: SettingsSnapshot = {
  showDetailedLabels: false,
  devOptionsEnabled: false,
  hapticsEnabled: true,
  historyCardStyle: DEFAULT_HISTORY_CARD_STYLE,
  checkInHand: DEFAULT_CHECK_IN_HAND,
  emotions: DEFAULT_EMOTIONS,
  contexts: DEFAULT_CONTEXTS,
  contextWithOptions: DEFAULT_CONTEXT_WITH,
  contextDoingOptions: DEFAULT_CONTEXT_DOING,
  quickEntryPrefs: DEFAULT_QUICK_ENTRY_PREFS,
};

function migrateQuickEntryPrefs(
  value: Partial<QuickEntryPrefs> | null
): QuickEntryPrefs {
  return value
    ? { ...DEFAULT_QUICK_ENTRY_PREFS, ...value }
    : DEFAULT_QUICK_ENTRY_PREFS;
}

export const settingsService = {
  async load(): Promise<SettingsSnapshot> {
    const [
      showDetailedLabels,
      devOptionsEnabled,
      hapticsEnabled,
      historyCardStyle,
      checkInHand,
      emotionsRaw,
      contextsRaw,
      contextWithRaw,
      contextDoingRaw,
      quickEntryPrefsRaw,
    ] = await Promise.all([
      getBoolean(SHOW_LABELS_KEY),
      getBoolean(DEV_OPTIONS_KEY),
      getBoolean(HAPTICS_ENABLED_KEY),
      getString(HISTORY_CARD_STYLE_KEY),
      getString(CHECK_IN_HAND_KEY),
      getJson<unknown>(EMOTION_PRESETS_KEY),
      getJson<unknown>(CONTEXT_TAGS_KEY),
      getJson<unknown>(CONTEXT_WITH_OPTIONS_KEY),
      getJson<unknown>(CONTEXT_DOING_OPTIONS_KEY),
      getJson<Partial<QuickEntryPrefs>>(QUICK_ENTRY_PREFS_KEY),
    ]);

    return {
      showDetailedLabels:
        showDetailedLabels ?? DEFAULT_SETTINGS_SNAPSHOT.showDetailedLabels,
      devOptionsEnabled:
        devOptionsEnabled ?? DEFAULT_SETTINGS_SNAPSHOT.devOptionsEnabled,
      hapticsEnabled: hapticsEnabled ?? DEFAULT_SETTINGS_SNAPSHOT.hapticsEnabled,
      historyCardStyle: sanitizeHistoryCardStyle(historyCardStyle),
      checkInHand: sanitizeCheckInHand(checkInHand),
      emotions: parseEmotionList(emotionsRaw),
      contexts: parseStringList(contextsRaw, DEFAULT_CONTEXTS),
      contextWithOptions: parseStringList(contextWithRaw, DEFAULT_CONTEXT_WITH),
      contextDoingOptions: parseStringList(contextDoingRaw, DEFAULT_CONTEXT_DOING),
      quickEntryPrefs: migrateQuickEntryPrefs(quickEntryPrefsRaw),
    };
  },

  setShowDetailedLabels(value: boolean): Promise<void> {
    return setBoolean(SHOW_LABELS_KEY, value);
  },

  setDevOptionsEnabled(value: boolean): Promise<void> {
    return setBoolean(DEV_OPTIONS_KEY, value);
  },

  setHapticsEnabled(value: boolean): Promise<void> {
    return setBoolean(HAPTICS_ENABLED_KEY, value);
  },

  setHistoryCardStyle(value: HistoryCardStyle): Promise<void> {
    return setString(HISTORY_CARD_STYLE_KEY, value);
  },

  setCheckInHand(value: CheckInHand): Promise<void> {
    return setString(CHECK_IN_HAND_KEY, value);
  },

  setEmotions(values: Emotion[]): Promise<void> {
    return setJson(EMOTION_PRESETS_KEY, values);
  },

  setContexts(values: string[]): Promise<void> {
    return setJson(CONTEXT_TAGS_KEY, values);
  },

  setContextWithOptions(values: string[]): Promise<void> {
    return setJson(CONTEXT_WITH_OPTIONS_KEY, values);
  },

  setContextDoingOptions(values: string[]): Promise<void> {
    return setJson(CONTEXT_DOING_OPTIONS_KEY, values);
  },

  setQuickEntryPrefs(prefs: QuickEntryPrefs): Promise<void> {
    return setJson(QUICK_ENTRY_PREFS_KEY, prefs);
  },
};
