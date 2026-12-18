import React, { useCallback, useMemo, useState } from "react";
import Animated, { FadeInDown } from "react-native-reanimated";
import {
  DEFAULT_CONTEXT_DOING,
  DEFAULT_CONTEXT_WITH,
  DEFAULT_CONTEXTS,
} from "@/lib/entrySettings";
import { SegmentedControl } from "@/components/ui/SegmentedControl";
import type { ContextLine } from "../../../domain/contextPhrases";
import {
  createPresetListModel,
  normalizePresetKey,
} from "@/features/settings/utils/defaultPresetSelection";
import { useSettingsStore } from "@/shared/state/settingsStore";
import { useColorScheme } from "@/hooks/useColorScheme";
import { haptics } from "@/lib/haptics";
import { Alert } from "@/components/ui/AppAlert";
import {
  AddContextModal,
  RemoveContextDialog,
} from "@/features/settings/contexts/ContextSettingsDialogs";
import { CONTEXT_THEME } from "@/features/settings/contexts/contextSettingsConfig";
import { PresetSettingsScreen } from "@/features/settings/presets/PresetSettingsScreen";
import { usePresetHistorySync } from "@/features/settings/presets/usePresetHistorySync";
import {
  PresetAddChip,
  PresetChip,
  PresetChipsGrid,
  PresetEmptyText,
  PresetHistorySyncCard,
  PresetHeroStats,
  PresetSectionCard,
  PresetTipCard,
  presetListStyles,
  type PresetTone,
} from "@/features/settings/presets/PresetListPrimitives";
import { getThemedColor } from "@/constants/colors";

/** Each check-in context line keeps its own list of tags. */
const LINES = [
  { id: "at", label: "Where", icon: "location-outline" },
  { id: "with", label: "With", icon: "people-outline" },
  { id: "doing", label: "Doing", icon: "walk-outline" },
] as const;

const LINE_COPY: Record<ContextLine, { builtIn: string; custom: string; empty: string; tip: string }> = {
  at: {
    builtIn: "Core places and settings",
    custom: "Your own places",
    empty: "No custom places yet",
    tip: "Use Where for places and settings you want to compare over time.",
  },
  with: {
    builtIn: "Common company",
    custom: "Your own people and groups",
    empty: "No custom people yet",
    tip: "Use With for the people around you, so you can see who lifts your mood.",
  },
  doing: {
    builtIn: "Common activities",
    custom: "Your own activities and routines",
    empty: "No custom activities yet",
    tip: "Use Doing for activities and routines you want to compare over time.",
  },
};

const LINE_DEFAULTS: Record<ContextLine, string[]> = {
  at: DEFAULT_CONTEXTS,
  with: DEFAULT_CONTEXT_WITH,
  doing: DEFAULT_CONTEXT_DOING,
};

