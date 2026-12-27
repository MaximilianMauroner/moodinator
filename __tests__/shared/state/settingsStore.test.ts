import AsyncStorage from "@react-native-async-storage/async-storage";
import { beforeEach, describe, expect, test, vi } from "vitest";
import {
  DEFAULT_CONTEXTS,
  DEFAULT_EMOTIONS,
  DEFAULT_HISTORY_CARD_STYLE,
  DEFAULT_QUICK_ENTRY_PREFS,
} from "../../../src/lib/entrySettings";
import {
  CHECK_IN_HAND_KEY,
  CONTEXT_TAGS_KEY,
  DEV_OPTIONS_KEY,
  EMOTION_PRESETS_KEY,
  HAPTICS_ENABLED_KEY,
  HISTORY_CARD_STYLE_KEY,
  QUICK_ENTRY_PREFS_KEY,
  SHOW_LABELS_KEY,
} from "../../../src/shared/storage/keys";

const { setHapticsEnabledGlobal } = vi.hoisted(() => ({
  setHapticsEnabledGlobal: vi.fn(),
}));

vi.mock("@/lib/haptics", () => ({
  setHapticsEnabled: setHapticsEnabledGlobal,
}));

import { useSettingsStore } from "../../../src/shared/state/settingsStore";

const resetStore = () => {
  useSettingsStore.setState({
    hydrated: false,
    showDetailedLabels: false,
    devOptionsEnabled: false,
    hapticsEnabled: true,
    historyCardStyle: DEFAULT_HISTORY_CARD_STYLE,
    checkInHand: "right",
    emotions: DEFAULT_EMOTIONS,
    contexts: DEFAULT_CONTEXTS,
    quickEntryPrefs: DEFAULT_QUICK_ENTRY_PREFS,
  });
};

