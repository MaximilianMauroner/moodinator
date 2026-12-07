import React, { memo, useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
    Pressable,
    StyleSheet,
    Text,
    View,
    type GestureResponderEvent,
    type LayoutChangeEvent,
} from "react-native";
import { Gesture, GestureDetector } from "react-native-gesture-handler";
import Animated, {
    Easing,
    useAnimatedStyle,
    useSharedValue,
    withTiming,
    type WithTimingConfig,
} from "react-native-reanimated";
import Svg, { Line } from "react-native-svg";
import type { Emotion } from "@db/types";
import { getThemedColor, useThemeColors } from "@/constants/colors";
import { useReducedMotion } from "@/hooks/useReducedMotion";
import { useScreenReaderEnabled } from "@/hooks/useScreenReaderEnabled";
import { haptics } from "@/lib/haptics";
import {
    affectPointFromRatings,
    resolveEmotionPoint,
    type AffectPoint,
} from "../../../domain/emotionMap";
import {
    MAP_LABEL_COUNT,
    affectPointAtTouch,
    layoutFeelingsMap,
    maxLabelWidth,
    nearestFirst,
    type LabelSize,
} from "./feelingsMapLayout";

export type FeelingsMapProps = {
    /** The emotion list from settings. */
    emotions: readonly Emotion[];
    selected: readonly Emotion[];
    /** A label was tapped. The caller adds or removes the emotion. */
    onToggle: (emotion: Emotion) => void;
    /** 0 (Elated) to 10 (Emergency); lower is better. */
    mood: number;
    /** 0 (drained) to 10 (wired). */
    energy: number;
};

const DOT = 7;
const DOT_PADDING = 9;
const DOT_BOX = DOT + DOT_PADDING * 2;
const YOU_RING = 22;
const YOU_HALO = 4;
const MAX_FONT_SCALE = 1.3;
const WORD_MOVE = { duration: 350, easing: Easing.bezier(0.2, 0.8, 0.2, 1) };
const YOU_MOVE = { duration: 400, easing: Easing.bezier(0.2, 0.8, 0.2, 1) };
/** While a finger drags the focus, words keep up with it instead of easing in. */
const DRAG_MOVE = { duration: 90, easing: Easing.linear };
/** A drag must move this far, in points, before the map looks somewhere new. */
const DRAG_STEP = 2;
/** A drag starts after this many points, so a short tap still picks a word. */
const DRAG_START = 6;

type Timing = WithTimingConfig;

const styles = StyleSheet.create({
    pill: { paddingHorizontal: 10, paddingVertical: 5, borderRadius: 999 },
    pillText: { fontSize: 13, lineHeight: 16 },
    caption: {
        position: "absolute",
        fontSize: 9,
        letterSpacing: 0.45,
        textTransform: "uppercase",
    },
});

const CAPTIONS = [
    { text: "charged · unpleasant", at: { top: 6, left: 8 } },
    { text: "charged · pleasant", at: { top: 6, right: 8 } },
    { text: "drained · unpleasant", at: { bottom: 6, left: 8 } },
    { text: "drained · pleasant", at: { bottom: 6, right: 8 } },
] as const;

/** Used until the hidden measuring layer reports the real label size. */
const estimateLabelSize = (name: string): LabelSize => ({
    width: 20 + 7.4 * name.length,
    height: 26,
});

/** Far dots fade, so the area around the focus reads first. */
const dotOpacity = (distance: number) => Math.max(0.3, Math.min(0.8, 0.95 - distance * 0.3));

type MapItem = { name: string; point: AffectPoint; emotion: Emotion };

type Look = { point: AffectPoint; mood: number; energy: number };

/**
 * The feelings map: emotions on the affect plane, pleasant to the right and
 * charged to the top. The 14 nearest the focus carry labels; the rest are
 * dots. Tap a dot or empty space to look there, tap a label to pick it. With
 * a screen reader running, the same words show as a list, nearest first.
 */
export function FeelingsMap({ emotions, selected, onToggle, mood, energy }: FeelingsMapProps) {
    const screenReader = useScreenReaderEnabled();

    // Settings may no longer hold an emotion an older entry selected; it
    // still shows so it can be removed.
    const items = useMemo<MapItem[]>(() => {
        const byName = new Map<string, Emotion>();
        for (const emotion of [...emotions, ...selected]) {
            if (!byName.has(emotion.name)) byName.set(emotion.name, emotion);
        }
        return [...byName.values()].map((emotion) => ({
            name: emotion.name,
            point: resolveEmotionPoint(emotion),
            emotion,
        }));
    }, [emotions, selected]);

    const selectedNames = useMemo(() => new Set(selected.map((e) => e.name)), [selected]);
    const me = useMemo(() => affectPointFromRatings(mood, energy), [mood, energy]);

    // onToggle may be a new function each render; the map's words only
    // re-render when their own placement changes.
    const latestToggle = useRef(onToggle);
    useEffect(() => {
        latestToggle.current = onToggle;
    });
    const toggle = useCallback(
        (emotion: Emotion) => {
            haptics.tick();
            latestToggle.current(emotion);
        },
        []
    );

    return screenReader ? (
        <FeelingsList items={items} me={me} selectedNames={selectedNames} onToggle={toggle} />
    ) : (
        <FeelingsPlane
            items={items}
            me={me}
            mood={mood}
            energy={energy}
            selectedNames={selectedNames}
            onToggle={toggle}
        />
    );
}