export default function ContextsSettingsScreen() {
  const isDark = useColorScheme() === "dark";
  const [line, setLine] = useState<ContextLine>("at");
  const contexts = useSettingsStore((state) =>
    line === "at" ? state.contexts : line === "with" ? state.contextWithOptions : state.contextDoingOptions
  );
  const setContexts = useSettingsStore((state) =>
    line === "at" ? state.setContexts : line === "with" ? state.setContextWithOptions : state.setContextDoingOptions
  );
  const defaults = LINE_DEFAULTS[line];
  const copy = LINE_COPY[line];

  const [isAddModalVisible, setIsAddModalVisible] = useState(false);
  const [contextPendingRemoval, setContextPendingRemoval] = useState<string | null>(
    null
  );
  const historySync = usePresetHistorySync("contexts");

  const presetModel = useMemo(
    () =>
      createPresetListModel({
        values: contexts,
        defaults,
        getLabel: (context) => context,
      }),
    [contexts, defaults]
  );

  const counts = presetModel.counts;
  const defaultChips = useMemo(
    () =>
      presetModel.defaultItems.map((item) => ({
        name: item.label,
        isActive: item.isActive,
      })),
    [presetModel]
  );
  const customContexts = useMemo(
    () => presetModel.customItems.map((item) => item.value),
    [presetModel]
  );

  const handleToggleDefaultContext = useCallback(
    async (name: string) => {
      haptics.tick();
      const defaultContext = defaults.find(
        (context) => normalizePresetKey(context) === normalizePresetKey(name)
      );

      if (!defaultContext) return;
      await setContexts(presetModel.toggleDefault(defaultContext));
    },
    [defaults, presetModel, setContexts]
  );

  const handleSelectAllDefaults = useCallback(async () => {
    haptics.tick();
    await setContexts(presetModel.selectAllDefaults());
  }, [presetModel, setContexts]);

  const handleClearAllDefaults = useCallback(async () => {
    haptics.tick();
    await setContexts(presetModel.clearDefaults());
  }, [presetModel, setContexts]);

  const handleOpenAddModal = useCallback(() => {
    haptics.tap();
    setIsAddModalVisible(true);
  }, []);

  const handleCloseAddModal = useCallback(() => {
    setIsAddModalVisible(false);
  }, []);

  const handleAddContext = useCallback(
    async (name: string) => {
      const trimmed = name.trim();
      if (!trimmed) return;

      const result = presetModel.addCustom(trimmed);
      if (!result.ok && result.reason === "duplicate") {
        Alert.alert("Duplicate Context", "This context already exists.");
        return;
      }
      if (!result.ok) return;

      await setContexts(result.values);
      haptics.commit();
      setIsAddModalVisible(false);
    },
    [presetModel, setContexts]
  );

  const handleRemoveContext = useCallback((name: string) => {
    haptics.tap();
    setContextPendingRemoval(name);
  }, []);

  const handleCancelRemoveContext = useCallback(() => {
    setContextPendingRemoval(null);
  }, []);

  const handleConfirmRemoveContext = useCallback(async () => {
    if (!contextPendingRemoval) return;

    haptics.reject();
    await setContexts(presetModel.removeByLabel(contextPendingRemoval));
    setContextPendingRemoval(null);
  }, [contextPendingRemoval, presetModel, setContexts]);

  return (
    <PresetSettingsScreen
      title="Context Tags"
      icon="pricetag-outline"
      accentColor="dusk"
      addButtonColor={CONTEXT_THEME.lightPrimary}
      addButtonShadowColor={CONTEXT_THEME.lightPrimary}
      addButtonLabel="Add custom context tag"
      onAdd={handleOpenAddModal}
      overlays={
        <>
          <AddContextModal
            visible={isAddModalVisible}
            isDark={isDark}
            onClose={handleCloseAddModal}
            onSave={handleAddContext}
          />
          <RemoveContextDialog
            visible={contextPendingRemoval !== null}
            contextName={contextPendingRemoval}
            isDark={isDark}
            onCancel={handleCancelRemoveContext}
            onConfirm={handleConfirmRemoveContext}
          />
        </>
      }
    >
        <SegmentedControl
          value={line}
          items={LINES}
          onChange={(next) => {
            haptics.tick();
            setLine(next);
          }}
          variant="primary"
          padding={4}
        />
        <Animated.View
          entering={FadeInDown.delay(100).duration(260)}
          style={presetListStyles.heroSection}
        >
          <ContextHeroStats counts={counts} presets={defaults.length} isDark={isDark} />
        </Animated.View>

        <Animated.View entering={FadeInDown.delay(220).duration(260)}>
          <DefaultContextsSection
            chips={defaultChips}
            description={copy.builtIn}
            isDark={isDark}
            onToggle={handleToggleDefaultContext}
            onSelectAll={handleSelectAllDefaults}
            onClearAll={handleClearAllDefaults}
          />
        </Animated.View>

        <Animated.View entering={FadeInDown.delay(300).duration(260)}>
          <CustomContextsSection
            contexts={customContexts}
            description={copy.custom}
            emptyText={copy.empty}
            isDark={isDark}
            onAddNew={handleOpenAddModal}
            onRemove={handleRemoveContext}
          />
        </Animated.View>

        <Animated.View
          entering={FadeInDown.delay(380).duration(260)}
        >
          <PresetTipCard isDark={isDark}>{copy.tip}</PresetTipCard>
        </Animated.View>

        {/* History sync reads the Where tags; With and Doing are not scanned. */}
        {line === "at" && <Animated.View entering={FadeInDown.delay(440).duration(260)}>
          <PresetHistorySyncCard
            title="Add from History"
            description="Find logged context tags missing from this list"
            icon="time-outline"
            isDark={isDark}
            tone={contextTone(isDark)}
            loading={historySync.loading}
            onPress={historySync.addFromHistory}
          />
        </Animated.View>}
    </PresetSettingsScreen>
  );
}

function contextTone(isDark: boolean): PresetTone {
  return {
    primary: isDark ? CONTEXT_THEME.darkPrimary : CONTEXT_THEME.lightPrimary,
    cardBg: isDark ? CONTEXT_THEME.darkBgSolid : CONTEXT_THEME.lightBgSolid,
    border: isDark ? CONTEXT_THEME.darkBorder : CONTEXT_THEME.lightBorder,
    accentBg: isDark ? CONTEXT_THEME.darkAccentBg : CONTEXT_THEME.lightAccentBg,
    chipActive: isDark ? CONTEXT_THEME.darkChipActive : CONTEXT_THEME.lightChipActive,
    chipBorder: isDark ? CONTEXT_THEME.darkChipBorder : CONTEXT_THEME.lightChipBorder,
  };
}

