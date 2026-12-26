import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import Animated, { FadeInDown } from "react-native-reanimated";
import { useSettingsStore } from "@/shared/state/settingsStore";
import {
  DEFAULT_EMOTIONS,
  resolveEmotionEnergyBand,
  type EmotionEnergyBand,
} from "@/lib/entrySettings";
import type { Emotion } from "@db/types";
import {
  createPresetListModel,
  normalizePresetKey,
} from "@/features/settings/utils/defaultPresetSelection";
import { emotionService } from "@/services/emotionService";
import { useColorScheme } from "@/hooks/useColorScheme";
import { haptics } from "@/lib/haptics";
import { Alert } from "@/components/ui/AppAlert";
import { useNavigatorHidden } from "@/components/ui/PrivateModal";
import { CATEGORIES } from "@/features/settings/emotions/emotionSettingsConfig";
import { HeroStats, CategorySection } from "@/features/settings/emotions/EmotionSettingsParts";
import {
  EmotionModal,
  MoveEmotionDialog,
  RemoveEmotionDialog,
  type ModalAlertFn,
} from "@/features/settings/emotions/EmotionSettingsDialogs";
import {
  PresetHistorySyncCard,
  PresetTipCard,
  presetListStyles,
} from "@/features/settings/presets/PresetListPrimitives";
import { PresetSettingsScreen } from "@/features/settings/presets/PresetSettingsScreen";
import { usePresetHistorySync } from "@/features/settings/presets/usePresetHistorySync";
import { getThemedColor } from "@/constants/colors";

function promptHistoricalUpdate(options: {
  affectedMoodEntryCount: number;
  message: string;
  apply: () => Promise<void>;
  fallbackMessage: string;
  isMounted: () => boolean;
  isModalOpen: () => boolean;
  modalAlert: ModalAlertFn;
  closeModal: () => void;
}) {
  if (!options.isMounted()) return;
  if (options.affectedMoodEntryCount === 0) {
    options.closeModal();
    return;
  }

  if (options.isModalOpen()) {
    options.modalAlert("Update Past Entries?", options.message, [
      { text: "Future Only", style: "cancel", onPress: options.closeModal },
      {
        text: "Update All",
        onPress: async () => {
          try {
            await options.apply();
            options.closeModal();
          } catch {
            if (options.isModalOpen()) {
              options.modalAlert("Error", options.fallbackMessage, [
                { text: "OK", onPress: options.closeModal },
              ]);
            } else if (options.isMounted()) {
              options.closeModal();
              Alert.alert("Error", options.fallbackMessage);
            }
          }
        },
      },
    ]);
    return;
  }

  options.closeModal();
  Alert.alert("Update Past Entries?", options.message, [
    { text: "Future Only", style: "cancel" },
    {
      text: "Update All",
      onPress: async () => {
        try {
          await options.apply();
        } catch {
          if (options.isMounted()) {
            Alert.alert("Error", options.fallbackMessage);
          }
        }
      },
    },
  ]);
}

// ─── Screen ──────────────────────────────────────────────────────────────────

