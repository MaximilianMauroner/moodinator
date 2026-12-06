import React, { useEffect, useImperativeHandle, useMemo, useRef, useState } from "react";
import {
    Pressable,
    ScrollView,
    StyleSheet,
    Text,
    View,
    type AccessibilityActionEvent,
    type NativeScrollEvent,
    type NativeSyntheticEvent,
} from "react-native";
import Animated, { useAnimatedStyle, withTiming } from "react-native-reanimated";
import { getThemedColor, useThemeColors } from "@/constants/colors";
import { typography } from "@/constants/typography";
import { useReducedMotion } from "@/hooks/useReducedMotion";
import { haptics } from "@/lib/haptics";
import { CONTEXT_LINES, contextPhrase, type ContextLine } from "../../../domain/contextPhrases";

export type ContextValues = Record<ContextLine, string | null>;

export type ContextSentenceLinesHandle = {
    /**
     * Spins each named line to its value, top line first, like slot reels
     * stopping one after another. Each value reaches onChange as its line
     * lands. Values a line does not offer are ignored.
     */
    spinTo: (values: Partial<Record<ContextLine, string>>) => void;
};

export type ContextSentenceLinesProps = {
    options: Record<ContextLine, readonly string[]>;
    /** One tag per line, or null when the line is not set. */
    values: ContextValues;
    /** A null value clears the line: tap its chosen word, or decrement past the first word. */
    onChange: (line: ContextLine, value: string | null) => void;
    /** The words a tag stands for in its line. Defaults to the built-in phrases. */
    phrase?: (line: ContextLine, tag: string) => string;
    ref?: React.Ref<ContextSentenceLinesHandle>;
};

const LINE_COPY: Record<ContextLine, { lead: string; label: string }> = {
    at: { lead: "I'm", label: "Where you are" },
    with: { lead: "with", label: "Who you are with" },
    doing: { lead: "and", label: "What you are doing" },
};

// Spin timings from the approved mock, in ms. Line n runs to its last word
// at n * OVERSHOOT_STEP, turns back to the target at LAND + n * LINE_STEP and
// reports the value at COMMIT + n * LINE_STEP.
const SPIN_OVERSHOOT_STEP = 120;
const SPIN_LAND = 430;
const SPIN_COMMIT = 1100;
const SPIN_LINE_STEP = 280;
/** A release with no fling still lands; this is how long to wait for one. */
const LAND_WITHOUT_FLING = 120;

const WORD_GAP = 16;
const REST_OPACITY = 0.28;
const REST_SCALE = 0.72;
/** Share of the line after which the following words fade out. */
const FADE_FROM = 0.6;
const WORD_FADE = { duration: 200 };

const WORD_FONT = {
    fontFamily: typography.titleMd.fontFamily,
    fontSize: 27,
    lineHeight: 34,
};
const LEAD_FONT = {
    fontFamily: typography.titleMd.fontFamily,
    fontSize: 17,
    lineHeight: 22,
};

const ADJUST_ACTIONS = [{ name: "increment" }, { name: "decrement" }] as const;

/**
 * Context as a sentence: "I'm [at home] / with [my partner] / and [doing
 * chores]". Each line is a horizontal reel of words that snaps the chosen
 * word to the start of the line.
 */
export function ContextSentenceLines({
    options,
    values,
    onChange,
    phrase = contextPhrase,
    ref,
}: ContextSentenceLinesProps) {
    const { isDark } = useThemeColors();
    const lines = useRef<Partial<Record<ContextLine, LineHandle | null>>>({});

    useImperativeHandle(
        ref,
        () => ({
            spinTo(target) {
                CONTEXT_LINES.forEach((line, order) => {
                    const value = target[line];
                    if (value != null) lines.current[line]?.spinTo(value, order);
                });
            },
        }),
        []
    );

    return (
        <View style={{ borderTopWidth: 1, borderColor: getThemedColor("borderSubtle", isDark) }}>
            {CONTEXT_LINES.map((line) => (
                <SentenceLine
                    key={line}
                    ref={(handle) => {
                        lines.current[line] = handle;
                    }}
                    line={line}
                    options={options[line]}
                    value={values[line]}
                    phrase={phrase}
                    onChange={onChange}
                />
            ))}
        </View>
    );
}