function customContextTone(isDark: boolean): PresetTone {
  return {
    primary: getThemedColor("sandMuted", isDark),
    cardBg: isDark ? "rgba(46,40,32,0.64)" : "#FDFCFA",
    border: isDark ? "rgba(157,134,96,0.26)" : "rgba(189,167,125,0.24)",
    accentBg: isDark ? "rgba(157,134,96,0.20)" : "rgba(189,167,125,0.14)",
    chipActive: isDark ? "rgba(157,134,96,0.14)" : "rgba(189,167,125,0.10)",
    chipBorder: isDark ? "rgba(157,134,96,0.32)" : "rgba(189,167,125,0.42)",
  };
}

function ContextHeroStats({
  counts,
  presets,
  isDark,
}: {
  counts: { activeDefaults: number; customCount: number; total: number };
  presets: number;
  isDark: boolean;
}) {
  const builtInSegment = {
    count: counts.activeDefaults,
    label: "Built-in",
    color: getThemedColor("duskText", isDark),
    bgColor: isDark ? "rgba(105,92,120,0.15)" : "rgba(105,92,120,0.08)",
    progressColor: getThemedColor("duskTextSoft", isDark),
  };
  const customSegment = {
    count: counts.customCount,
    label: "Custom",
    color: getThemedColor("sandMuted", isDark),
    bgColor: isDark ? "rgba(157,134,96,0.16)" : "rgba(157,134,96,0.10)",
    progressColor: isDark ? "#D4C4A0" : "#BDA77D",
  };
  const presetsSegment = {
    count: presets,
    label: "Presets",
    color: getThemedColor("iconAccent", isDark),
    bgColor: isDark ? "rgba(91,138,91,0.15)" : "rgba(91,138,91,0.10)",
    progressColor: isDark ? "rgba(255,255,255,0.09)" : "rgba(0,0,0,0.06)",
  };

  return (
    <PresetHeroStats
      title="Your Context Library"
      icon="pricetag"
      total={counts.total}
      isDark={isDark}
      tone={{
        ...contextTone(isDark),
        cardBg: isDark ? "rgba(32,30,42,0.62)" : "#FDFCFA",
        border: isDark ? "rgba(80,70,98,0.42)" : "rgba(221,212,196,0.80)",
      }}
      segments={[builtInSegment, customSegment, presetsSegment]}
      progressSegments={[builtInSegment, customSegment]}
    />
  );
}

function DefaultContextsSection({
  chips,
  description,
  isDark,
  onToggle,
  onSelectAll,
  onClearAll,
}: {
  chips: { name: string; isActive: boolean }[];
  description: string;
  isDark: boolean;
  onToggle: (name: string) => void;
  onSelectAll: () => void;
  onClearAll: () => void;
}) {
  const activeCount = chips.filter((chip) => chip.isActive).length;
  const pct = chips.length > 0 ? Math.round((activeCount / chips.length) * 100) : 0;
  const tone = contextTone(isDark);

  return (
    <PresetSectionCard
      title="Built-In"
      description={description}
      icon="albums-outline"
      countLabel={`${activeCount}/${chips.length}`}
      progressPct={pct}
      isDark={isDark}
      tone={tone}
      onSelectAll={onSelectAll}
      onClearAll={onClearAll}
    >
      <PresetChipsGrid>
        {chips.map((chip) => (
          <PresetChip
            key={chip.name}
            label={chip.name}
            isDark={isDark}
            isActive={chip.isActive}
            isCustom={false}
            tone={tone}
            onPress={() => onToggle(chip.name)}
          />
        ))}
      </PresetChipsGrid>
    </PresetSectionCard>
  );
}

function CustomContextsSection({
  contexts,
  description,
  emptyText,
  isDark,
  onAddNew,
  onRemove,
}: {
  contexts: string[];
  description: string;
  emptyText: string;
  isDark: boolean;
  onAddNew: () => void;
  onRemove: (name: string) => void;
}) {
  const tone = customContextTone(isDark);

  return (
    <PresetSectionCard
      title="Custom"
      description={description}
      icon="sparkles-outline"
      countLabel={String(contexts.length)}
      isDark={isDark}
      tone={tone}
    >
      <PresetChipsGrid>
        {contexts.map((context) => (
          <PresetChip
            key={context}
            label={context}
            isDark={isDark}
            isActive
            isCustom
            tone={tone}
            onPress={() => onRemove(context)}
          />
        ))}
        <PresetAddChip
          isDark={isDark}
          onPress={onAddNew}
          accessibilityLabel="Add custom context tag"
        />
      </PresetChipsGrid>

      {contexts.length === 0 && (
        <PresetEmptyText isDark={isDark}>
          {emptyText}
        </PresetEmptyText>
      )}
    </PresetSectionCard>
  );
}