type ViewProps = {
    items: readonly MapItem[];
    me: AffectPoint;
    selectedNames: ReadonlySet<string>;
    onToggle: (emotion: Emotion) => void;
};

function FeelingsPlane({
    items,
    me,
    mood,
    energy,
    selectedNames,
    onToggle,
}: ViewProps & { mood: number; energy: number }) {
    const { isDark, getCategoryColors } = useThemeColors();
    const reducedMotion = useReducedMotion();
    const [side, setSide] = useState(0);
    // A Map, so a custom name such as "constructor" cannot read an inherited property.
    const [labelSizes, setLabelSizes] = useState<ReadonlyMap<string, LabelSize>>(() => new Map());

    // A look belongs to the mood and energy it was taken at. When those
    // change, the map centres on the user again.
    const [look, setLook] = useState<Look | null>(null);
    const [dragging, setDragging] = useState(false);
    const focus = look && look.mood === mood && look.energy === energy ? look.point : me;
    const lookAt = useCallback(
        (point: AffectPoint) => setLook({ point, mood, energy }),
        [mood, energy]
    );

    const layout = useMemo(
        () =>
            side > 0
                ? layoutFeelingsMap({
                      entries: items,
                      me,
                      focus,
                      selected: selectedNames,
                      size: side,
                      labelSize: (name) => labelSizes.get(name) ?? estimateLabelSize(name),
                      youSize: YOU_RING + 2 * YOU_HALO,
                  })
                : null,
        [items, me, focus, selectedNames, side, labelSizes]
    );

    const measureLabel = useCallback((name: string, event: LayoutChangeEvent) => {
        const { width, height } = event.nativeEvent.layout;
        setLabelSizes((sizes) => {
            const known = sizes.get(name);
            return known?.width === width && known?.height === height
                ? sizes
                : new Map(sizes).set(name, { width, height });
        });
    }, []);

    const lookAtTouch = (x: number, y: number) => lookAt(affectPointAtTouch(x, y, side, focus));
    const onMapPress = (event: GestureResponderEvent) =>
        lookAtTouch(event.nativeEvent.locationX, event.nativeEvent.locationY);

    // Dragging on the map moves the focus with the finger, like a tap that
    // keeps going. The gesture is built once and reads the latest handler.
    const dragTo = useRef(lookAtTouch);
    useEffect(() => {
        dragTo.current = lookAtTouch;
    });
    const drag = useMemo(() => {
        let last = { x: 0, y: 0 };
        const follow = (x: number, y: number, force: boolean) => {
            if (!force && Math.hypot(x - last.x, y - last.y) < DRAG_STEP) return;
            last = { x, y };
            dragTo.current(x, y);
        };
        return Gesture.Pan()
            .runOnJS(true)
            .minDistance(DRAG_START)
            .onStart((event) => {
                setDragging(true);
                follow(event.x, event.y, true);
            })
            .onUpdate((event) => follow(event.x, event.y, false))
            .onFinalize(() => setDragging(false));
    }, []);
    const wordMove = dragging ? DRAG_MOVE : WORD_MOVE;
    const youMove = dragging ? DRAG_MOVE : YOU_MOVE;

    // Long custom names wrap onto a second line at half the map, so the label
    // stays near its point; past two lines they are cut. The full name stays
    // in the accessibility label.
    const labelWidth = side > 0 ? Math.min(maxLabelWidth(side), side / 2) : undefined;
    const text = getThemedColor("text", isDark);
    const muted = getThemedColor("textMuted", isDark);
    const subtle = getThemedColor("textSubtle", isDark);
    const border = getThemedColor("border", isDark);

    return (
        <View style={{ gap: 8 }}>
            <View style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
                <Text
                    maxFontSizeMultiplier={MAX_FONT_SCALE}
                    style={{ flex: 1, fontSize: 13, lineHeight: 18, color: subtle }}
                >
                    The words nearest your mood and energy. Tap a dot to look there.
                </Text>
                <Pressable
                    onPress={() => setLook(null)}
                    testID="feelings-map-back-to-me"
                    accessibilityRole="button"
                    hitSlop={4}
                    style={{
                        minHeight: 36,
                        justifyContent: "center",
                        paddingHorizontal: 12,
                        borderRadius: 999,
                        borderWidth: 1,
                        borderColor: border,
                    }}
                >
                    <Text
                        maxFontSizeMultiplier={MAX_FONT_SCALE}
                        style={{ fontSize: 13, fontWeight: "600", color: text }}
                    >
                        Back to me
                    </Text>
                </Pressable>
            </View>

            <GestureDetector gesture={drag}>
            <Pressable
                testID="feelings-map"
                accessible={false}
                onPress={onMapPress}
                onLayout={(event) => setSide(event.nativeEvent.layout.width)}
                style={{
                    width: "100%",
                    aspectRatio: 1,
                    borderRadius: 16,
                    borderWidth: 1,
                    borderColor: border,
                    backgroundColor: getThemedColor("surface", isDark),
                    overflow: "hidden",
                }}
            >
                {/* Everything decorative ignores touches, so a tap on empty
                    space reaches the map with coordinates in map space. */}
                <Svg pointerEvents="none" style={StyleSheet.absoluteFill}>
                    <Line x1="0" y1="50%" x2="100%" y2="50%" stroke={border} strokeDasharray="4 4" />
                    <Line x1="50%" y1="0" x2="50%" y2="100%" stroke={border} strokeDasharray="4 4" />
                </Svg>
                <View pointerEvents="none" style={StyleSheet.absoluteFill}>
                    {CAPTIONS.map(({ text: caption, at }) => (
                        <Text
                            key={caption}
                            maxFontSizeMultiplier={MAX_FONT_SCALE}
                            style={[styles.caption, at, { color: muted }]}
                        >
                            {caption}
                        </Text>
                    ))}
                </View>

                <LabelMeasurer items={items} labelWidth={labelWidth} onMeasure={measureLabel} />

                {layout?.entries.map((placed) => {
                    const isSelected = selectedNames.has(placed.name);
                    const size = placed.labelled
                        ? labelSizes.get(placed.name) ?? estimateLabelSize(placed.name)
                        : { width: DOT_BOX, height: DOT_BOX };
                    const tone = getCategoryColors(placed.emotion.category, isSelected);
                    return (
                        <MapWord
                            key={placed.name}
                            emotion={placed.emotion}
                            point={placed.point}
                            x={placed.x - size.width / 2}
                            y={placed.y - size.height / 2}
                            labelled={placed.labelled}
                            selected={isSelected}
                            dotOpacity={dotOpacity(placed.distance)}
                            background={tone.bg}
                            color={tone.text}
                            labelWidth={labelWidth}
                            timing={wordMove}
                            reducedMotion={reducedMotion}
                            onToggle={onToggle}
                            onLook={lookAt}
                        />
                    );
                })}

                {layout ? (
                    <Glide
                        x={layout.you.x - YOU_RING / 2 - YOU_HALO}
                        y={layout.you.y - YOU_RING / 2 - YOU_HALO}
                        timing={youMove}
                        reducedMotion={reducedMotion}
                        zIndex={4}
                    >
                        <View
                            testID="feelings-map-you"
                            pointerEvents="none"
                            style={{
                                padding: YOU_HALO,
                                borderRadius: 999,
                                // 15% of the text colour, as a halo around the ring.
                                backgroundColor: `${text}26`,
                            }}
                        >
                            <View
                                style={{
                                    width: YOU_RING,
                                    height: YOU_RING,
                                    borderRadius: YOU_RING / 2,
                                    borderWidth: 2.5,
                                    borderColor: text,
                                    backgroundColor: getThemedColor("surface", isDark),
                                }}
                            />
                        </View>
                    </Glide>
                ) : null}
            </Pressable>
            </GestureDetector>
        </View>
    );
}