type LineHandle = { spinTo: (value: string, order: number) => void };

type LineProps = {
    line: ContextLine;
    options: readonly string[];
    value: string | null;
    phrase: (line: ContextLine, tag: string) => string;
    onChange: (line: ContextLine, value: string | null) => void;
    ref?: React.Ref<LineHandle>;
};

function SentenceLine({ line, options, value, phrase, onChange, ref }: LineProps) {
    const { isDark } = useThemeColors();
    const reducedMotion = useReducedMotion();

    // A saved tag that settings no longer offer still shows, first.
    const words = useMemo(
        () => (value != null && !options.includes(value) ? [value, ...options] : [...options]),
        [options, value]
    );
    const valueIndex = value == null ? -1 : words.indexOf(value);

    const scroller = useRef<ScrollView>(null);
    const [viewport, setViewport] = useState(0);
    // A Map, so a custom tag such as "constructor" cannot read an inherited property.
    const [boxes, setBoxes] = useState<ReadonlyMap<string, { x: number; width: number }>>(() => new Map());
    const offsets = useMemo(
        () => (viewport > 0 && words.every((word) => boxes.has(word)) ? words.map((word) => boxes.get(word)!.x) : null),
        [viewport, words, boxes]
    );

    // While the reel moves, the word under the start of the line; null at rest.
    const [rolling, setRolling] = useState<number | null>(null);
    // Bumped after every landing, so the reel re-syncs even if the parent
    // keeps its old value.
    const [landings, setLandings] = useState(0);
    const mode = useRef<"idle" | "user" | "spin">("idle");
    const scrollX = useRef(0);
    const spinTimers = useRef<ReturnType<typeof setTimeout>[]>([]);
    const landTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
    const placed = useRef(false);

    // Timers and native events fire after renders; they read current values.
    const latest = useRef({ words, value, offsets, reducedMotion, onChange: (_: string | null) => {} });
    useEffect(() => {
        latest.current = {
            words,
            value,
            offsets,
            reducedMotion,
            onChange: (next: string | null) => onChange(line, next),
        };
    });

    const stopSpin = () => {
        spinTimers.current.forEach(clearTimeout);
        spinTimers.current = [];
    };
    useEffect(
        () => () => {
            stopSpin();
            clearTimeout(landTimer.current);
        },
        []
    );

    // Every landing: a drag, a spin, a tap or an accessibility step. It ends
    // any running spin or pending drag landing, so the reel shows the new
    // value instead of a stale rolling word.
    const choose = (word: string | null) => {
        stopSpin();
        clearTimeout(landTimer.current);
        mode.current = "idle";
        setRolling(null);
        setLandings((count) => count + 1);
        if (word === latest.current.value) return;
        haptics.tick();
        latest.current.onChange(word);
    };

    const nearestIndex = (x: number) => {
        const marks = latest.current.offsets;
        if (!marks) return 0;
        let best = 0;
        marks.forEach((mark, index) => {
            if (Math.abs(mark - x) < Math.abs(marks[best] - x)) best = index;
        });
        return best;
    };

    useEffect(() => {
        if (!offsets || mode.current !== "idle") return;
        const x = offsets[Math.max(valueIndex, 0)];
        if (placed.current && Math.abs(scrollX.current - x) < 0.5) return;
        scroller.current?.scrollTo({ x, animated: placed.current && !reducedMotion });
        placed.current = true;
    }, [offsets, valueIndex, reducedMotion, landings]);

    useImperativeHandle(
        ref,
        () => ({
            spinTo(target, order) {
                const { words: current, offsets: marks } = latest.current;
                const index = current.indexOf(target);
                if (index < 0) return;
                stopSpin();
                if (!marks || latest.current.reducedMotion) {
                    choose(target);
                    return;
                }
                mode.current = "spin";
                const after = (ms: number, run: () => void) =>
                    spinTimers.current.push(setTimeout(run, ms));
                after(order * SPIN_OVERSHOOT_STEP, () =>
                    scroller.current?.scrollTo({ x: marks[marks.length - 1], animated: true })
                );
                after(SPIN_LAND + order * SPIN_LINE_STEP, () =>
                    scroller.current?.scrollTo({ x: marks[index], animated: true })
                );
                after(SPIN_COMMIT + order * SPIN_LINE_STEP, () => choose(target));
            },
        })
    );

    const onScroll = (event: NativeSyntheticEvent<NativeScrollEvent>) => {
        scrollX.current = event.nativeEvent.contentOffset.x;
        if (mode.current === "idle") return;
        const index = nearestIndex(scrollX.current);
        setRolling((current) => (current === index ? current : index));
    };

    const onDragStart = () => {
        stopSpin();
        clearTimeout(landTimer.current);
        mode.current = "user";
        setRolling(nearestIndex(scrollX.current));
    };

    // Only a user's drag lands here; a spin lands on its own timer.
    const landOnNearest = () => {
        if (mode.current !== "user") return;
        clearTimeout(landTimer.current);
        choose(latest.current.words[nearestIndex(scrollX.current)]);
    };

    const onAdjust = (event: AccessibilityActionEvent) => {
        const step = { increment: 1, decrement: -1 }[event.nativeEvent.actionName] ?? 0;
        if (!step) return;
        // Unset sits before the first word.
        const next = Math.max(-1, Math.min(words.length - 1, valueIndex + step));
        // Even at either end, a step ends a running spin.
        choose(next < 0 ? null : words[next]);
    };

    if (words.length === 0) return null;

    const engaged = rolling !== null || valueIndex >= 0;
    const activeIndex = engaged ? rolling ?? valueIndex : -1;
    const startX = offsets?.[Math.max(activeIndex, 0)] ?? 0;
    const lastWidth = boxes.get(words[words.length - 1])?.width ?? 0;
    const muted = getThemedColor("textMuted", isDark);
    const text = getThemedColor("text", isDark);
    const underline = `${getThemedColor("primary", isDark)}B3`;
    const copy = LINE_COPY[line];

    const edgeFade = (word: string) => {
        const box = boxes.get(word);
        if (!box || viewport === 0) return 1;
        const centre = box.x + box.width / 2 - startX;
        return Math.max(0, Math.min(1, 1 - (centre - FADE_FROM * viewport) / ((1 - FADE_FROM) * viewport)));
    };

    return (
        <View
            testID={`context-line-${line}`}
            accessible
            accessibilityRole="adjustable"
            accessibilityLabel={copy.label}
            accessibilityValue={{ text: value != null ? phrase(line, value) : "Not set" }}
            accessibilityActions={ADJUST_ACTIONS}
            onAccessibilityAction={onAdjust}
            style={{
                flexDirection: "row",
                alignItems: "center",
                gap: 12,
                paddingVertical: 14,
                borderBottomWidth: 1,
                borderColor: getThemedColor("borderSubtle", isDark),
            }}
        >
            <Text
                maxFontSizeMultiplier={1.2}
                style={[LEAD_FONT, { minWidth: 40, textAlign: "right", color: muted }]}
            >
                {copy.lead}
            </Text>
            {/* A plain native ScrollView keeps horizontal drags from reaching a
                parent PagerView, at the ends too: Android's ViewPager2 waits
                for twice the touch slop, and iOS gives a nested scroll view
                the pan. The extra trailing point keeps a one-word line
                scrollable, so it still takes the drag. */}
            <ScrollView
                ref={scroller}
                horizontal
                style={{ flex: 1 }}
                contentContainerStyle={{
                    alignItems: "center",
                    gap: WORD_GAP,
                    paddingRight: Math.max(0, viewport - lastWidth) + 1,
                }}
                onLayout={(event) => setViewport(event.nativeEvent.layout.width)}
                snapToOffsets={offsets ?? undefined}
                snapToEnd={false}
                decelerationRate="fast"
                showsHorizontalScrollIndicator={false}
                alwaysBounceHorizontal
                overScrollMode="never"
                scrollEventThrottle={16}
                onScroll={onScroll}
                onScrollBeginDrag={onDragStart}
                onScrollEndDrag={() => {
                    clearTimeout(landTimer.current);
                    landTimer.current = setTimeout(landOnNearest, LAND_WITHOUT_FLING);
                }}
                onMomentumScrollBegin={() => clearTimeout(landTimer.current)}
                onMomentumScrollEnd={landOnNearest}
            >
                {words.map((word, index) => (
                    <ReelWord
                        key={word}
                        testID={`context-word-${line}-${word}`}
                        text={phrase(line, word)}
                        active={index === activeIndex}
                        restOpacity={REST_OPACITY * edgeFade(word)}
                        reducedMotion={reducedMotion}
                        color={text}
                        underline={underline}
                        onLayout={(x, width) =>
                            setBoxes((current) => {
                                const known = current.get(word);
                                return known?.x === x && known?.width === width
                                    ? current
                                    : new Map(current).set(word, { x, width });
                            })
                        }
                        // Only a still reel clears: during a spin the chosen
                        // word may not be the one shown, so a tap picks it.
                        onPress={() =>
                            choose(index === valueIndex && mode.current === "idle" ? null : word)
                        }
                    />
                ))}
            </ScrollView>
        </View>
    );
}

