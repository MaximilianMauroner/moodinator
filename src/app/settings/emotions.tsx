import React, { useCallback, useMemo, useRef, useState } from "react";
import { Platform } from "react-native";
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
import { CATEGORIES } from "@/features/settings/emotions/emotionSettingsConfig";
import { HeroStats, CategorySection } from "@/features/settings/emotions/EmotionSettingsParts";
import {
  EmotionModal,
  MoveEmotionDialog,
  RemoveEmotionDialog,
} from "@/features/settings/emotions/EmotionSettingsDialogs";
import {
  PresetHistorySyncCard,
  PresetTipCard,
  presetListStyles,
} from "@/features/settings/presets/PresetListPrimitives";
import { PresetSettingsScreen } from "@/features/settings/presets/PresetSettingsScreen";
import { usePresetHistorySync } from "@/features/settings/presets/usePresetHistorySync";
import { getThemedColor } from "@/constants/colors";

async function promptHistoricalUpdate(options: {
  affectedMoodEntryCount: number;
  message: string;
  apply: () => Promise<void>;
  fallbackMessage: string;
}) {
  if (options.affectedMoodEntryCount === 0) return;

  Alert.alert(
    "Update Past Entries?",
    options.message,
    [
      { text: "Future Only", style: "cancel" },
      {
        text: "Update All",
        onPress: async () => {
          try {
            await options.apply();
          } catch {
            Alert.alert("Error", options.fallbackMessage);
          }
        },
      },
    ]
  );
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
  const dismissResolversRef = useRef<(() => void)[]>([]);
  const handleModalDismiss = useCallback(() => {
    const resolvers = dismissResolversRef.current.splice(0);
    resolvers.forEach((resolve) => resolve());
  }, []);
  const waitForIosModalDismiss = useCallback(() => {
    if (Platform.OS !== "ios") return Promise.resolve();
    return new Promise<void>((resolve) => {
      dismissResolversRef.current.push(resolve);
    });
  }, []);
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
      setEmotionPendingMove({ name, category });
    },
    []
  );

  const handleCancelMoveEmotion = useCallback(() => {
    setEmotionPendingMove(null);
  }, []);

  const handleUpdateCategory = useCallback(
    async (
      name: string,
      category: Emotion["category"],
      waitForDismiss: Promise<void> = Promise.resolve()
    ) => {
      const key = normalizePresetKey(name);
      if (
        !emotions.some(
          (e) => normalizePresetKey(e.name) === key && e.category !== category
        )
      )
        return;

      await setEmotions(
        emotions.map((e) =>
          normalizePresetKey(e.name) === key ? { ...e, category } : e
        )
      );

      try {
        const [preview] = await Promise.all([
          emotionService.previewCategoryHistoricalUpdate(name, category),
          waitForDismiss,
        ]);
        await promptHistoricalUpdate({
          affectedMoodEntryCount: preview.affectedMoodEntryCount,
          message: `Apply this category change to ${preview.affectedMoodEntryCount} past ${preview.affectedMoodEntryCount === 1 ? "entry" : "entries"}?`,
          apply: () => emotionService.applyCategoryHistoricalUpdate(name, category),
          fallbackMessage: "Category saved for future entries only.",
        });
      } catch {
        /* skip */
      }
    },
    [emotions, setEmotions]
  );

  const handleConfirmMoveEmotion = useCallback(
    async (category: Emotion["category"]) => {
      if (!emotionPendingMove) return;

      const targetName = emotionPendingMove.name;
      const dismissed = waitForIosModalDismiss();
      setEmotionPendingMove(null);
      await handleUpdateCategory(targetName, category, dismissed);
    },
    [emotionPendingMove, handleUpdateCategory, waitForIosModalDismiss]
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
      originalName?: string
    ) => {
      const trimmed = name.trim();
      if (!trimmed) return;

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
        await setEmotions(
          emotions.map((e) =>
            normalizePresetKey(e.name) === normalizedOld
              ? { name: trimmed, category, energy }
              : e
          )
        );

        haptics.commit();
        const dismissed = waitForIosModalDismiss();
        setIsModalVisible(false);
        setEditingEmotion(null);

        if (renamed) {
          try {
            const [preview] = await Promise.all([
              emotionService.previewRenameHistoricalUpdate(originalName, trimmed),
              dismissed,
            ]);
            await promptHistoricalUpdate({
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
            });
          } catch {
            /* skip */
          }
        } else if (recategorized) {
          try {
            const [preview] = await Promise.all([
              emotionService.previewCategoryHistoricalUpdate(trimmed, category),
              dismissed,
            ]);
            await promptHistoricalUpdate({
              affectedMoodEntryCount: preview.affectedMoodEntryCount,
              message: `Apply this category change to ${preview.affectedMoodEntryCount} past ${preview.affectedMoodEntryCount === 1 ? "entry" : "entries"}?`,
              apply: () =>
                emotionService.applyCategoryHistoricalUpdate(trimmed, category),
              fallbackMessage: "Category saved for future entries only.",
            });
          } catch {
            /* skip */
          }
        }
      } else {
        // Adding new emotion
        const result = presetModel.addCustom({ name: trimmed, category, energy });
        if (!result.ok) return;
        await setEmotions(result.values);
        haptics.commit();
        setIsModalVisible(false);
        setEditingEmotion(null);
      }
    },
    [emotions, presetModel, setEmotions, waitForIosModalDismiss]
  );

  const handleCloseModal = useCallback(() => {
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
            onDismiss={handleModalDismiss}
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
            onDismiss={handleModalDismiss}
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