/**
 * Hidden copies of every label, so the layout knows each label's real size.
 * Only a new word list or width re-renders it.
 */
const LabelMeasurer = memo(function LabelMeasurer({
    items,
    labelWidth,
    onMeasure,
}: {
    items: readonly MapItem[];
    labelWidth: number | undefined;
    onMeasure: (name: string, event: LayoutChangeEvent) => void;
}) {
    return (
        <View
            pointerEvents="none"
            accessibilityElementsHidden
            importantForAccessibility="no-hide-descendants"
            style={[StyleSheet.absoluteFill, { opacity: 0 }]}
        >
            {items.map(({ name }) => (
                <View
                    key={name}
                    onLayout={(event) => onMeasure(name, event)}
                    style={[styles.pill, { maxWidth: labelWidth, position: "absolute", left: 0, top: 0 }]}
                >
                    <Text maxFontSizeMultiplier={MAX_FONT_SCALE} numberOfLines={2} style={styles.pillText}>
                        {name}
                    </Text>
                </View>
            ))}
        </View>
    );
});

/** One emotion on the map: a label to pick, or a dot to look at. */
const MapWord = memo(function MapWord({
    emotion,
    point,
    x,
    y,
    labelled,
    selected,
    dotOpacity: opacity,
    background,
    color,
    labelWidth,
    timing,
    reducedMotion,
    onToggle,
    onLook,
}: {
    emotion: Emotion;
    point: AffectPoint;
    x: number;
    y: number;
    labelled: boolean;
    selected: boolean;
    dotOpacity: number;
    background: string;
    color: string;
    labelWidth: number | undefined;
    timing: Timing;
    reducedMotion: boolean;
    onToggle: (emotion: Emotion) => void;
    onLook: (point: AffectPoint) => void;
}) {
    const { name } = emotion;
    return (
        <Glide x={x} y={y} timing={timing} reducedMotion={reducedMotion} zIndex={selected ? 3 : labelled ? 2 : 1}>
            {labelled ? (
                <Pressable
                    testID={`feelings-map-label-${name}`}
                    onPress={() => onToggle(emotion)}
                    hitSlop={3}
                    accessibilityRole="button"
                    accessibilityLabel={name}
                    accessibilityState={{ selected }}
                    style={[styles.pill, { maxWidth: labelWidth, backgroundColor: background }]}
                >
                    <Text maxFontSizeMultiplier={MAX_FONT_SCALE} numberOfLines={2} style={[styles.pillText, { color }]}>
                        {name}
                    </Text>
                </Pressable>
            ) : (
                <Pressable
                    testID={`feelings-map-dot-${name}`}
                    onPress={() => onLook(point)}
                    accessibilityRole="button"
                    accessibilityLabel={`Look near ${name}`}
                    style={{ padding: DOT_PADDING, opacity }}
                >
                    <View style={{ width: DOT, height: DOT, borderRadius: DOT / 2, backgroundColor: color }} />
                </Pressable>
            )}
        </Glide>
    );
});