function ReelWord({
    testID,
    text,
    active,
    restOpacity,
    reducedMotion,
    color,
    underline,
    onLayout,
    onPress,
}: {
    testID: string;
    text: string;
    active: boolean;
    restOpacity: number;
    reducedMotion: boolean;
    color: string;
    underline: string;
    onLayout: (x: number, width: number) => void;
    onPress: () => void;
}) {
    const fade = useAnimatedStyle(() => {
        const opacity = active ? 1 : restOpacity;
        const scale = active ? 1 : REST_SCALE;
        return {
            opacity: reducedMotion ? opacity : withTiming(opacity, WORD_FADE),
            transform: [{ scale: reducedMotion ? scale : withTiming(scale, WORD_FADE) }],
        };
    });

    return (
        <Pressable
            testID={testID}
            onPress={onPress}
            onLayout={(event) => onLayout(event.nativeEvent.layout.x, event.nativeEvent.layout.width)}
            accessible={false}
            importantForAccessibility="no"
            style={{ paddingTop: 2, paddingBottom: 8 }}
        >
            <Animated.View style={[{ transformOrigin: "left center" }, fade]}>
                {/* The bold copy sets the width, so a word does not resize, and
                    the snap points do not move, when it becomes the choice. */}
                <Text maxFontSizeMultiplier={1.2} style={[WORD_FONT, { fontWeight: "600", opacity: 0 }]}>
                    {text}
                </Text>
                <Text
                    maxFontSizeMultiplier={1.2}
                    style={[
                        WORD_FONT,
                        StyleSheet.absoluteFill,
                        { fontWeight: active ? "600" : "400", color },
                    ]}
                >
                    {text}
                </Text>
                {active ? (
                    <View
                        style={{
                            position: "absolute",
                            left: 0,
                            right: 0,
                            bottom: -5,
                            height: 2,
                            borderRadius: 1,
                            backgroundColor: underline,
                        }}
                    />
                ) : null}
            </Animated.View>
        </Pressable>
    );
}
