import React, { useEffect, useMemo, useState, useCallback, useRef } from "react";
import {
    View,
    Text,
    Pressable,
    ScrollView,
    TextInput,
    type TextInputProps,
    useWindowDimensions,
    Keyboard,
    Platform,
} from "react-native";
import PagerView, { type PagerViewOnPageSelectedEvent } from "react-native-pager-view";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import Animated, {
    useSharedValue,
    useAnimatedStyle,
    withSpring,
} from "react-native-reanimated";
import Ionicons from "@expo/vector-icons/Ionicons";
import { PrivateModal } from "@/components/ui/PrivateModal";
import { Alert, useModalAlert } from "@/components/ui/AppAlert";
import { getInterpretedMoodRating, getMoodRatingDisplay } from "@/constants/moodScaleInterpretation";
import { useThemeColors, colors } from "@/constants/colors";
import { fontFamilies, typography } from "@/constants/typography";
import { getMoodWeatherColor, getMoodWeatherIcon } from "@/constants/moodWeather";
import type { Emotion, MoodEntry } from "../../db/types";
import { SameAsYesterdayButton } from "./entry";
import { EmotionPicker } from "./entry/EmotionPicker";
import { EnergySlider } from "./entry/EnergySlider";
import { WeatherMoodGrid } from "./entry/WeatherMoodGrid";
import { CreatePresetModal } from "./entry/CreatePresetModal";
import { BUTTON_HINTS } from "@/constants/accessibility";
import { haptics } from "@/lib/haptics";
import { shouldOfferCrisisSupport } from "@/lib/crisisSupport";
import { showCrisisSupportAlert } from "@/lib/showCrisisSupportAlert";
import { toastService } from "@/services/toastService";
import {
    ContextTagChip,
    MoodAdjustRow,
    SectionLabel,
    Separator,
    StepDots,
} from "./MoodEntryModalParts";
import {
    buildMoodEntrySubmitValues,
    createMoodEntryFormValues,
    getMoodEntrySteps,
    getNotesPlaceholder,
    resolveMoodEntryBackAction,
    type MoodEntryFieldConfig,
    type MoodEntryFormValues,
    type MoodEntryStepId,
} from "./entry/moodEntryDraft";
import { CONTEXT_LIMIT_MESSAGE, CONTEXT_LIMIT_TITLE, isContextFull } from "./entry/contextLimit";
import { editorOpened, whenNoEditorIsOpen } from "./entry/openEditors";
import { useHasNote, useNoteDraft, useNoteText, type NoteDraft } from "./entry/noteDraft";

export type { MoodEntryFieldConfig, MoodEntryFormValues } from "./entry/moodEntryDraft";

type EntryPresetCreateResult<T> = {
    value: T;
    created: boolean;
};

type CreateEmotionOption = (
    name: string,
    category: Emotion["category"]
) => Promise<EntryPresetCreateResult<Emotion> | null> | EntryPresetCreateResult<Emotion> | null;

type CreateContextOption = (
    name: string
) => Promise<EntryPresetCreateResult<string> | null> | EntryPresetCreateResult<string> | null;

type BaseMoodEntryModalProps = {
    visible: boolean;
    title: string;
    initialMood: number;
    emotionOptions: Emotion[];
    contextOptions: string[];
    /** Options for With and Doing. Answers already on the entry show without them. */
    contextWithOptions?: string[];
    contextDoingOptions?: string[];
    fieldConfig: MoodEntryFieldConfig;
    onClose: () => void;
    onSubmit: (values: MoodEntryFormValues) => Promise<void> | void;
    initialValues?: Partial<MoodEntryFormValues>;
    currentEntryId?: number;
    showMoodSelector?: boolean;
    onCreateEmotion?: CreateEmotionOption;
    onCreateContextTag?: CreateContextOption;
    /** Toast title after a successful save; defaults by variant title. */
    successMessage?: string;
    /**
     * A rating whose support prompt was already shown for this entry. Saving
     * with the same rating does not show it again; another severe rating does.
     */
    supportShownForMood?: number;
    /**
     * Shows every enabled field on one page with a single Done action, for
     * detail on a tapped mood. Otherwise fields are steps.
     */
    singlePage?: boolean;
};

// ─── Step title map ────────────────────────────────────────────────────────
const STEP_TITLES: Record<MoodEntryStepId, string> = {
    mood: "How are you feeling?",
    emotions: "Emotions",
    details: "Any more context?",
};

const NO_OPTIONS: string[] = [];

function getDefaultEmotionCategory(mood: number): Emotion["category"] {
    if (mood <= 4) return "positive";
    if (mood >= 6) return "negative";
    return "neutral";
}

function normalizeEntryPresetKey(value: string): string {
    return value.trim().toLowerCase();
}

function runPostCommitEffect(label: string, effect: () => void): void {
    try {
        effect();
    } catch (error) {
        console.error(`${label} failed after the entry was saved:`, error);
    }
}

/** The only part of the form that renders on each key. */
function NotesInput({ note, ...props }: { note: NoteDraft } & Omit<TextInputProps, "value" | "testID">) {
    return <TextInput {...props} multiline value={useNoteText(note)} testID="entry-notes" />;
}

function NotesLabel({ note, isDark }: { note: NoteDraft; isDark: boolean }) {
    return <SectionLabel label="Notes" isDark={isDark} badge={useHasNote(note) ? "Added" : undefined} />;
}