describe("useSettingsStore", () => {
  beforeEach(async () => {
    resetStore();
    setHapticsEnabledGlobal.mockReset();
    await AsyncStorage.clear();
  });

  test("hydrates from storage, merging defaults and parsing legacy values", async () => {
    await AsyncStorage.setItem(SHOW_LABELS_KEY, "true");
    await AsyncStorage.setItem(DEV_OPTIONS_KEY, "true");
    await AsyncStorage.setItem(HAPTICS_ENABLED_KEY, "false");
    await AsyncStorage.setItem(HISTORY_CARD_STYLE_KEY, "compact");
    await AsyncStorage.setItem(CHECK_IN_HAND_KEY, "left");
    await AsyncStorage.setItem(
      EMOTION_PRESETS_KEY,
      JSON.stringify(["Happy", "Unknown"])
    );
    await AsyncStorage.setItem(
      CONTEXT_TAGS_KEY,
      JSON.stringify(["Work", "", "Home"])
    );
    await AsyncStorage.setItem(
      QUICK_ENTRY_PREFS_KEY,
      JSON.stringify({ showNotes: true })
    );

    await useSettingsStore.getState().hydrate();

    expect(useSettingsStore.getState()).toMatchObject({
      hydrated: true,
      showDetailedLabels: true,
      devOptionsEnabled: true,
      hapticsEnabled: false,
      historyCardStyle: "compact",
      checkInHand: "left",
      emotions: [
        { name: "Happy", category: "positive" },
        { name: "Unknown", category: "neutral" },
      ],
      contexts: ["Work", "Home"],
      quickEntryPrefs: {
        ...DEFAULT_QUICK_ENTRY_PREFS,
        showNotes: true,
      },
    });
    expect(setHapticsEnabledGlobal).toHaveBeenCalledWith(false);
  });

  test("hydrates to defaults when storage is missing or invalid", async () => {
    await AsyncStorage.setItem(EMOTION_PRESETS_KEY, "{");
    await AsyncStorage.setItem(CONTEXT_TAGS_KEY, JSON.stringify([null, ""]));

    await useSettingsStore.getState().hydrate();

    expect(useSettingsStore.getState()).toMatchObject({
      hydrated: true,
      showDetailedLabels: false,
      devOptionsEnabled: false,
      hapticsEnabled: true,
      historyCardStyle: DEFAULT_HISTORY_CARD_STYLE,
      checkInHand: "right",
      emotions: DEFAULT_EMOTIONS,
      contexts: DEFAULT_CONTEXTS,
      quickEntryPrefs: DEFAULT_QUICK_ENTRY_PREFS,
    });
    expect(setHapticsEnabledGlobal).toHaveBeenCalledWith(true);
  });

  test("preserves explicitly empty emotion and context lists", async () => {
    await AsyncStorage.setItem(EMOTION_PRESETS_KEY, JSON.stringify([]));
    await AsyncStorage.setItem(CONTEXT_TAGS_KEY, JSON.stringify([]));

    await useSettingsStore.getState().hydrate();

    expect(useSettingsStore.getState().emotions).toEqual([]);
    expect(useSettingsStore.getState().contexts).toEqual([]);
  });

  test("setters update state optimistically and persist values", async () => {
    const nextEmotions = [{ name: "Calm", category: "positive" as const }];
    const nextContexts = ["Home", "Outside"];
    const nextQuickEntryPrefs = {
      showEmotions: false,
      showContext: true,
      showEnergy: false,
      showNotes: true,
    };

    const showLabelsPromise =
      useSettingsStore.getState().setShowDetailedLabels(true);
    expect(useSettingsStore.getState().showDetailedLabels).toBe(true);
    await showLabelsPromise;
    expect(await AsyncStorage.getItem(SHOW_LABELS_KEY)).toBe("true");

    const devOptionsPromise =
      useSettingsStore.getState().setDevOptionsEnabled(true);
    expect(useSettingsStore.getState().devOptionsEnabled).toBe(true);
    await devOptionsPromise;
    expect(await AsyncStorage.getItem(DEV_OPTIONS_KEY)).toBe("true");

    const hapticsPromise = useSettingsStore.getState().setHapticsEnabled(false);
    expect(useSettingsStore.getState().hapticsEnabled).toBe(false);
    expect(setHapticsEnabledGlobal).toHaveBeenLastCalledWith(false);
    await hapticsPromise;
    expect(await AsyncStorage.getItem(HAPTICS_ENABLED_KEY)).toBe("false");

    const historyCardStylePromise =
      useSettingsStore.getState().setHistoryCardStyle("compact");
    expect(useSettingsStore.getState().historyCardStyle).toBe("compact");
    await historyCardStylePromise;
    expect(await AsyncStorage.getItem(HISTORY_CARD_STYLE_KEY)).toBe("compact");

    const checkInHandPromise = useSettingsStore.getState().setCheckInHand("left");
    expect(useSettingsStore.getState().checkInHand).toBe("left");
    await checkInHandPromise;
    expect(await AsyncStorage.getItem(CHECK_IN_HAND_KEY)).toBe("left");

    const emotionsPromise = useSettingsStore.getState().setEmotions(nextEmotions);
    expect(useSettingsStore.getState().emotions).toEqual(nextEmotions);
    await emotionsPromise;
    expect(await AsyncStorage.getItem(EMOTION_PRESETS_KEY)).toBe(
      JSON.stringify(nextEmotions)
    );

    const contextsPromise = useSettingsStore.getState().setContexts(nextContexts);
    expect(useSettingsStore.getState().contexts).toEqual(nextContexts);
    await contextsPromise;
    expect(await AsyncStorage.getItem(CONTEXT_TAGS_KEY)).toBe(
      JSON.stringify(nextContexts)
    );

    const prefsPromise =
      useSettingsStore.getState().setQuickEntryPrefs(nextQuickEntryPrefs);
    expect(useSettingsStore.getState().quickEntryPrefs).toEqual(
      nextQuickEntryPrefs
    );
    await prefsPromise;
    expect(await AsyncStorage.getItem(QUICK_ENTRY_PREFS_KEY)).toBe(
      JSON.stringify(nextQuickEntryPrefs)
    );
  });

  test("setter promises resolve only after persistence completes", async () => {
    let finishWrite!: () => void;
    const pendingWrite = new Promise<void>((resolve) => {
      finishWrite = resolve;
    });
    vi.mocked(AsyncStorage.setItem).mockImplementationOnce(() => pendingWrite);

    const promise = useSettingsStore.getState().setShowDetailedLabels(true);
    let resolved = false;
    void promise.then(() => {
      resolved = true;
    });

    await Promise.resolve();
    await Promise.resolve();

    expect(useSettingsStore.getState().showDetailedLabels).toBe(true);
    expect(resolved).toBe(false);

    finishWrite();
    await promise;
    await Promise.resolve();

    expect(resolved).toBe(true);
  });

  test("removing an emotion from the list does not touch the moods table", async () => {
    const getDbSpy = vi.fn(() => {
      throw new Error(
        "settings list deletion must not call the moods database — would rewrite history snapshots"
      );
    });
    vi.doMock("@db/client", () => ({ getDb: getDbSpy }));

    await useSettingsStore.getState().setEmotions([
      { name: "Calm", category: "positive" as const },
    ]);

    expect(getDbSpy).not.toHaveBeenCalled();
    expect(useSettingsStore.getState().emotions).toEqual([
      { name: "Calm", category: "positive" },
    ]);

    vi.doUnmock("@db/client");
  });

  test("removing a context tag from the list does not touch the moods table", async () => {
    const getDbSpy = vi.fn(() => {
      throw new Error(
        "settings list deletion must not call the moods database — would rewrite history snapshots"
      );
    });
    vi.doMock("@db/client", () => ({ getDb: getDbSpy }));

    await useSettingsStore.getState().setContexts(["Home"]);

    expect(getDbSpy).not.toHaveBeenCalled();
    expect(useSettingsStore.getState().contexts).toEqual(["Home"]);

    vi.doUnmock("@db/client");
  });

  test("renaming a context tag in the preset list does not touch the moods table (future-only default)", async () => {
    const getDbSpy = vi.fn(() => {
      throw new Error(
        "context tag rename must not call the moods database — would rewrite history snapshots"
      );
    });
    vi.doMock("@db/client", () => ({ getDb: getDbSpy }));

    await useSettingsStore.getState().setContexts(["Workplace", "Home"]);

    expect(getDbSpy).not.toHaveBeenCalled();
    expect(useSettingsStore.getState().contexts).toEqual(["Workplace", "Home"]);

    vi.doUnmock("@db/client");
  });

  test("renaming an emotion in the preset list does not touch the moods table (future-only default)", async () => {
    const getDbSpy = vi.fn(() => {
      throw new Error(
        "emotion rename must not call the moods database — would rewrite history snapshots"
      );
    });
    vi.doMock("@db/client", () => ({ getDb: getDbSpy }));

    await useSettingsStore.getState().setEmotions([
      { name: "Joyful", category: "positive" as const },
    ]);

    expect(getDbSpy).not.toHaveBeenCalled();
    expect(useSettingsStore.getState().emotions).toEqual([
      { name: "Joyful", category: "positive" },
    ]);

    vi.doUnmock("@db/client");
  });

  test("rolls back optimistic state when persistence fails so a retry can succeed", async () => {
    const initial = [{ name: "Happy", category: "positive" as const }];
    useSettingsStore.setState({ emotions: initial, hapticsEnabled: true });

    vi.mocked(AsyncStorage.setItem).mockRejectedValueOnce(new Error("disk full"));
    const next = [...initial, { name: "BrandNew", category: "positive" as const }];
    await expect(useSettingsStore.getState().setEmotions(next)).rejects.toThrow("disk full");

    expect(useSettingsStore.getState().emotions).toEqual(initial);

    // Also rolls back haptics global flag on failure.
    vi.mocked(AsyncStorage.setItem).mockRejectedValueOnce(new Error("disk full"));
    await expect(useSettingsStore.getState().setHapticsEnabled(false)).rejects.toThrow("disk full");
    expect(useSettingsStore.getState().hapticsEnabled).toBe(true);
    expect(setHapticsEnabledGlobal).toHaveBeenLastCalledWith(true);
  });

  test("does not clobber a newer change when an earlier write fails", async () => {
    const initial = [{ name: "Happy", category: "positive" as const }];
    const first = [...initial, { name: "First", category: "positive" as const }];
    const second = [...initial, { name: "Second", category: "positive" as const }];
    useSettingsStore.setState({ emotions: initial });

    let rejectFirst!: (error: Error) => void;
    vi.mocked(AsyncStorage.setItem)
      .mockImplementationOnce(() => new Promise<void>((_, reject) => { rejectFirst = reject; }))
      .mockResolvedValueOnce(undefined);

    const p1 = useSettingsStore.getState().setEmotions(first);
    const p2 = useSettingsStore.getState().setEmotions(second);
    await p2;

    rejectFirst(new Error("first failed"));
    await expect(p1).rejects.toThrow("first failed");

    expect(useSettingsStore.getState().emotions).toEqual(second);
  });
});