export default function EmotionsSettingsScreen() {
  const isDark = useColorScheme() === "dark";

  const emotions = useSettingsStore((s) => s.emotions);
  const setEmotions = useSettingsStore((s) => s.setEmotions);

  const [isModalVisible, setIsModalVisible] = useState(false);
  const [editingEmotion, setEditingEmotion] = useState<{
    name: string;
    category: Emotion["category"];
    energy: EmotionEnergyBand;
    isNew: boolean;
  } | null>(null);
  const [emotionPendingMove, setEmotionPendingMove] = useState<{
    name: string;
    category: Emotion["category"];
  } | null>(null);
  const [emotionPendingRemoval, setEmotionPendingRemoval] = useState<string | null>(
    null
  );
  const navigatorHidden = useNavigatorHidden();
  const navigatorHiddenRef = useRef(navigatorHidden);
  navigatorHiddenRef.current = navigatorHidden;
  const mountedRef = useRef(true);
  useEffect(() => {
    return () => {
      mountedRef.current = false;
    };
  }, []);
  const emotionModalSessionRef = useRef(0);
  const emotionModalVisibleRef = useRef(false);
  const savingEmotionSessionRef = useRef<number | null>(null);
  const moveDialogSessionRef = useRef(0);
  const moveDialogVisibleRef = useRef(false);
  const movingEmotionSessionRef = useRef<number | null>(null);
  const historySync = usePresetHistorySync("emotions");

  const presetModel = useMemo(
    () =>
      createPresetListModel({
        values: emotions,
        defaults: DEFAULT_EMOTIONS,
        getLabel: (emotion) => emotion.name,
      }),
    [emotions]
  );

  // Counts
  const counts = useMemo(() => {
    const positive = emotions.filter((e) => e.category === "positive").length;
    const negative = emotions.filter((e) => e.category === "negative").length;
    const neutral = emotions.filter((e) => e.category === "neutral").length;
    return { positive, negative, neutral, total: positive + negative + neutral };
  }, [emotions]);
  const historySyncTone = useMemo(
    () => ({
      primary: getThemedColor("iconAccent", isDark),
      cardBg: isDark ? "rgba(30,45,38,0.48)" : "#FDFCFA",
      border: isDark ? "rgba(58,84,72,0.36)" : "rgba(221,212,196,0.80)",
      accentBg: isDark ? "rgba(91,138,91,0.20)" : "rgba(91,138,91,0.12)",
      chipActive: isDark ? "rgba(91,138,91,0.45)" : "#C8E0C8",
      chipBorder: getThemedColor("sageSoft", isDark),
    }),
    [isDark]
  );

  // Chip data by category
  const chipsByCategory = useMemo(() => {
    const result = {} as Record<
      Emotion["category"],
      {
        name: string;
        category: Emotion["category"];
        energy: EmotionEnergyBand;
        isActive: boolean;
        isCustom: boolean;
      }[]
    >;
    const configuredByName = new Map(
      emotions.map((emotion) => [normalizePresetKey(emotion.name), emotion])
    );

    CATEGORIES.forEach((cat) => {
      result[cat] = [
        ...presetModel.defaultItems
          .map((item) => {
            const configured = configuredByName.get(item.key);
            const value = configured ?? item.value;
            return {
              name: item.label,
              category: value.category,
              energy: resolveEmotionEnergyBand(value),
              isActive: item.isActive,
              isCustom: false,
            };
          })
          .filter((item) => item.category === cat),
        ...presetModel.customItems.filter((item) => item.value.category === cat).map((item) => ({
          name: item.label,
          category: item.value.category,
          energy: resolveEmotionEnergyBand(item.value),
          isActive: true,
          isCustom: true,
        })),
      ];
    });
    return result;
  }, [emotions, presetModel]);

  // ─── Handlers ──────────────────────────────────────────────────────────────

  const handleToggleDefault = useCallback(
    async (name: string) => {
      haptics.tick();
      const def = DEFAULT_EMOTIONS.find(
        (e) => normalizePresetKey(e.name) === normalizePresetKey(name)
      );
      if (def) await setEmotions(presetModel.toggleDefault(def));
    },
    [presetModel, setEmotions]
  );

  const handleRemoveEmotion = useCallback(
    async (name: string) => {
      haptics.tap();
      setEmotionPendingRemoval(name);
    },
    []
  );

  const handleCancelRemoveEmotion = useCallback(() => {
    setEmotionPendingRemoval(null);
  }, []);

  const handleConfirmRemoveEmotion = useCallback(async () => {
    if (!emotionPendingRemoval) return;

    haptics.reject();
    await setEmotions(presetModel.removeByLabel(emotionPendingRemoval));
    setEmotionPendingRemoval(null);
  }, [emotionPendingRemoval, presetModel, setEmotions]);

  const handleOpenMoveEmotion = useCallback(
    (name: string, category: Emotion["category"]) => {
      haptics.tap();
      moveDialogSessionRef.current += 1;
      moveDialogVisibleRef.current = true;
      movingEmotionSessionRef.current = null;
      setEmotionPendingMove({ name, category });
    },
    []
  );

  const handleCancelMoveEmotion = useCallback(() => {
    moveDialogSessionRef.current += 1;
    moveDialogVisibleRef.current = false;
    movingEmotionSessionRef.current = null;
    setEmotionPendingMove(null);
  }, []);

  const handleConfirmMoveEmotion = useCallback(
    async (category: Emotion["category"], modalAlert: ModalAlertFn) => {
      if (!emotionPendingMove) return;

      const session = moveDialogSessionRef.current;
      if (movingEmotionSessionRef.current === session) return;
      movingEmotionSessionRef.current = session;

      const targetName = emotionPendingMove.name;
      const isModalOpen = () =>
        mountedRef.current &&
        moveDialogVisibleRef.current &&
        moveDialogSessionRef.current === session &&
        !navigatorHiddenRef.current;
      const closeMoveDialog = () => {
        if (!mountedRef.current || moveDialogSessionRef.current !== session) return;
        moveDialogSessionRef.current += 1;
        moveDialogVisibleRef.current = false;
        movingEmotionSessionRef.current = null;
        setEmotionPendingMove(null);
      };

      try {
        const key = normalizePresetKey(targetName);
        if (
          !emotions.some(
            (e) => normalizePresetKey(e.name) === key && e.category !== category
          )
        ) {
          closeMoveDialog();
          return;
        }

        try {
          await setEmotions(
            emotions.map((e) =>
              normalizePresetKey(e.name) === key ? { ...e, category } : e
            )
          );
        } catch {
          haptics.reject();
          if (isModalOpen()) {
            modalAlert("Error", "Could not save emotion.");
          } else if (mountedRef.current) {
            closeMoveDialog();
            Alert.alert("Error", "Could not save emotion.");
          }
          return;
        }

        try {
          const preview = await emotionService.previewCategoryHistoricalUpdate(
            targetName,
            category
          );
          promptHistoricalUpdate({
            affectedMoodEntryCount: preview.affectedMoodEntryCount,
            message: `Apply this category change to ${preview.affectedMoodEntryCount} past ${preview.affectedMoodEntryCount === 1 ? "entry" : "entries"}?`,
            apply: () =>
              emotionService.applyCategoryHistoricalUpdate(targetName, category),
            fallbackMessage: "Category saved for future entries only.",
            isMounted: () => mountedRef.current,
            isModalOpen,
            modalAlert,
            closeModal: closeMoveDialog,
          });
        } catch {
          closeMoveDialog();
        }
      } finally {
        if (movingEmotionSessionRef.current === session) {
          movingEmotionSessionRef.current = null;
        }
      }
    },
    [emotionPendingMove, emotions, setEmotions]
  );

  const handleSelectAll = useCallback(
    async (category: Emotion["category"]) => {
      haptics.tick();
      const defs = DEFAULT_EMOTIONS.filter((e) => e.category === category);
      await setEmotions(presetModel.selectAllDefaults(defs));
    },
    [presetModel, setEmotions]
  );

  const handleClearAll = useCallback(
    async (category: Emotion["category"]) => {
      haptics.tick();
      const defaultsInCategory = DEFAULT_EMOTIONS.filter(
        (e) => e.category === category
      );
      await setEmotions(presetModel.clearDefaults(defaultsInCategory));
    },
    [presetModel, setEmotions]
  );

  const handleOpenAddModal = useCallback(
    (category: Emotion["category"] = "positive") => {
      haptics.tap();
      emotionModalSessionRef.current += 1;
      emotionModalVisibleRef.current = true;
      savingEmotionSessionRef.current = null;
      setEditingEmotion({ name: "", category, energy: "neutral", isNew: true });
      setIsModalVisible(true);
    },
    []
  );

  const handleEditEmotion = useCallback(
    (emotion: {
      name: string;
      category: Emotion["category"];
      energy: EmotionEnergyBand;
    }) => {
      haptics.tap();
      emotionModalSessionRef.current += 1;
      emotionModalVisibleRef.current = true;
      savingEmotionSessionRef.current = null;
      setEditingEmotion({ ...emotion, isNew: false });
      setIsModalVisible(true);
    },
    []
  );

  const handleSaveEmotion = useCallback(
    async (
      name: string,
      category: Emotion["category"],
      energy: EmotionEnergyBand,
      originalName: string | undefined,
      modalAlert: ModalAlertFn
    ) => {
      const trimmed = name.trim();
      if (!trimmed) return;

      const session = emotionModalSessionRef.current;
      if (savingEmotionSessionRef.current === session) return;
      savingEmotionSessionRef.current = session;

      const isModalOpen = () =>
        mountedRef.current &&
        emotionModalVisibleRef.current &&
        emotionModalSessionRef.current === session &&
        !navigatorHiddenRef.current;
      const closeEmotionModal = () => {
        if (!mountedRef.current || emotionModalSessionRef.current !== session) return;
        emotionModalSessionRef.current += 1;
        emotionModalVisibleRef.current = false;
        savingEmotionSessionRef.current = null;
        setIsModalVisible(false);
        setEditingEmotion(null);
      };

      try {
        const normalizedOld = originalName
          ? normalizePresetKey(originalName)
          : null;

        // Check for duplicates (excluding the original name if renaming)
        if (presetModel.hasDuplicate(trimmed, originalName)) {
          return;
        }

        if (originalName && normalizedOld) {
          const originalEmotion = emotions.find(
            (emotion) => normalizePresetKey(emotion.name) === normalizedOld
          );
          const renamed = normalizePresetKey(trimmed) !== normalizedOld;
          const recategorized = originalEmotion?.category !== category;

          // Renaming existing emotion
          try {
            await setEmotions(
              emotions.map((e) =>
                normalizePresetKey(e.name) === normalizedOld
                  ? { name: trimmed, category, energy }
                  : e
              )
            );
          } catch {
            haptics.reject();
            if (isModalOpen()) {
              modalAlert("Error", "Could not save emotion.");
            } else if (mountedRef.current) {
              closeEmotionModal();
              Alert.alert("Error", "Could not save emotion.");
            }
            return;
          }

          haptics.commit();

          if (renamed) {
            try {
              const preview = await emotionService.previewRenameHistoricalUpdate(
                originalName,
                trimmed
              );
              promptHistoricalUpdate({
                affectedMoodEntryCount: preview.affectedMoodEntryCount,
                message: `Apply this name change to ${preview.affectedMoodEntryCount} past ${preview.affectedMoodEntryCount === 1 ? "entry" : "entries"}?`,
                apply: async () => {
                  await emotionService.applyRenameHistoricalUpdate(
                    originalName,
                    trimmed
                  );
                  if (recategorized) {
                    await emotionService.applyCategoryHistoricalUpdate(
                      trimmed,
                      category
                    );
                  }
                },
                fallbackMessage: "Emotion saved for future entries only.",
                isMounted: () => mountedRef.current,
                isModalOpen,
                modalAlert,
                closeModal: closeEmotionModal,
              });
            } catch {
              closeEmotionModal();
            }
          } else if (recategorized) {
            try {
              const preview = await emotionService.previewCategoryHistoricalUpdate(
                trimmed,
                category
              );
              promptHistoricalUpdate({
                affectedMoodEntryCount: preview.affectedMoodEntryCount,
                message: `Apply this category change to ${preview.affectedMoodEntryCount} past ${preview.affectedMoodEntryCount === 1 ? "entry" : "entries"}?`,
                apply: () =>
                  emotionService.applyCategoryHistoricalUpdate(trimmed, category),
                fallbackMessage: "Category saved for future entries only.",
                isMounted: () => mountedRef.current,
                isModalOpen,
                modalAlert,
                closeModal: closeEmotionModal,
              });
            } catch {
              closeEmotionModal();
            }
          } else {
            closeEmotionModal();
          }
        } else {
          // Adding new emotion
          const result = presetModel.addCustom({ name: trimmed, category, energy });
          if (!result.ok) return;
          try {
            await setEmotions(result.values);
          } catch {
            haptics.reject();
            if (isModalOpen()) {
              modalAlert("Error", "Could not save emotion.");
            } else if (mountedRef.current) {
              closeEmotionModal();
              Alert.alert("Error", "Could not save emotion.");
            }
            return;
          }
          haptics.commit();
          closeEmotionModal();
        }
      } finally {
        if (savingEmotionSessionRef.current === session) {
          savingEmotionSessionRef.current = null;
        }
      }
    },
    [emotions, presetModel, setEmotions]
  );

  const handleCloseModal = useCallback(() => {
    emotionModalSessionRef.current += 1;
    emotionModalVisibleRef.current = false;
    savingEmotionSessionRef.current = null;
    setIsModalVisible(false);
    setEditingEmotion(null);
  }, []);

  // ─── Derived styles ────────────────────────────────────────────────────────

  return (
    <PresetSettingsScreen
      title="Emotions"
      icon="heart-outline"
      accentColor="coral"
      addButtonColor="#476D47"
      addButtonShadowColor="#5B8A5B"
      addButtonLabel="Add custom emotion"
      addButtonDelay={600}
      onAdd={() => handleOpenAddModal("positive")}
      overlays={
        <>
          <EmotionModal
            visible={isModalVisible}
            editingEmotion={editingEmotion}
            isDark={isDark}
            isDuplicate={presetModel.hasDuplicate}
            onClose={handleCloseModal}
            onSave={handleSaveEmotion}
          />
          <RemoveEmotionDialog
            visible={emotionPendingRemoval !== null}
            emotionName={emotionPendingRemoval}
            isDark={isDark}
            onCancel={handleCancelRemoveEmotion}
            onConfirm={handleConfirmRemoveEmotion}
          />
          <MoveEmotionDialog
            visible={emotionPendingMove !== null}
            emotionName={emotionPendingMove?.name ?? null}
            currentCategory={emotionPendingMove?.category ?? null}
            isDark={isDark}
            onCancel={handleCancelMoveEmotion}
            onSelectCategory={handleConfirmMoveEmotion}
          />
        </>
      }
    >
        {/* Hero Stats Section */}
        <Animated.View
          entering={FadeInDown.delay(100).duration(260)}
          style={presetListStyles.heroSection}
        >
          <HeroStats counts={counts} isDark={isDark} />
        </Animated.View>

        {/* Category Sections */}
        {CATEGORIES.map((cat, index) => (
          <Animated.View
            key={cat}
            entering={FadeInDown.delay(240 + index * 80).duration(260)}
          >
            <CategorySection
              category={cat}
              chips={chipsByCategory[cat]}
              isDark={isDark}
              onToggle={handleToggleDefault}
              onRemove={handleRemoveEmotion}
              onEdit={handleEditEmotion}
              onOpenMoveDialog={handleOpenMoveEmotion}
              onSelectAll={() => handleSelectAll(cat)}
              onClearAll={() => handleClearAll(cat)}
              onAddNew={() => handleOpenAddModal(cat)}
            />
          </Animated.View>
        ))}

        {/* Tips Section */}
        <Animated.View
          entering={FadeInDown.delay(560).duration(260)}
        >
          <PresetTipCard isDark={isDark}>
            Long-press custom emotions to move them between categories. Tap the
            edit icon to rename or change energy. New emotions start neutral.
          </PresetTipCard>
        </Animated.View>

        <Animated.View entering={FadeInDown.delay(620).duration(260)}>
          <PresetHistorySyncCard
            title="Add from History"
            description="Find logged emotions missing from this list"
            icon="time-outline"
            isDark={isDark}
            tone={historySyncTone}
            loading={historySync.loading}
            onPress={historySync.addFromHistory}
          />
        </Animated.View>
    </PresetSettingsScreen>
  );
}