const BaseMoodEntryModal: React.FC<BaseMoodEntryModalProps> = ({
    visible,
    title,
    initialMood,
    emotionOptions,
    contextOptions,
    contextWithOptions = NO_OPTIONS,
    contextDoingOptions = NO_OPTIONS,
    fieldConfig,
    onClose,
    onSubmit,
    initialValues,
    currentEntryId,
    showMoodSelector = true,
    onCreateEmotion,
    onCreateContextTag,
    successMessage,
    supportShownForMood,
    singlePage = false,
}) => {
    const { isDark, get } = useThemeColors();
    const insets = useSafeAreaInsets();
    const { alert, alertView, hasAlert, onRequestClose: alertBack } = useModalAlert(visible);
    const { height: windowHeight } = useWindowDimensions();
    const pagerRef = useRef<PagerView>(null);
    const scrollViewRef = useRef<ScrollView>(null);
    const notesFocusedRef = useRef(false);
    const notesContainerYRef = useRef(0);
    /** Top of the details section inside its scroll content. */
    const detailsOffsetYRef = useRef(0);
    const notesScrollTimeoutsRef = useRef<ReturnType<typeof setTimeout>[]>([]);
    const saveInFlightRef = useRef(false);
    const mountedRef = useRef(true);
    const formVersionRef = useRef(0);

    // ── Form state
    const [mood, setMood] = useState(initialMood);
    const [emotions, setEmotions] = useState<Emotion[]>([]);
    const [contextTags, setContextTags] = useState<string[]>([]);
    const [contextWith, setContextWith] = useState<string[]>([]);
    const [contextDoing, setContextDoing] = useState<string[]>([]);
    const [energy, setEnergy] = useState<number | null>(null);
    const note = useNoteDraft();
    const [basedOnEntryId, setBasedOnEntryId] = useState<number | null>(null);
    const [hasCopiedEntry, setHasCopiedEntry] = useState(false);
    const [isSaving, setIsSaving] = useState(false);
    const [keyboardHeight, setKeyboardHeight] = useState(0);
    const [isNotesFocused, setIsNotesFocused] = useState(false);
    const [newEmotionName, setNewEmotionName] = useState("");
    const [newEmotionCategory, setNewEmotionCategory] = useState<Emotion["category"]>(
        getDefaultEmotionCategory(initialMood)
    );
    const [newEmotionError, setNewEmotionError] = useState<string | null>(null);
    const [newContextName, setNewContextName] = useState("");
    const [newContextError, setNewContextError] = useState<string | null>(null);
    const [isAddingEmotion, setIsAddingEmotion] = useState(false);
    const [isAddingContext, setIsAddingContext] = useState(false);
    const [createPresetModal, setCreatePresetModal] = useState<
        "emotion" | "context" | null
    >(null);

    // ── Step state
    const [currentStep, setCurrentStep] = useState(0);

    // ── Footer button press feedback
    const nextBtnScale = useSharedValue(1);
    const backBtnScale = useSharedValue(1);

    const backBtnAnimatedStyle = useAnimatedStyle(() => ({
        flex: 1,
        transform: [{ scale: backBtnScale.value }],
    }));
    const nextBtnAnimatedStyle = useAnimatedStyle(() => ({
        flex: 1,
        transform: [{ scale: nextBtnScale.value }],
    }));

    const clearScheduledNotesScrolls = useCallback(() => {
        notesScrollTimeoutsRef.current.forEach(clearTimeout);
        notesScrollTimeoutsRef.current = [];
    }, []);

    const scrollNotesIntoView = useCallback(() => {
        requestAnimationFrame(() => {
            scrollViewRef.current?.scrollTo({
                y: Math.max(detailsOffsetYRef.current + notesContainerYRef.current - 8, 0),
                animated: true,
            });
        });
    }, []);

    const scheduleScrollNotesIntoView = useCallback(() => {
        clearScheduledNotesScrolls();
        scrollNotesIntoView();
        notesScrollTimeoutsRef.current = [80, 180, 320].map((delayMs) =>
            setTimeout(scrollNotesIntoView, delayMs)
        );
    }, [clearScheduledNotesScrolls, scrollNotesIntoView]);

    useEffect(() => {
        if (!visible) {
            setCurrentStep(0);
            setKeyboardHeight(0);
            setIsNotesFocused(false);
            notesFocusedRef.current = false;
            clearScheduledNotesScrolls();
            return;
        }

        const keyboardShowEvent =
            Platform.OS === "ios" ? "keyboardWillShow" : "keyboardDidShow";
        const keyboardHideEvent =
            Platform.OS === "ios" ? "keyboardWillHide" : "keyboardDidHide";

        const showSubscription = Keyboard.addListener(keyboardShowEvent, (event) => {
            setKeyboardHeight(event.endCoordinates.height);
            if (notesFocusedRef.current) {
                scheduleScrollNotesIntoView();
            }
        });
        const hideSubscription = Keyboard.addListener(keyboardHideEvent, () => {
            setKeyboardHeight(0);
            setIsNotesFocused(false);
            notesFocusedRef.current = false;
            clearScheduledNotesScrolls();
        });

        return () => {
            showSubscription.remove();
            hideSubscription.remove();
            clearScheduledNotesScrolls();
        };
    }, [
        clearScheduledNotesScrolls,
        scheduleScrollNotesIntoView,
        visible,
    ]);

    // ── Compute steps
    const steps = useMemo(
        () => getMoodEntrySteps(fieldConfig, showMoodSelector),
        [showMoodSelector, fieldConfig]
    );

    const isFirstStep = currentStep === 0;
    const isLastStep = currentStep === steps.length - 1;
    const currentStepId = steps[currentStep];
    const currentStepTitle = STEP_TITLES[currentStepId];
    const primaryActionSaves = singlePage || isLastStep;
    const isNotesKeyboardActive = isNotesFocused && keyboardHeight > 0;

    // ── Adaptive placeholder
    const notesPlaceholder = useMemo(() => getNotesPlaceholder(mood), [mood]);
    const initialDraft = useMemo(
        () => createMoodEntryFormValues(initialMood, initialValues),
        [initialMood, initialValues]
    );
    const isDirty = useCallback(
        () =>
            JSON.stringify({
                mood,
                emotions,
                contextTags,
                contextWith,
                contextDoing,
                energy,
                note: note.getState(),
                basedOnEntryId,
            }) !==
            JSON.stringify(initialDraft),
        [
            basedOnEntryId,
            contextDoing,
            contextTags,
            contextWith,
            emotions,
            energy,
            initialDraft,
            mood,
            note,
        ]
    );

    // ── Reset on open
    useEffect(() => {
        mountedRef.current = true;
        return () => {
            mountedRef.current = false;
        };
    }, []);

    useEffect(() => {
        formVersionRef.current += 1;
        if (visible) {
            const draft = initialDraft;
            setMood(draft.mood);
            setEmotions(draft.emotions);
            setContextTags(draft.contextTags);
            setContextWith(draft.contextWith ?? []);
            setContextDoing(draft.contextDoing ?? []);
            setEnergy(draft.energy);
            note.setState(draft.note);
            setBasedOnEntryId(draft.basedOnEntryId);
            setHasCopiedEntry(false);
            saveInFlightRef.current = false;
            setIsSaving(false);
            setCurrentStep(0);
            setIsNotesFocused(false);
            setNewEmotionName("");
            setNewEmotionCategory(getDefaultEmotionCategory(draft.mood));
            setNewEmotionError(null);
            setNewContextName("");
            setNewContextError(null);
            setIsAddingEmotion(false);
            setIsAddingContext(false);
            setCreatePresetModal(null);
            notesFocusedRef.current = false;
            requestAnimationFrame(() => {
                pagerRef.current?.setPageWithoutAnimation(0);
            });
        }
    }, [initialDraft, note, visible]);

    const goToStep = useCallback(
        (newStep: number) => {
            const nextStep = Math.max(0, Math.min(newStep, steps.length - 1));
            setCurrentStep(nextStep);
            pagerRef.current?.setPage(nextStep);
        },
        [steps.length]
    );

    useEffect(() => (visible ? editorOpened() : undefined), [visible]);

    /**
     * Wraps every change to the answers. A change made while saving would not be in
     * the saved entry. The sheet takes no touches then, but a screen reader or a
     * second finger can still get through.
     */
    const unlessSaving = <Args extends unknown[]>(change: (...args: Args) => void) =>
        (...args: Args) => {
            if (!saveInFlightRef.current) change(...args);
        };

    // ── Save
    const handleSave = useCallback(async () => {
        if (saveInFlightRef.current) return;
        saveInFlightRef.current = true;
        const version = ++formVersionRef.current;
        // The sheet can be closed, or show another entry, before the save is done.
        const isStillOpen = () => mountedRef.current && formVersionRef.current === version;
        setIsSaving(true);
        // The header with Close is hidden while the keyboard is up.
        Keyboard.dismiss();

        try {
            const draft = {
                mood,
                emotions,
                contextTags,
                contextWith,
                contextDoing,
                energy,
                note: note.getState(),
                basedOnEntryId,
            };
            await onSubmit(
                hasCopiedEntry ? draft : buildMoodEntrySubmitValues(draft, fieldConfig)
            );
        } catch (error) {
            console.error("Failed to save mood entry:", error);
            if (!isStillOpen()) {
                whenNoEditorIsOpen(() => {
                    runPostCommitEffect("Save failure haptic", () => haptics.reject());
                    Alert.alert(
                        "Save failed",
                        "The entry you closed while it was saving was not saved. Please enter your changes again."
                    );
                });
                return;
            }
            saveInFlightRef.current = false;
            // Drops a copy that started during the save.
            formVersionRef.current += 1;
            setIsSaving(false);
            runPostCommitEffect("Save failure haptic", () => haptics.reject());
            alert(
                "Save failed",
                "Unable to save your entry. Please try again."
            );
            return;
        }

        const offersCrisisSupport =
            shouldOfferCrisisSupport(mood) && mood !== supportShownForMood;
        const acknowledge = () => {
            if (offersCrisisSupport) {
                runPostCommitEffect("Crisis haptic", () => haptics.reject());
            } else {
                runPostCommitEffect("Save haptic", () => haptics.commit());
                runPostCommitEffect(
                    "Save acknowledgement",
                    () => toastService.success(
                        successMessage ?? (title === "Edit Entry" ? "Entry updated" : "Entry saved"),
                    ),
                );
            }
        };
        const offerSupport = () => runPostCommitEffect("Crisis support prompt", showCrisisSupportAlert);

        if (!isStillOpen()) {
            whenNoEditorIsOpen(() => {
                acknowledge();
                if (offersCrisisSupport) offerSupport();
            });
            return;
        }
        acknowledge();
        runPostCommitEffect("Save close", onClose);
        if (offersCrisisSupport) setTimeout(offerSupport, 250);
    }, [
        alert,
        basedOnEntryId,
        contextDoing,
        contextTags,
        contextWith,
        emotions,
        energy,
        fieldConfig,
        hasCopiedEntry,
        mood,
        note,
        onClose,
        onSubmit,
        successMessage,
        supportShownForMood,
        title,
    ]);

    const handleNext = useCallback(() => {
        if (isLastStep) {
            handleSave();
        } else {
            haptics.tick();
            goToStep(currentStep + 1);
        }
    }, [currentStep, goToStep, handleSave, isLastStep]);

    const handlePrimaryAction = useCallback(() => {
        if (primaryActionSaves) {
            handleSave();
            return;
        }

        handleNext();
    }, [handleNext, handleSave, primaryActionSaves]);

    const closeWithConfirmation = useCallback(() => {
        // The changes are being saved, so there is nothing to discard.
        if (saveInFlightRef.current || !isDirty()) {
            onClose();
            return;
        }

        alert(
            "Discard changes?",
            "Your unsaved changes will be lost.",
            [
                { text: "Keep editing", style: "cancel" },
                { text: "Discard", style: "destructive", onPress: onClose },
            ]
        );
    }, [alert, isDirty, onClose]);

    const handleBack = useCallback(() => {
        if (isFirstStep || saveInFlightRef.current) {
            haptics.tap();
            closeWithConfirmation();
        } else {
            haptics.tick();
            goToStep(currentStep - 1);
        }
    }, [closeWithConfirmation, currentStep, goToStep, isFirstStep]);

    const handlePageSelected = useCallback(
        (event: PagerViewOnPageSelectedEvent) => {
            if (!visible) return;
            const nextStep = event.nativeEvent.position;
            if (nextStep === currentStep) return;

            haptics.tick();
            setCurrentStep(nextStep);
        },
        [currentStep, visible]
    );

    const handleCopyYesterday = (entry: MoodEntry) => {
        setMood(getInterpretedMoodRating(entry));
        setEmotions(entry.emotions);
        setContextTags(entry.contextTags);
        setContextWith(entry.contextWith ?? []);
        setContextDoing(entry.contextDoing ?? []);
        setEnergy(entry.energy);
        note.setState(entry.note ?? "");
        setBasedOnEntryId(entry.id);
        setHasCopiedEntry(true);
    };

    const handleNoteChange = useCallback(
        (value: string) => {
            note.setState(value);
            if (notesFocusedRef.current) {
                scrollNotesIntoView();
            }
        },
        [note, scrollNotesIntoView]
    );

    const handleCreateEmotion = useCallback(async () => {
        const trimmed = newEmotionName.trim();
        if (!trimmed || isAddingEmotion) return false;

        if (!onCreateEmotion) {
            setNewEmotionError("Emotion list is not available.");
            haptics.reject();
            return false;
        }

        const alreadySelected = emotions.some(
            (emotion) =>
                normalizeEntryPresetKey(emotion.name) === normalizeEntryPresetKey(trimmed)
        );
        if (!alreadySelected && emotions.length >= 3) {
            setNewEmotionError("Remove one selected emotion first.");
            haptics.reject();
            return false;
        }

        setIsAddingEmotion(true);
        setNewEmotionError(null);

        try {
            const result = await onCreateEmotion(trimmed, newEmotionCategory);
            if (!result) {
                setNewEmotionError("Enter an emotion name.");
                return false;
            }

            setEmotions((current) => {
                const exists = current.some(
                    (emotion) =>
                        normalizeEntryPresetKey(emotion.name) ===
                        normalizeEntryPresetKey(result.value.name)
                );
                if (exists || current.length >= 3) return current;
                return [...current, result.value];
            });
            setNewEmotionName("");
            // A new preset is written to storage; an existing one is only selected.
            haptics[result.created ? "commit" : "tick"]();
            return true;
        } catch {
            setNewEmotionError("Could not add emotion.");
            haptics.reject();
            return false;
        } finally {
            setIsAddingEmotion(false);
        }
    }, [
        emotions,
        isAddingEmotion,
        newEmotionCategory,
        newEmotionName,
        onCreateEmotion,
    ]);

    const handleCreateContextTag = useCallback(async () => {
        const trimmed = newContextName.trim();
        if (!trimmed || isAddingContext) return false;

        if (!onCreateContextTag) {
            setNewContextError("Context Tag List is not available.");
            haptics.reject();
            return false;
        }

        setIsAddingContext(true);
        setNewContextError(null);

        try {
            const result = await onCreateContextTag(trimmed);
            if (!result) {
                setNewContextError("Enter a context tag.");
                return false;
            }

            setContextTags((current) => {
                const exists = current.some(
                    (context) =>
                        normalizeEntryPresetKey(context) ===
                        normalizeEntryPresetKey(result.value)
                );
                return exists || isContextFull(current) ? current : [...current, result.value];
            });
            setNewContextName("");
            // A new preset is written to storage; an existing one is only selected.
            haptics[result.created ? "commit" : "tick"]();
            return true;
        } catch {
            setNewContextError("Could not add context tag.");
            haptics.reject();
            return false;
        } finally {
            setIsAddingContext(false);
        }
    }, [isAddingContext, newContextName, onCreateContextTag]);

    const openCreateEmotionModal = useCallback(() => {
        setNewEmotionName("");
        setNewEmotionCategory(getDefaultEmotionCategory(mood));
        setNewEmotionError(null);
        setCreatePresetModal("emotion");
        haptics.tap();
    }, [mood]);

    const openCreateContextModal = useCallback(() => {
        setNewContextName("");
        setNewContextError(null);
        setCreatePresetModal("context");
        haptics.tap();
    }, []);

    const closeCreatePresetModal = useCallback(() => {
        if (isAddingEmotion || isAddingContext) return;
        Keyboard.dismiss();
        setCreatePresetModal(null);
        setNewEmotionError(null);
        setNewContextError(null);
    }, [isAddingContext, isAddingEmotion]);

    const handleRequestClose = useCallback(() => {
        const backAction = resolveMoodEntryBackAction({
            isSaving,
            isPresetModalOpen: createPresetModal !== null,
            isNotesKeyboardActive,
            isFirstStep,
        });

        switch (backAction) {
            case "closePreset":
                closeCreatePresetModal();
                return;
            case "dismissKeyboard":
                Keyboard.dismiss();
                setIsNotesFocused(false);
                notesFocusedRef.current = false;
                clearScheduledNotesScrolls();
                return;
            case "previousStep":
            case "closeEntry":
                handleBack();
                return;
        }
    }, [
        clearScheduledNotesScrolls,
        closeCreatePresetModal,
        createPresetModal,
        handleBack,
        isFirstStep,
        isNotesKeyboardActive,
        isSaving,
    ]);

    const submitCreatePresetModal = useCallback(async () => {
        const didCreate =
            createPresetModal === "emotion"
                ? await handleCreateEmotion()
                : createPresetModal === "context"
                ? await handleCreateContextTag()
                : false;

        if (didCreate) {
            Keyboard.dismiss();
            setCreatePresetModal(null);
        }
    }, [createPresetModal, handleCreateContextTag, handleCreateEmotion]);

    // ── Step content renderers
    const renderMoodStep = () => <WeatherMoodGrid selected={mood} onPress={unlessSaving(setMood)} />;

    const renderAddPresetButton = ({
        onPress,
        color,
        textColor,
        label,
    }: {
        onPress: () => void;
        color: string;
        textColor: string;
        label: string;
    }) => (
        <Pressable
            onPress={onPress}
            className="items-center justify-center rounded-xl"
            style={{
                width: 48,
                height: 48,
                backgroundColor: color,
            }}
            accessibilityRole="button"
            accessibilityLabel={label}
        >
            <Ionicons name="add" size={18} color={textColor} />
        </Pressable>
    );



    const addEmotionAction = onCreateEmotion
        ? renderAddPresetButton({
              onPress: unlessSaving(openCreateEmotionModal),
              color: get("primaryBg"),
              textColor: get("primary"),
              label: "Add new emotion",
          })
        : undefined;

    const renderEmotionsStep = () => (
        <View>
            {singlePage && (
                <SectionLabel
                    label="Emotions"
                    isDark={isDark}
                    action={addEmotionAction}
                />
            )}
            <EmotionPicker
                options={emotionOptions}
                selected={emotions}
                onChange={unlessSaving(setEmotions)}
                maxSelections={3}
                action={singlePage ? undefined : addEmotionAction}
            />
        </View>
    );

    const getContextTagColors = (isSelected: boolean) => {
        if (isSelected) {
            return {
                bg: isDark ? colors.dusk.bgSelected.dark : colors.dusk.bgSelected.light,
                border: undefined,
                text: isDark
                    ? colors.neutral.textSelected.dark
                    : colors.neutral.textSelected.light,
            };
        }

        return {
            bg: isDark ? colors.dusk.bg.dark : colors.dusk.bg.light,
            border: isDark ? colors.dusk.border.dark : colors.dusk.border.light,
            text: isDark ? colors.dusk.text.dark : colors.dusk.text.light,
        };
    };

    const tellContextIsFull = () => {
        haptics.reject();
        alert(CONTEXT_LIMIT_TITLE, CONTEXT_LIMIT_MESSAGE);
    };

    const renderContextChips = (
        label: string,
        options: string[],
        chosen: string[],
        saved: string[] | undefined,
        setChosen: React.Dispatch<React.SetStateAction<string[]>>,
        action?: React.ReactNode,
    ) => {
        // Answers on the entry show even if settings no longer offer them, so they can be removed.
        const words = [...new Set([...options, ...(saved ?? []), ...chosen])];
        if (words.length === 0 && !action) return null;

        return (
            <View className="mb-2">
                <SectionLabel
                    label={label}
                    isDark={isDark}
                    badge={chosen.length > 0 ? `${chosen.length} selected` : undefined}
                    action={action}
                />
                {isContextFull(chosen) && (
                    <Text
                        accessibilityLiveRegion="polite"
                        className="mb-2"
                        style={[typography.bodySm, { color: get("textMuted") }]}
                    >
                        {CONTEXT_LIMIT_MESSAGE}
                    </Text>
                )}
                <View className="flex-row flex-wrap gap-2">
                    {words.map((word) => {
                        const isSelected = chosen.includes(word);
                        const chipColors = getContextTagColors(isSelected);
                        return (
                            <ContextTagChip
                                key={word}
                                label={word}
                                isSelected={isSelected}
                                bgColor={chipColors.bg}
                                borderColor={chipColors.border ?? chipColors.bg}
                                textColor={chipColors.text}
                                onPress={unlessSaving(() => {
                                    if (!isSelected && isContextFull(chosen)) {
                                        tellContextIsFull();
                                        return;
                                    }
                                    haptics.tick();
                                    setChosen((previous) => {
                                        if (previous.includes(word)) return previous.filter((item) => item !== word);
                                        return isContextFull(previous) ? previous : [...previous, word];
                                    });
                                })}
                            />
                        );
                    })}
                </View>
            </View>
        );
    };

    const addContextAction = onCreateContextTag
        ? renderAddPresetButton({
              onPress: unlessSaving(() => (isContextFull(contextTags) ? tellContextIsFull() : openCreateContextModal())),
              color: isDark ? colors.dusk.bgSelected.dark : colors.dusk.bgSelected.light,
              textColor: isDark
                  ? colors.neutral.textSelected.dark
                  : colors.neutral.textSelected.light,
              label: "Add new context tag",
          })
        : undefined;

    const renderContextSection = () => (
        <>
            {renderContextChips(
                "Context Tags", contextOptions, contextTags, initialDraft.contextTags, setContextTags, addContextAction,
            )}
            {renderContextChips(
                "With", contextWithOptions, contextWith, initialDraft.contextWith, setContextWith,
            )}
            {renderContextChips(
                "Doing", contextDoingOptions, contextDoing, initialDraft.contextDoing, setContextDoing,
            )}
        </>
    );

    const renderDetailsStep = () => {
        const showContextInDetails = fieldConfig.context;
        return (
            <View>
                {/* Context Tags */}
                {showContextInDetails && renderContextSection()}

                {/* Energy */}
                {fieldConfig.energy && (
                    <>
                        {showContextInDetails && <Separator isDark={isDark} />}
                        <View>
                            <SectionLabel
                                label="Energy"
                                isDark={isDark}
                                badge={
                                    energy !== null ? `${energy}/10` : undefined
                                }
                            />
                            <EnergySlider value={energy} onChange={unlessSaving(setEnergy)} />
                        </View>
                    </>
                )}

                {/* Notes */}
                {fieldConfig.notes && (
                    <>
                        {(showContextInDetails || fieldConfig.energy) && (
                            <Separator isDark={isDark} />
                        )}
                        <View
                            onLayout={(event) => {
                                notesContainerYRef.current = event.nativeEvent.layout.y;
                            }}
                        >
                            {!isNotesKeyboardActive && (
                                <NotesLabel note={note} isDark={isDark} />
                            )}
                            <NotesInput
                                note={note}
                                editable={!isSaving}
                                onChangeText={unlessSaving(handleNoteChange)}
                                placeholder={notesPlaceholder}
                                placeholderTextColor={get("textMuted")}
                                onFocus={() => {
                                    notesFocusedRef.current = true;
                                    setIsNotesFocused(true);
                                    scheduleScrollNotesIntoView();
                                }}
                                onBlur={() => {
                                    notesFocusedRef.current = false;
                                    setIsNotesFocused(false);
                                    clearScheduledNotesScrolls();
                                }}
                                style={{
                                    minHeight: 100,
                                    textAlignVertical: "top",
                                    backgroundColor: isDark
                                        ? colors.surface.dark
                                        : "rgba(249, 245, 237, 0.8)",
                                    borderWidth: 1,
                                    borderColor: isDark
                                        ? colors.border.dark
                                        : "rgba(229, 217, 191, 0.6)",
                                    borderRadius: 14,
                                    padding: 14,
                                    color: get("text"),
                                    fontSize: 14,
                                    lineHeight: 21,
                                    fontFamily: undefined,
                                }}
                                cursorColor={get("primary")}
                                selectionColor={isDark ? "rgba(166, 227, 155, 0.32)" : "rgba(91, 138, 91, 0.24)"}
                                accessibilityLabel="Notes input"
                                accessibilityHint={notesPlaceholder}
                            />
                        </View>
                    </>
                )}

            </View>
        );
    };

    const renderStepContent = (stepId: MoodEntryStepId) => {
        switch (stepId) {
            case "mood":
                return renderMoodStep();
            case "emotions":
                return renderEmotionsStep();
            case "details":
                return renderDetailsStep();
        }
    };

    const renderSinglePage = () => {
        const hasEmotions = steps.includes("emotions");
        const hasDetails = steps.includes("details");
        return (
            <ScrollView
                ref={scrollViewRef}
                className="px-5 pt-5"
                contentContainerStyle={{ paddingBottom: scrollBottomPadding }}
                showsVerticalScrollIndicator={false}
                keyboardShouldPersistTaps="handled"
                keyboardDismissMode={Platform.OS === "ios" ? "interactive" : "on-drag"}
            >
                {hasEmotions && renderEmotionsStep()}
                {hasEmotions && hasDetails && <Separator isDark={isDark} />}
                {hasDetails && (
                    <View
                        onLayout={(event) => {
                            detailsOffsetYRef.current = event.nativeEvent.layout.y;
                        }}
                    >
                        {renderDetailsStep()}
                    </View>
                )}
            </ScrollView>
        );
    };

    const renderStepPage = (stepId: MoodEntryStepId) => (
        <View key={stepId} style={{ flex: 1 }}>
            <ScrollView
                ref={stepId === "details" ? scrollViewRef : undefined}
                className="px-5 pt-1"
                contentContainerStyle={{ paddingBottom: scrollBottomPadding }}
                showsVerticalScrollIndicator={false}
                keyboardShouldPersistTaps="handled"
                keyboardDismissMode={Platform.OS === "ios" ? "interactive" : "on-drag"}
            >
                {renderStepContent(stepId)}
            </ScrollView>
        </View>
    );

    // ── Moodinator color for save button
    const moodData = getMoodRatingDisplay(mood, isDark);
    const saveBgColor = isSaving
        ? isDark
            ? "#3D5A3D"
            : colors.primaryMuted.light
        : get("primary");
    const saveContentColor = isSaving && isDark
        ? colors.textInverse.dark
        : get("onPrimary");
    // Keyboard-aware sheet sizing. Transparent modals do not reliably receive
    // Android's usual adjustResize behavior, so lift and shrink the sheet
    // ourselves on both platforms when the keyboard is visible. Android reports
    // the keyboard height above the navigation bar, but this edge-to-edge
    // modal extends below it, so the sheet must also clear the bottom inset.
    const keyboardOffset = Math.min(
        keyboardHeight > 0 && Platform.OS === "android"
            ? keyboardHeight + insets.bottom
            : keyboardHeight,
        Math.max(windowHeight - 1, 0)
    );
    const availableHeight = Math.max(0, windowHeight - keyboardOffset);
    const scrollBottomPadding = isNotesKeyboardActive ? 12 : 28;
    const sheetHeight = Math.min(
        Math.round(windowHeight * 0.92),
        Math.max(
            1,
            Math.round(availableHeight - Math.max(24, insets.top))
        )
    );

    // Close and Cancel stay outside, so a slow save can always be left.
    const lockWhileSaving = {
        testID: "entry-lockable",
        pointerEvents: isSaving ? "none" : "auto",
        accessibilityElementsHidden: isSaving,
        importantForAccessibility: isSaving ? "no-hide-descendants" : "auto",
    } as const;

    return (
        <PrivateModal
            visible={visible}
            transparent
            animationType="slide"
            onRequestClose={alertBack ?? handleRequestClose}
            accessibilityViewIsModal
            accessibilityLabel={`${title} form`}
        >
            <View
                className="flex-1 justify-end"
                accessibilityElementsHidden={hasAlert}
                importantForAccessibility={hasAlert ? "no-hide-descendants" : "auto"}
                style={{ backgroundColor: colors.overlay }}
            >
                <View
                    testID="entry-sheet"
                    className="rounded-t-3xl"
                    style={{
                        backgroundColor: get("background"),
                        height: sheetHeight,
                        marginBottom: keyboardOffset,
                    }}
                >
                    {!isNotesKeyboardActive && (
                        <>
                            {/* ── Header ─────────────────────────────────── */}
                            <View
                                style={{
                                    borderBottomWidth: singlePage ? 1 : 0,
                                    borderBottomColor: isDark
                                        ? colors.border.dark
                                        : "rgba(229, 217, 191, 0.5)",
                                }}
                            >
                                {/* Drag handle */}
                                <View className="items-center pt-[4px] pb-1">
                                    <View
                                        style={{
                                            width: 36,
                                            height: 4,
                                            borderRadius: 2,
                                            backgroundColor: isDark
                                                ? colors.border.dark
                                                : "rgba(180, 160, 130, 0.4)",
                                        }}
                                    />
                                </View>

                                <View className="flex-row items-center gap-3 px-4">
                                    <Text
                                        className="flex-1 text-lg font-bold"
                                        style={{ color: get("text") }}
                                        accessibilityRole="header"
                                    >
                                        {title}
                                    </Text>
                                    {!singlePage && (
                                        <StepDots
                                            total={steps.length}
                                            current={currentStep}
                                            isDark={isDark}
                                        />
                                    )}
                                    <Pressable
                                        onPress={closeWithConfirmation}
                                        className="h-[48px] w-[48px] items-center justify-center rounded-full"
                                        accessibilityRole="button"
                                        accessibilityLabel={`Close ${title}`}
                                    >
                                        <Ionicons name="close" size={24} color={get("textMuted")} />
                                    </Pressable>
                                </View>

                                {singlePage ? (
                                    <View {...lockWhileSaving} className="px-4 pb-3">
                                        <View className="flex-row items-start gap-3">
                                            <Ionicons
                                                name={getMoodWeatherIcon(mood)}
                                                size={36}
                                                color={getMoodWeatherColor(mood, isDark)}
                                                style={{ marginTop: 4 }}
                                            />
                                            <View className="flex-1">
                                                <Text style={[typography.titleMd, { color: get("text"), fontSize: 22, lineHeight: 26 }]}>
                                                    {moodData.label}{" "}
                                                    <Text style={{ color: get("textSubtle") }}>{mood}</Text>
                                                </Text>
                                                <Text style={[typography.bodySm, { color: get("textSubtle") }]}>
                                                    Add detail if you like, then tap Done.
                                                </Text>
                                                <View className="items-start -ml-2">
                                                    <SameAsYesterdayButton onCopy={unlessSaving(handleCopyYesterday)} disabled={isSaving} excludeEntryId={currentEntryId} formVersion={formVersionRef} />
                                                </View>
                                            </View>
                                        </View>
                                    </View>
                                ) : (
                                    <View {...lockWhileSaving}>
                                    <View className="px-4 pb-3">
                                        <MoodAdjustRow
                                            mood={mood}
                                            onAdjust={unlessSaving(setMood)}
                                            isDark={isDark}
                                        />
                                    </View>

                                    <View className="flex-row items-center gap-3 px-4">
                                        <Animated.Text
                                            accessibilityRole="header"
                                            style={{
                                                ...typography.bodyMd,
                                                fontFamily: fontFamilies.bodyMedium,
                                                fontSize: 18,
                                                lineHeight: 24,
                                                flex: 1,
                                                fontWeight: "700",
                                                color: get("text"),
                                            }}
                                        >
                                            {currentStepTitle}
                                        </Animated.Text>
                                        {/* The text button's padding sits in the gutter so its text lines up with the margin. */}
                                        <View className="-mr-2">
                                            <SameAsYesterdayButton onCopy={unlessSaving(handleCopyYesterday)} disabled={isSaving} excludeEntryId={currentEntryId} formVersion={formVersionRef} />
                                        </View>
                                    </View>
                                    </View>
                                )}
                            </View>
                        </>
                    )}

                    {/* ── Step content ────────────────────────────────────── */}
                    <View {...lockWhileSaving} style={{ flex: 1 }}>
                    {singlePage ? renderSinglePage() : (
                    <PagerView
                        ref={pagerRef}
                        style={{ flex: 1 }}
                        initialPage={currentStep}
                        scrollEnabled={!isSaving && !isNotesKeyboardActive}
                        onPageSelected={handlePageSelected}
                        offscreenPageLimit={1}
                    >
                        {steps.map(renderStepPage)}
                    </PagerView>
                    )}
                    </View>

                        <View
                            style={{
                                borderTopWidth: 1,
                                borderTopColor: isDark
                                    ? colors.border.dark
                                    : "rgba(229, 217, 191, 0.5)",
                                backgroundColor: isDark
                                    ? colors.background.dark
                                    : "rgba(250, 248, 244, 0.97)",
                                paddingHorizontal: 20,
                                paddingTop: 12,
                                paddingBottom: 20 + (keyboardOffset > 0 ? 0 : insets.bottom),
                            }}
                        >
                            {/* ── Footer ─────────────────────────────────── */}
                        {/* Primary row */}
                        <View className="flex-row gap-3">
                            {/* Back / Cancel */}
                            {!singlePage && (
                            <Animated.View style={backBtnAnimatedStyle}>
                                <Pressable
                                    onPress={handleBack}
                                    onPressIn={() => {
                                        backBtnScale.value = withSpring(0.96, { damping: 20, stiffness: 500 });
                                    }}
                                    onPressOut={() => {
                                        backBtnScale.value = withSpring(1, { damping: 14, stiffness: 350 });
                                    }}
                                    className="rounded-2xl py-4 items-center flex-row justify-center gap-1.5"
                                    style={{
                                        backgroundColor: isDark
                                            ? colors.surface.dark
                                            : "rgba(245, 241, 232, 0.9)",
                                        borderWidth: 1,
                                        borderColor: isDark
                                            ? colors.border.dark
                                            : "rgba(229, 217, 191, 0.6)",
                                    }}
                                    accessibilityRole="button"
                                    accessibilityLabel={isSaving ? "Close" : isFirstStep ? "Cancel" : "Go back"}
                                >
                                    {!isFirstStep && !isSaving && (
                                        <Ionicons
                                            name="chevron-back"
                                            size={14}
                                            color={get("textMuted")}
                                        />
                                    )}
                                    <Text
                                        style={{
                                            fontSize: 15,
                                            fontWeight: "600",
                                            color: get("textMuted"),
                                        }}
                                    >
                                        {isSaving ? "Close" : isFirstStep ? "Cancel" : "Back"}
                                    </Text>
                                </Pressable>
                            </Animated.View>
                            )}

                            {/* Next / Save */}
                            <Animated.View style={nextBtnAnimatedStyle}>
                                <Pressable
                                    onPress={handlePrimaryAction}
                                    onPressIn={() => {
                                        if (!isSaving) nextBtnScale.value = withSpring(0.96, { damping: 20, stiffness: 500 });
                                    }}
                                    onPressOut={() => {
                                        nextBtnScale.value = withSpring(1, { damping: 14, stiffness: 350 });
                                    }}
                                    disabled={isSaving}
                                    className="rounded-2xl py-4 items-center flex-row justify-center gap-1.5"
                                    style={{
                                        backgroundColor: saveBgColor,
                                        shadowColor: isDark
                                            ? "#000"
                                            : moodData.textHex,
                                        shadowOffset: { width: 0, height: 4 },
                                        shadowOpacity: isDark ? 0.3 : 0.22,
                                        shadowRadius: 10,
                                        elevation: 5,
                                    }}
                                    accessibilityRole="button"
                                    accessibilityLabel={
                                        isSaving
                                            ? "Saving"
                                            : singlePage
                                            ? "Done"
                                            : primaryActionSaves
                                            ? "Save entry"
                                            : "Next step"
                                    }
                                    accessibilityState={{ disabled: isSaving }}
                                    accessibilityHint={
                                        primaryActionSaves ? BUTTON_HINTS.save : "Proceed to next step"
                                    }
                                >
                                    <Text
                                        style={{
                                            fontSize: 15,
                                            fontWeight: "700",
                                            color: saveContentColor,
                                        }}
                                    >
                                        {isSaving
                                            ? "Saving…"
                                            : singlePage
                                            ? "Done"
                                            : primaryActionSaves
                                            ? "Save Entry"
                                            : "Next"}
                                    </Text>
                                    {!isSaving && !primaryActionSaves && (
                                        <Ionicons
                                            name="chevron-forward"
                                            size={14}
                                            color={saveContentColor}
                                        />
                                    )}
                                    {!isSaving && primaryActionSaves && !singlePage && (
                                        <Ionicons
                                            name="checkmark"
                                            size={15}
                                            color={saveContentColor}
                                        />
                                    )}
                                    {isSaving && (
                                        <Ionicons
                                            name="hourglass"
                                            size={14}
                                            color={saveContentColor}
                                        />
                                    )}
                                </Pressable>
                            </Animated.View>
                        </View>

                        </View>
                </View>
                <CreatePresetModal
                    kind={createPresetModal}
                    name={
                        createPresetModal === "emotion"
                            ? newEmotionName
                            : newContextName
                    }
                    error={
                        createPresetModal === "emotion"
                            ? newEmotionError
                            : newContextError
                    }
                    isSubmitting={
                        createPresetModal === "emotion"
                            ? isAddingEmotion
                            : isAddingContext
                    }
                    category={newEmotionCategory}
                    isDark={isDark}
                    onChangeName={(text) => {
                        if (createPresetModal === "emotion") {
                            setNewEmotionName(text);
                            if (newEmotionError) setNewEmotionError(null);
                        } else {
                            setNewContextName(text);
                            if (newContextError) setNewContextError(null);
                        }
                    }}
                    onChangeCategory={setNewEmotionCategory}
                    onClose={closeCreatePresetModal}
                    onSubmit={() => {
                        void submitCreatePresetModal();
                    }}
                />
            </View>
            {alertView}
        </PrivateModal>
    );
};

