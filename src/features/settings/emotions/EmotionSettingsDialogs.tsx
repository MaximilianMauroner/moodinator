import React, { useRef, useState } from "react";
import { KeyboardAvoidingView, Platform, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import Ionicons from "@expo/vector-icons/Ionicons";
import Animated, { FadeIn, FadeInUp, FadeOut, SlideOutDown } from "react-native-reanimated";
import type { Emotion } from "@db/types";
import { PrivateModal } from "@/components/ui/PrivateModal";
import { useModalAlert } from "@/components/ui/AppAlert";
import { haptics } from "@/lib/haptics";
import {
  EMOTION_ENERGY_BAND_LABELS,
  EMOTION_ENERGY_BAND_ORDER,
  type EmotionEnergyBand,
} from "@/lib/entrySettings";
import { CATEGORIES, CATEGORY_CONFIG } from "./emotionSettingsConfig";
import { styles } from "./emotionSettingsStyles";
import { colors, getThemedColor } from "@/constants/colors";

export type ModalAlertFn = ReturnType<typeof useModalAlert>["alert"];

// ─── EmotionModal Component ──────────────────────────────────────────────────

interface EmotionModalProps {
  visible: boolean;
  editingEmotion: {
    name: string;
    category: Emotion["category"];
    energy: EmotionEnergyBand;
    isNew: boolean;
  } | null;
  isDark: boolean;
  isDuplicate?: (name: string, originalName?: string) => boolean;
  onClose: () => void;
  onSave: (
    name: string,
    category: Emotion["category"],
    energy: EmotionEnergyBand,
    originalName: string | undefined,
    modalAlert: ModalAlertFn
  ) => void | Promise<void>;
}

interface RemoveEmotionDialogProps {
  visible: boolean;
  emotionName: string | null;
  isDark: boolean;
  onCancel: () => void;
  onConfirm: () => void;
}

interface MoveEmotionDialogProps {
  visible: boolean;
  emotionName: string | null;
  currentCategory: Emotion["category"] | null;
  isDark: boolean;
  onCancel: () => void;
  onSelectCategory: (
    category: Emotion["category"],
    modalAlert: ModalAlertFn
  ) => void | Promise<void>;
}

function EmotionModal({
  visible,
  editingEmotion,
  isDark,
  isDuplicate,
  onClose,
  onSave,
}: EmotionModalProps) {
  const { alert, alertView, hasAlert, onRequestClose: alertBack } = useModalAlert(visible);
  const [name, setName] = useState("");
  const [category, setCategory] = useState<Emotion["category"]>("positive");
  const [energy, setEnergy] = useState<EmotionEnergyBand>("neutral");
  const inputRef = useRef<TextInput>(null);
  const scrollViewRef = useRef<ScrollView>(null);
  const focusTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const scrollTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const insets = useSafeAreaInsets();

  React.useEffect(() => {
    if (visible && editingEmotion) {
      setName(editingEmotion.name);
      setCategory(editingEmotion.category);
      setEnergy(editingEmotion.energy);
    } else if (!visible) {
      setName("");
      setEnergy("neutral");
    }
  }, [visible, editingEmotion]);

  React.useEffect(() => {
    return () => {
      if (focusTimeoutRef.current) {
        clearTimeout(focusTimeoutRef.current);
      }
      if (scrollTimeoutRef.current) {
        clearTimeout(scrollTimeoutRef.current);
      }
    };
  }, []);

  const handleModalShow = React.useCallback(() => {
    if (!visible) return;

    if (focusTimeoutRef.current) {
      clearTimeout(focusTimeoutRef.current);
    }

    // Let the sheet settle before focusing so the keyboard doesn't fight
    // the entrance transition on iOS.
    focusTimeoutRef.current = setTimeout(() => {
      inputRef.current?.focus();
    }, 220);
  }, [visible]);

  const handleInputFocus = React.useCallback(() => {
    if (scrollTimeoutRef.current) {
      clearTimeout(scrollTimeoutRef.current);
    }

    scrollTimeoutRef.current = setTimeout(() => {
      scrollViewRef.current?.scrollToEnd({ animated: true });
    }, 250);
  }, []);

  const handleSave = () => {
    const trimmed = name.trim();
    if (!trimmed) return;
    const originalName = editingEmotion?.isNew ? undefined : editingEmotion?.name;
    if (isDuplicate?.(trimmed, originalName)) {
      alert("Duplicate", "This emotion already exists.");
      return;
    }
    return onSave(trimmed, category, energy, originalName, alert);
  };

  const cardBg = isDark ? "rgba(46,64,56,0.95)" : "#FFFFFF";
  const inputBg = isDark ? "rgba(0,0,0,0.25)" : "#F5F1E8";

  return (
    <PrivateModal
      visible={visible}
      transparent
      animationType="none"
      onRequestClose={alertBack ?? onClose}
      onShow={handleModalShow}
    >
      <KeyboardAvoidingView
        behavior={Platform.OS === "ios" ? "padding" : "height"}
        keyboardVerticalOffset={Platform.OS === "ios" ? insets.bottom + 12 : 0}
        style={styles.modalOverlay}
      >
        <Pressable
          style={styles.modalBackdrop}
          onPress={onClose}
          accessibilityElementsHidden={hasAlert}
          importantForAccessibility={hasAlert ? "no-hide-descendants" : "auto"}
        >
          <Animated.View
            entering={FadeIn.duration(200)}
            exiting={FadeOut.duration(150)}
            style={StyleSheet.absoluteFillObject}
          />
        </Pressable>

        <Animated.View
          entering={FadeInUp.duration(180)}
          exiting={SlideOutDown.duration(180)}
          accessibilityElementsHidden={hasAlert}
          importantForAccessibility={hasAlert ? "no-hide-descendants" : "auto"}
          style={[styles.modalCard, { backgroundColor: cardBg }]}
        >
          <ScrollView
            ref={scrollViewRef}
            bounces={false}
            keyboardShouldPersistTaps="handled"
            showsVerticalScrollIndicator={false}
            contentContainerStyle={styles.modalCardContent}
          >
            {/* Modal Handle */}
            <View style={styles.modalHandle}>
              <View
                style={[
                  styles.handleBar,
                  {
                    backgroundColor: isDark
                      ? "rgba(255,255,255,0.20)"
                      : "rgba(0,0,0,0.12)",
                  },
                ]}
              />
            </View>

            {/* Modal Header */}
            <View style={styles.modalHeader}>
              <Text
                style={[
                  styles.modalTitle,
                  { color: getThemedColor("textOnSurface", isDark) },
                ]}
              >
                {editingEmotion?.isNew ? "Add Emotion" : "Edit Emotion"}
              </Text>
              <Pressable onPress={onClose} hitSlop={12}>
                <Ionicons
                  name="close"
                  size={24}
                  color={isDark ? "rgba(255,255,255,0.50)" : "rgba(0,0,0,0.40)"}
                />
              </Pressable>
            </View>

            {/* Category Selector */}
            <View style={styles.modalCategoryRow}>
              {CATEGORIES.map((cat) => {
                const config = CATEGORY_CONFIG[cat];
                const isSelected = cat === category;
                const color = isDark ? config.darkPrimary : config.lightPrimary;

                return (
                  <Pressable
                    key={cat}
                    onPress={() => {
                      if (isSelected) return;
                      haptics.tick();
                      setCategory(cat);
                    }}
                    style={[
                      styles.modalCategoryPill,
                      {
                        backgroundColor: isSelected
                          ? isDark
                            ? config.darkAccentBg
                            : config.lightAccentBg
                          : "transparent",
                        borderColor: isSelected
                          ? color
                          : isDark
                            ? "rgba(255,255,255,0.12)"
                            : "rgba(0,0,0,0.08)",
                      },
                    ]}
                  >
                    <View
                      style={[
                        styles.modalCategoryDot,
                        {
                          backgroundColor: color,
                          opacity: isSelected ? 1 : 0,
                        },
                      ]}
                    />
                    <Text
                      style={[
                        styles.modalCategoryText,
                        {
                          color: isSelected
                            ? color
                            : isDark
                              ? colors.textMuted.dark
                              : colors.textMuted.light,
                          fontWeight: isSelected ? "600" : "400",
                        },
                      ]}
                    >
                      {config.label}
                    </Text>
                  </Pressable>
                );
              })}
            </View>

            {/* Energy Selector */}
            <View style={styles.modalEnergySection}>
              <Text
                style={[
                  styles.modalEnergyTitle,
                  { color: getThemedColor("textOnSurface", isDark) },
                ]}
              >
                Energy
              </Text>
              <Text
                style={[
                  styles.modalEnergyHint,
                  {
                    color: isDark
                      ? colors.textMuted.dark
                      : colors.textMuted.light,
                  },
                ]}
              >
                How activated or calm this emotion feels. New emotions start neutral.
              </Text>
              <View style={styles.modalEnergyRow}>
                {EMOTION_ENERGY_BAND_ORDER.map((band) => {
                  const isSelected = band === energy;
                  const color = isDark
                    ? colors.sand.text.dark
                    : colors.sand.text.light;

                  return (
                    <Pressable
                      key={band}
                      onPress={() => {
                        if (isSelected) return;
                        haptics.tick();
                        setEnergy(band);
                      }}
                      accessibilityRole="button"
                      accessibilityLabel={`${EMOTION_ENERGY_BAND_LABELS[band]} emotion energy`}
                      accessibilityState={{ selected: isSelected }}
                      style={[
                        styles.modalEnergyPill,
                        {
                          backgroundColor: isSelected
                            ? isDark
                              ? colors.sand.bgSelected.dark
                              : colors.sand.bgSelected.light
                            : isDark
                              ? "rgba(255,255,255,0.04)"
                              : "rgba(0,0,0,0.025)",
                          borderColor: isSelected
                            ? color
                            : isDark
                              ? "rgba(255,255,255,0.12)"
                              : "rgba(0,0,0,0.08)",
                        },
                      ]}
                    >
                      <Text
                        style={[
                          styles.modalEnergyText,
                          {
                            color: isSelected
                              ? isDark
                                ? "#08150F"
                                : "#FFFFFF"
                              : isDark
                                ? colors.textMuted.dark
                                : colors.textMuted.light,
                            fontWeight: isSelected ? "700" : "500",
                          },
                        ]}
                      >
                        {EMOTION_ENERGY_BAND_LABELS[band]}
                      </Text>
                    </Pressable>
                  );
                })}
              </View>
            </View>

            {/* Input */}
            <View style={styles.modalInputRow}>
              <TextInput
                ref={inputRef}
                value={name}
                onChangeText={setName}
                onFocus={handleInputFocus}
                placeholder="Emotion name..."
                placeholderTextColor={
                  isDark ? colors.textSubtle.dark : colors.textSubtle.light
                }
                style={[
                  styles.modalInput,
                  {
                    backgroundColor: inputBg,
                    color: getThemedColor("textOnSurface", isDark),
                    borderColor: isDark
                      ? "rgba(255,255,255,0.10)"
                      : "rgba(0,0,0,0.06)",
                  },
                ]}
                blurOnSubmit={false}
                returnKeyType="done"
                onSubmitEditing={handleSave}
                autoCapitalize="words"
                autoCorrect={false}
              />
            </View>

            {/* Actions */}
            <View style={styles.modalActions}>
              <Pressable
                onPress={onClose}
                style={[
                  styles.modalBtn,
                  styles.modalCancelBtn,
                  {
                    backgroundColor: isDark
                      ? "rgba(255,255,255,0.08)"
                      : "rgba(0,0,0,0.05)",
                  },
                ]}
              >
                <Text
                  style={[
                    styles.modalBtnText,
                    {
                      color: isDark
                        ? colors.textMuted.dark
                        : colors.textMuted.light,
                    },
                  ]}
                >
                  Cancel
                </Text>
              </Pressable>
              <Pressable
                onPress={handleSave}
                disabled={!name.trim()}
                style={[
                  styles.modalBtn,
                  styles.modalSaveBtn,
                  {
                    backgroundColor: name.trim()
                      ? "#476D47"
                      : isDark
                        ? colors.surfaceAlt.dark
                        : colors.surfaceAlt.light,
                  },
                ]}
              >
                <Ionicons
                  name={editingEmotion?.isNew ? "add" : "checkmark"}
                  size={18}
                  color={name.trim() ? "#FFFFFF" : isDark ? colors.textMuted.dark : colors.textMuted.light}
                />
                <Text
                  style={[
                    styles.modalSaveBtnText,
                    { color: name.trim() ? "#FFFFFF" : isDark ? colors.textMuted.dark : colors.textMuted.light },
                  ]}
                >
                  {editingEmotion?.isNew ? "Add" : "Save"}
                </Text>
              </Pressable>
            </View>
          </ScrollView>
        </Animated.View>
        {alertView}
      </KeyboardAvoidingView>
    </PrivateModal>
  );
}

function RemoveEmotionDialog({
  visible,
  emotionName,
  isDark,
  onCancel,
  onConfirm,
}: RemoveEmotionDialogProps) {
  if (!emotionName) return null;

  return (
    <PrivateModal
      visible={visible}
      transparent
      animationType="none"
      onRequestClose={onCancel}
      accessibilityViewIsModal
    >
      <View style={styles.confirmOverlay}>
        <Pressable style={styles.confirmBackdrop} onPress={onCancel}>
          <Animated.View
            entering={FadeIn.duration(160)}
            exiting={FadeOut.duration(140)}
            style={StyleSheet.absoluteFillObject}
          />
        </Pressable>

        <Animated.View
          entering={FadeInUp.duration(180)}
          exiting={FadeOut.duration(140)}
          style={[
            styles.confirmCard,
            {
              backgroundColor: isDark ? "rgba(42, 38, 34, 0.98)" : "#FFFDFC",
              borderColor: isDark
                ? "rgba(255,255,255,0.08)"
                : "rgba(199,84,65,0.12)",
            },
          ]}
        >
          <View
            style={[
              styles.confirmIconWrap,
              {
                backgroundColor: isDark
                  ? "rgba(199,84,65,0.16)"
                  : "rgba(199,84,65,0.10)",
              },
            ]}
          >
            <Ionicons
              name="trash-outline"
              size={18}
              color={getThemedColor("iconDanger", isDark)}
            />
          </View>

          <Text
            style={[
              styles.confirmTitle,
              { color: getThemedColor("textOnSurface", isDark) },
            ]}
          >
            Remove Emotion?
          </Text>

          <Text
            style={[
              styles.confirmBody,
              {
                color: isDark
                  ? "rgba(240,237,230,0.72)"
                  : "rgba(61,53,42,0.72)",
              },
            ]}
          >
            {`Remove "${emotionName}" from your future emotion list? Past entries will keep their snapshots.`}
          </Text>

          <View style={styles.confirmActions}>
            <Pressable
              onPress={onCancel}
              style={[
                styles.confirmButton,
                styles.confirmCancelButton,
                {
                  backgroundColor: isDark
                    ? "rgba(255,255,255,0.07)"
                    : "rgba(0,0,0,0.045)",
                  borderColor: isDark
                    ? "rgba(255,255,255,0.08)"
                    : "rgba(0,0,0,0.05)",
                },
              ]}
            >
              <Text
                style={[
                  styles.confirmCancelText,
                  {
                    color: isDark
                      ? "rgba(255,255,255,0.68)"
                      : "rgba(61,53,42,0.65)",
                  },
                ]}
              >
                Cancel
              </Text>
            </Pressable>

            <Pressable
              onPress={onConfirm}
              style={[
                styles.confirmButton,
                styles.confirmRemoveButton,
                {
                  backgroundColor: isDark ? "#8E3F34" : "#A84335",
                },
              ]}
            >
              <Ionicons name="trash-outline" size={16} color="#FFFFFF" />
              <Text style={styles.confirmRemoveText}>Remove</Text>
            </Pressable>
          </View>
        </Animated.View>
      </View>
    </PrivateModal>
  );
}

function MoveEmotionDialog({
  visible,
  emotionName,
  currentCategory,
  isDark,
  onCancel,
  onSelectCategory,
}: MoveEmotionDialogProps) {
  const open = visible && Boolean(emotionName && currentCategory);
  const { alert, alertView, hasAlert, onRequestClose: alertBack } = useModalAlert(open);

  return (
    <PrivateModal
      visible={open}
      transparent
      animationType="none"
      onRequestClose={alertBack ?? onCancel}
      accessibilityViewIsModal
    >
      {emotionName && currentCategory ? (
      <View style={styles.confirmOverlay}>
        <Pressable
          style={styles.confirmBackdrop}
          onPress={onCancel}
          accessibilityElementsHidden={hasAlert}
          importantForAccessibility={hasAlert ? "no-hide-descendants" : "auto"}
        >
          <Animated.View
            entering={FadeIn.duration(160)}
            exiting={FadeOut.duration(140)}
            style={StyleSheet.absoluteFillObject}
          />
        </Pressable>

        <Animated.View
          entering={FadeInUp.duration(180)}
          exiting={FadeOut.duration(140)}
          accessibilityElementsHidden={hasAlert}
          importantForAccessibility={hasAlert ? "no-hide-descendants" : "auto"}
          style={[
            styles.confirmCard,
            styles.moveCard,
            {
              backgroundColor: isDark ? "rgba(36, 34, 40, 0.98)" : "#FFFCFA",
              borderColor: isDark
                ? "rgba(255,255,255,0.08)"
                : "rgba(105,92,120,0.12)",
            },
          ]}
        >
          <View
            style={[
              styles.confirmIconWrap,
              {
                backgroundColor: isDark
                  ? "rgba(105,92,120,0.18)"
                  : "rgba(105,92,120,0.10)",
              },
            ]}
          >
            <Ionicons
              name="swap-horizontal-outline"
              size={18}
              color={getThemedColor("duskText", isDark)}
            />
          </View>

          <Text
            style={[
              styles.confirmTitle,
              { color: getThemedColor("textOnSurface", isDark) },
            ]}
          >
            Move {emotionName}
          </Text>

          <Text
            style={[
              styles.confirmBody,
              styles.moveBody,
              {
                color: isDark
                  ? "rgba(240,237,230,0.72)"
                  : "rgba(61,53,42,0.72)",
              },
            ]}
          >
            Choose a new category for this custom emotion.
          </Text>

          <View style={styles.moveOptions}>
            {CATEGORIES.map((category) => {
              const config = CATEGORY_CONFIG[category];
              const isCurrent = category === currentCategory;
              const color = isDark ? config.darkPrimary : config.lightPrimary;

              return (
                <Pressable
                  key={category}
                  onPress={() => {
                    haptics.tick();
                    return onSelectCategory(category, alert);
                  }}
                  style={[
                    styles.moveOption,
                    {
                      backgroundColor: isCurrent
                        ? isDark
                          ? config.darkAccentBg
                          : config.lightAccentBg
                        : isDark
                          ? "rgba(255,255,255,0.04)"
                          : "rgba(0,0,0,0.025)",
                      borderColor: color,
                      opacity: isCurrent ? 0.72 : 1,
                    },
                  ]}
                  disabled={isCurrent}
                >
                  <View
                    style={[
                      styles.moveOptionDot,
                      { backgroundColor: color },
                    ]}
                  />
                  <Text
                    style={[
                      styles.moveOptionLabel,
                      { color },
                    ]}
                  >
                    {config.label}
                  </Text>
                  <Text
                    style={[
                      styles.moveOptionHint,
                      {
                        color: isDark
                          ? "rgba(255,255,255,0.46)"
                          : "rgba(61,53,42,0.52)",
                      },
                    ]}
                  >
                    {isCurrent ? "Current" : "Move here"}
                  </Text>
                </Pressable>
              );
            })}
          </View>

          <Pressable
            onPress={onCancel}
            style={[
              styles.moveCancelButton,
              {
                backgroundColor: isDark
                  ? "rgba(255,255,255,0.07)"
                  : "rgba(0,0,0,0.045)",
                borderColor: isDark
                  ? "rgba(255,255,255,0.08)"
                  : "rgba(0,0,0,0.05)",
              },
            ]}
          >
            <Text
              style={[
                styles.confirmCancelText,
                {
                  color: isDark
                    ? "rgba(255,255,255,0.68)"
                    : "rgba(61,53,42,0.65)",
                },
              ]}
            >
              Cancel
            </Text>
          </Pressable>
        </Animated.View>
        {alertView}
      </View>
      ) : null}
    </PrivateModal>
  );
}


export { EmotionModal, RemoveEmotionDialog, MoveEmotionDialog };
