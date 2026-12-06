import AsyncStorage from "@react-native-async-storage/async-storage";
import { beforeEach, describe, expect, it } from "vitest";

import {
  DEFAULT_CONTEXTS,
  DEFAULT_CONTEXT_DOING,
  DEFAULT_CONTEXT_WITH,
  DEFAULT_EMOTIONS,
  DEFAULT_HISTORY_CARD_STYLE,
  DEFAULT_QUICK_ENTRY_PREFS,
} from "../../src/lib/entrySettings";
import { settingsService } from "../../src/services/settingsService";
import {
  CHECK_IN_HAND_KEY,
  CONTEXT_DOING_OPTIONS_KEY,
  CONTEXT_TAGS_KEY,
  CONTEXT_WITH_OPTIONS_KEY,
  EMOTION_PRESETS_KEY,
  HISTORY_CARD_STYLE_KEY,
  QUICK_ENTRY_PREFS_KEY,
} from "../../src/shared/storage/keys";

describe("settingsService", () => {
  beforeEach(async () => {
    await AsyncStorage.clear();
  });

  it("loads defaults when persisted settings are missing or corrupted", async () => {
    await AsyncStorage.setItem(EMOTION_PRESETS_KEY, "{");
    await AsyncStorage.setItem(CONTEXT_TAGS_KEY, JSON.stringify([null, ""]));
    await AsyncStorage.setItem(HISTORY_CARD_STYLE_KEY, "unknown");
    await AsyncStorage.setItem(CHECK_IN_HAND_KEY, "both");

    await expect(settingsService.load()).resolves.toMatchObject({
      historyCardStyle: DEFAULT_HISTORY_CARD_STYLE,
      checkInHand: "right",
      emotions: DEFAULT_EMOTIONS,
      contexts: DEFAULT_CONTEXTS,
      quickEntryPrefs: DEFAULT_QUICK_ENTRY_PREFS,
    });
  });

  it("migrates partial quick-entry preferences onto current defaults", async () => {
    await AsyncStorage.setItem(
      QUICK_ENTRY_PREFS_KEY,
      JSON.stringify({ showNotes: true })
    );

    await expect(settingsService.load()).resolves.toMatchObject({
      quickEntryPrefs: {
        ...DEFAULT_QUICK_ENTRY_PREFS,
        showNotes: true,
      },
    });
  });

  it("offers the With and Doing defaults until the user saves a list", async () => {
    await AsyncStorage.setItem(CONTEXT_DOING_OPTIONS_KEY, "{");

    await expect(settingsService.load()).resolves.toMatchObject({
      contextWithOptions: DEFAULT_CONTEXT_WITH,
      contextDoingOptions: DEFAULT_CONTEXT_DOING,
    });

    await settingsService.setContextWithOptions(["Alone", "Dog"]);
    await settingsService.setContextDoingOptions([]);

    await expect(settingsService.load()).resolves.toMatchObject({
      contextWithOptions: ["Alone", "Dog"],
      contextDoingOptions: [],
    });
    expect(await AsyncStorage.getItem(CONTEXT_WITH_OPTIONS_KEY)).toBe(JSON.stringify(["Alone", "Dog"]));
  });
});