// ─── Public modal variants ─────────────────────────────────────────────────
type MoodEntryModalSharedProps = {
    visible: boolean;
    initialMood: number;
    emotionOptions: Emotion[];
    contextOptions: string[];
    contextWithOptions?: string[];
    contextDoingOptions?: string[];
    onClose: () => void;
    onSubmit: (values: MoodEntryFormValues) => Promise<void> | void;
    initialValues?: Partial<MoodEntryFormValues>;
    currentEntryId?: number;
    onCreateEmotion?: CreateEmotionOption;
    onCreateContextTag?: CreateContextOption;
};

type MoodEntryModalVariantProps = MoodEntryModalSharedProps & {
    fieldConfig: MoodEntryFieldConfig;
};

export type QuickEntryDetailModalProps = MoodEntryModalVariantProps;
export type DetailedMoodEntryModalProps = MoodEntryModalVariantProps;
export type EditMoodEntryModalProps = MoodEntryModalVariantProps;

/**
 * Optional detail for a mood that one tap on the picker chose. It follows the
 * quick-entry field settings and saves the entry on Done; Close saves nothing.
 */
export const QuickEntryDetailModal: React.FC<QuickEntryDetailModalProps> = (
    props
) => (
    <BaseMoodEntryModal
        {...props}
        title="Add detail"
        showMoodSelector={false}
        // One tap already offered support for a severe rating before this sheet.
        supportShownForMood={props.initialMood}
        singlePage
    />
);

export const DetailedMoodEntryModal: React.FC<DetailedMoodEntryModalProps> = (
    props
) => <BaseMoodEntryModal {...props} title="Detailed Entry" showMoodSelector={false} />;

export const EditMoodEntryModal: React.FC<EditMoodEntryModalProps> = (
    props
) => <BaseMoodEntryModal {...props} title="Edit Entry" showMoodSelector={true} />;