/** Absolutely placed child that glides to a new top-left corner. */
function Glide({
    x,
    y,
    timing,
    reducedMotion,
    zIndex,
    children,
}: {
    x: number;
    y: number;
    timing: Timing;
    reducedMotion: boolean;
    zIndex: number;
    children: React.ReactNode;
}) {
    const left = useSharedValue(x);
    const top = useSharedValue(y);

    useEffect(() => {
        left.value = reducedMotion ? x : withTiming(x, timing);
        top.value = reducedMotion ? y : withTiming(y, timing);
    }, [x, y, timing, reducedMotion, left, top]);

    const glide = useAnimatedStyle(() => ({
        transform: [{ translateX: left.value }, { translateY: top.value }],
    }));

    return (
        <Animated.View
            pointerEvents="box-none"
            style={[{ position: "absolute", left: 0, top: 0, zIndex }, glide]}
        >
            {children}
        </Animated.View>
    );
}

/** Screen reader path: the map's words as a list, nearest your point first. */
function FeelingsList({ items, me, selectedNames, onToggle }: ViewProps) {
    const { isDark, getCategoryColors } = useThemeColors();
    const [count, setCount] = useState(MAP_LABEL_COUNT);
    const ranked = useMemo(() => nearestFirst(items, me), [items, me]);
    const shown = ranked.filter((item, rank) => rank < count || selectedNames.has(item.name));

    return (
        <View style={{ gap: 10 }}>
            <Text
                accessibilityRole="header"
                maxFontSizeMultiplier={MAX_FONT_SCALE}
                style={{ fontSize: 13, color: getThemedColor("textSubtle", isDark) }}
            >
                Feelings nearest your mood and energy, closest first
            </Text>
            <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 8 }}>
                {shown.map(({ name, emotion }) => {
                    const isSelected = selectedNames.has(name);
                    const tone = getCategoryColors(emotion.category, isSelected);
                    return (
                        <Pressable
                            key={name}
                            testID={`feelings-list-${name}`}
                            onPress={() => onToggle(emotion)}
                            accessibilityRole="button"
                            accessibilityLabel={name}
                            accessibilityState={{ selected: isSelected }}
                            style={[
                                styles.pill,
                                { minHeight: 44, justifyContent: "center", backgroundColor: tone.bg },
                            ]}
                        >
                            <Text style={[styles.pillText, { color: tone.text }]}>{name}</Text>
                        </Pressable>
                    );
                })}
            </View>
            {shown.length < ranked.length ? (
                <Pressable
                    testID="feelings-list-more"
                    onPress={() => setCount((value) => value + MAP_LABEL_COUNT)}
                    accessibilityRole="button"
                    style={{ minHeight: 44, justifyContent: "center", alignSelf: "flex-start" }}
                >
                    <Text style={{ fontSize: 15, fontWeight: "600", color: getThemedColor("primary", isDark) }}>
                        Show more feelings
                    </Text>
                </Pressable>
            ) : null}
        </View>
    );
}
