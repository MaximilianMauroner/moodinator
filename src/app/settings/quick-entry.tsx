import React, { useCallback } from "react";
import { View, Text, ScrollView } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import Ionicons from "@expo/vector-icons/Ionicons";
import { useSettingsStore } from "@/shared/state/settingsStore";
import type { QuickEntryPrefs } from "@/lib/entrySettings";
import { SettingsPageHeader } from "@/features/settings/components/SettingsPageHeader";
import { SettingsSection } from "@/features/settings/components/SettingsSection";
import { ToggleRow } from "@/features/settings/components/ToggleRow";

export default function QuickEntrySettingsScreen() {

  const quickEntryPrefs = useSettingsStore((state) => state.quickEntryPrefs);
  const setQuickEntryPrefs = useSettingsStore((state) => state.setQuickEntryPrefs);

  const handleToggle = useCallback(
    async (key: keyof QuickEntryPrefs, value: boolean) => {
      await setQuickEntryPrefs({ ...quickEntryPrefs, [key]: value });
    },
    [quickEntryPrefs, setQuickEntryPrefs]
  );

  const activeCount = [
    quickEntryPrefs.showEmotions,
    quickEntryPrefs.showContext,
    quickEntryPrefs.showEnergy,
    quickEntryPrefs.showNotes,
  ].filter(Boolean).length;

  return (
    <SafeAreaView className="flex-1 bg-paper-100 dark:bg-paper-900" edges={["top"]}>
      <SettingsPageHeader
        title="Quick Entry"
        subtitle="Preferences"
        icon="flash-outline"
        accentColor="sand"
      />

      <ScrollView
        className="flex-1"
        contentContainerStyle={{ paddingBottom: 40, paddingTop: 16 }}
        showsVerticalScrollIndicator={false}
      >
        {/* Info banner */}
        <View className="mx-4 mb-4 p-4 rounded-2xl bg-sand-100 dark:bg-sand-800">
          <View className="flex-row items-center mb-2">
            <Ionicons
              name={activeCount === 4 ? "checkmark-circle-outline" : activeCount >= 2 ? "flash-outline" : "water-outline"}
              size={20}
              color="#9D8660"
              style={{ marginRight: 8 }}
            />
            <Text className="text-base font-bold text-paper-700 dark:text-sand-400">
              {activeCount} of 4 fields enabled
            </Text>
          </View>
          <Text className="text-xs text-paper-700 dark:text-sand-400">
            {quickEntryPrefs.useRings
              ? "With Energy on and Detailed Labels off, set the rings and continue through your enabled fields. Tap Keep to save."
              : "Tap one of the 11 mood levels, or slide along them. Switch between feelings and context, or add a note, just above Save. Tap Save check-in when ready."} In tile modes, tap to open enabled fields or long-press for detailed entry. With all fields off, a tap saves immediately.
          </Text>
        </View>

        <SettingsSection title="Check-in style">
          <ToggleRow
            title="Use rings and feelings map"
            description="Switch from the mood levels to the step-by-step check-in when Energy is on and Detailed Labels is off."
            value={quickEntryPrefs.useRings === true}
            onChange={(v) => handleToggle("useRings", v)}
            icon="radio-button-on-outline"
          />
          <ToggleRow
            title="Energy − and + buttons"
            description="Step through energy with larger buttons under the bars on the mood-level check-in."
            value={quickEntryPrefs.energyButtons === true}
            onChange={(v) => handleToggle("energyButtons", v)}
            icon="add-circle-outline"
            isLast
          />
        </SettingsSection>

        <SettingsSection title="Fields to show">
          <ToggleRow
            title="Emotions"
            description="Select how you're feeling"
            value={quickEntryPrefs.showEmotions}
            onChange={(v) => handleToggle("showEmotions", v)}
            icon="heart-outline"
          />
          <ToggleRow
            title="Context"
            description="Where, who, and what you're doing"
            value={quickEntryPrefs.showContext}
            onChange={(v) => handleToggle("showContext", v)}
            icon="location-outline"
          />
          <ToggleRow
            title="Energy"
            description="Your optional energy level"
            value={quickEntryPrefs.showEnergy}
            onChange={(v) => handleToggle("showEnergy", v)}
            icon="flash-outline"
          />
          <ToggleRow
            title="Notes"
            description="Quick note text field"
            value={quickEntryPrefs.showNotes}
            onChange={(v) => handleToggle("showNotes", v)}
            icon="document-text-outline"
            isLast
          />
        </SettingsSection>
      </ScrollView>
    </SafeAreaView>
  );
}
