import React, { memo, useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
    Pressable,
    StyleSheet,
    Text,
    View,
    type GestureResponderEvent,
    type LayoutChangeEvent,
} from "react-native";
import { Gesture, GestureDetector, type GestureType } from "react-native-gesture-handler";
import Animated, {
    Easing,
    cancelAnimation,
    runOnJS,
    useAnimatedReaction,
    useAnimatedStyle,
    useSharedValue,
    withDecay,
    withTiming,
    type SharedValue,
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
    START_ZOOM,
    affectPointAtTouch,
    centerReach,
    clampCenter,
    clampZoom,
    layoutFeelingsMap,
    mapScale,
    maxLabelWidth,
    nearestFirst,
    toScreenX,
    toScreenY,
    viewAround,
    type LabelSize,
    type MapView,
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
    /** Outer gestures, such as a step swipe or a scroll, that wait while the map is dragged or pinched. */
    blocks?: readonly GestureType[];
};

const DOT = 7;
const DOT_PADDING = 9;
const DOT_BOX = DOT + DOT_PADDING * 2;
const YOU_RING = 22;
const YOU_HALO = 4;
const YOU_BOX = YOU_RING + 2 * YOU_HALO;
const MAX_FONT_SCALE = 1.3;
/** A tap on a dot, or Back to me, flies the map there. */
const FLY = { duration: 350, easing: Easing.bezier(0.2, 0.8, 0.2, 1) };
/** A label pushed aside by a neighbour slides to its new spot. */
const NUDGE = { duration: 160, easing: Easing.out(Easing.quad) };
/** A drag starts after this many points, so a short tap still picks a word. */
const DRAG_START = 6;
/** The labels are placed again once the map has moved this many points... */
const RELAYOUT_PAN = 16;
/** ...or zoomed by this factor. */
const RELAYOUT_ZOOM = 1.08;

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

/** Far dots fade, so the area around the centre reads first. */
const dotOpacity = (distance: number) => Math.max(0.3, Math.min(0.8, 0.95 - distance * 0.3));

const NO_GESTURES: readonly GestureType[] = [];

type MapItem = { name: string; point: AffectPoint; emotion: Emotion };

/**
 * The live camera, on the UI thread. Pans and pinches write it every frame;
 * React only hears about it every few points, to place the labels again.
 */
type Camera = {
    valence: SharedValue<number>;
    arousal: SharedValue<number>;
    zoom: SharedValue<number>;
    side: SharedValue<number>;
};

/**
 * The feelings map: emotions on the affect plane, pleasant to the right and
 * charged to the top. Drag to move around it and pinch to zoom, like a map.
 * The words nearest the centre carry labels, more as you zoom in; the rest
 * are dots. Tap a dot to fly to it, tap a label to pick it. With a screen
 * reader running, the same words show as a list, nearest first.
 */
export function FeelingsMap({ emotions, selected, onToggle, mood, energy, blocks }: FeelingsMapProps) {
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
    const toggle = useCallback((emotion: Emotion) => {
        haptics.tick();
        latestToggle.current(emotion);
    }, []);

    return screenReader ? (
        <FeelingsList items={items} me={me} selectedNames={selectedNames} onToggle={toggle} />
    ) : (
        <FeelingsPlane items={items} me={me} selectedNames={selectedNames} onToggle={toggle} blocks={blocks} />
    );
}

type ViewProps = {
    items: readonly MapItem[];
    me: AffectPoint;
    selectedNames: ReadonlySet<string>;
    onToggle: (emotion: Emotion) => void;
};

function FeelingsPlane({ items, me, selectedNames, onToggle, blocks = NO_GESTURES }: ViewProps & { blocks?: readonly GestureType[] }) {
    const { isDark, getCategoryColors } = useThemeColors();
    const reducedMotion = useReducedMotion();
    const [side, setSide] = useState(0);
    // A Map, so a custom name such as "constructor" cannot read an inherited property.
    const [labelSizes, setLabelSizes] = useState<ReadonlyMap<string, LabelSize>>(() => new Map());

    const home = useMemo(() => viewAround(me, START_ZOOM), [me]);
    const centerValence = useSharedValue(home.center.valence);
    const centerArousal = useSharedValue(home.center.arousal);
    const zoomNow = useSharedValue(home.zoom);
    const sideNow = useSharedValue(0);
    const camera = useMemo<Camera>(
        () => ({ valence: centerValence, arousal: centerArousal, zoom: zoomNow, side: sideNow }),
        [centerValence, centerArousal, zoomNow, sideNow]
    );
    // The view the labels were last placed for. The camera runs ahead of it
    // during a gesture; labels keep their offset from their point meanwhile.
    const [view, setView] = useState<MapView>(home);
    const syncView = useCallback((valence: number, arousal: number, zoom: number) => {
        setView({ center: { valence, arousal }, zoom });
    }, []);

    // Where the labels were last placed, on the UI thread. When the camera
    // comes to rest, React places them for exactly where it stopped.
    const placedAt = useSharedValue({ valence: home.center.valence, arousal: home.center.arousal, zoom: home.zoom });
    // While the map flies to a tap, the labels are already placed for where it lands.
    const flying = useSharedValue(false);
    const settle = useCallback(() => {
        "worklet";
        flying.value = false;
        const now = { valence: camera.valence.value, arousal: camera.arousal.value, zoom: camera.zoom.value };
        const last = placedAt.value;
        if (now.valence === last.valence && now.arousal === last.arousal && now.zoom === last.zoom) return;
        placedAt.value = now;
        runOnJS(syncView)(now.valence, now.arousal, now.zoom);
    }, [camera, flying, placedAt, syncView]);

    const flyTo = useCallback(
        (target: MapView) => {
            const { valence, arousal, zoom } = camera;
            const move = (value: SharedValue<number>, to: number) => {
                value.value = reducedMotion
                    ? to
                    : withTiming(to, FLY, (finished) => {
                          if (finished) settle();
                      });
            };
            flying.value = !reducedMotion;
            placedAt.value = { valence: target.center.valence, arousal: target.center.arousal, zoom: target.zoom };
            move(valence, target.center.valence);
            move(arousal, target.center.arousal);
            move(zoom, target.zoom);
            setView(target);
        },
        [camera, flying, placedAt, reducedMotion, settle]
    );

    // A new mood or energy brings the map back to the user.
    const latestFlyTo = useRef(flyTo);
    useEffect(() => {
        latestFlyTo.current = flyTo;
    });
    useEffect(() => latestFlyTo.current(home), [home]);

    const lookAt = useCallback(
        (point: AffectPoint) => flyTo(viewAround(point, camera.zoom.value)),
        [flyTo, camera]
    );

    const layout = useMemo(
        () =>
            side > 0
                ? layoutFeelingsMap({
                      entries: items,
                      me,
                      view,
                      selected: selectedNames,
                      size: side,
                      labelSize: (name) => labelSizes.get(name) ?? estimateLabelSize(name),
                      youSize: YOU_BOX,
                  })
                : null,
        [items, me, view, selectedNames, side, labelSizes]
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

    const onMapPress = (event: GestureResponderEvent) =>
        lookAt(
            affectPointAtTouch(event.nativeEvent.locationX, event.nativeEvent.locationY, side, {
                center: { valence: camera.valence.value, arousal: camera.arousal.value },
                zoom: camera.zoom.value,
            })
        );

    // Tell React where the camera is once it has moved far enough to change
    // which words carry labels.
    useAnimatedReaction(
        () => ({ valence: camera.valence.value, arousal: camera.arousal.value, zoom: camera.zoom.value }),
        (now) => {
            if (flying.value) return;
            const last = placedAt.value;
            const scale = mapScale(camera.side.value, now.zoom);
            const panned = Math.hypot(now.valence - last.valence, now.arousal - last.arousal) * scale;
            const zoomed = Math.max(now.zoom / last.zoom, last.zoom / now.zoom);
            if (panned < RELAYOUT_PAN && zoomed < RELAYOUT_ZOOM) return;
            placedAt.value = now;
            runOnJS(syncView)(now.valence, now.arousal, now.zoom);
        }
    );

    const gesture = useMemo(() => {
        const { valence, arousal, zoom, side: size } = camera;
        const stop = () => {
            "worklet";
            flying.value = false;
            cancelAnimation(valence);
            cancelAnimation(arousal);
            cancelAnimation(zoom);
        };
        const pan = Gesture.Pan()
            .minDistance(DRAG_START)
            .blocksExternalGesture(...blocks)
            .averageTouches(true)
            .onStart(stop)
            .onChange((event) => {
                "worklet";
                const scale = mapScale(size.value, zoom.value);
                valence.value = clampCenter(valence.value - event.changeX / scale, zoom.value);
                arousal.value = clampCenter(arousal.value + event.changeY / scale, zoom.value);
            })
            .onEnd((event) => {
                "worklet";
                if (reducedMotion) return settle();
                // A flick keeps the map gliding, then the labels settle.
                const scale = mapScale(size.value, zoom.value);
                const reach = centerReach(zoom.value);
                const glide = (value: SharedValue<number>, velocity: number) => {
                    value.value = withDecay({ velocity, clamp: [-reach, reach] }, (finished) => {
                        if (finished) settle();
                    });
                };
                glide(valence, -event.velocityX / scale);
                glide(arousal, event.velocityY / scale);
            });
        // Pinch zooms around the point between the fingers, which stays put.
        const pinch = Gesture.Pinch()
            .blocksExternalGesture(...blocks)
            .onStart(stop)
            .onChange((event) => {
                "worklet";
                const before = mapScale(size.value, zoom.value);
                const next = clampZoom(zoom.value * event.scaleChange);
                const after = mapScale(size.value, next);
                const dx = event.focalX - size.value / 2;
                const dy = event.focalY - size.value / 2;
                valence.value = clampCenter(valence.value + dx / before - dx / after, next);
                arousal.value = clampCenter(arousal.value - dy / before + dy / after, next);
                zoom.value = next;
            })
            .onEnd(settle);
        return Gesture.Simultaneous(pan, pinch);
    }, [blocks, camera, flying, reducedMotion, settle]);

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
                    Drag to move and pinch to zoom. Tap a word to pick it.
                </Text>
                <Pressable
                    onPress={() => flyTo(home)}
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

            <GestureDetector gesture={gesture}>
                <Pressable
                    testID="feelings-map"
                    accessible={false}
                    onPress={onMapPress}
                    onLayout={(event) => {
                        const width = event.nativeEvent.layout.width;
                        camera.side.value = width;
                        setSide(width);
                    }}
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
                    <Axes camera={camera} color={border} />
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
                                camera={camera}
                                emotion={placed.emotion}
                                point={placed.point}
                                offsetX={placed.x - toScreenX(placed.point.valence, view.center.valence, view.zoom, side)}
                                offsetY={placed.y - toScreenY(placed.point.arousal, view.center.arousal, view.zoom, side)}
                                width={size.width}
                                height={size.height}
                                labelled={placed.labelled}
                                selected={isSelected}
                                dotOpacity={dotOpacity(placed.distance)}
                                background={tone.bg}
                                color={tone.text}
                                labelWidth={labelWidth}
                                reducedMotion={reducedMotion}
                                onToggle={onToggle}
                                onLook={lookAt}
                            />
                        );
                    })}

                    {layout ? (
                        <OnMap camera={camera} point={me} width={YOU_BOX} height={YOU_BOX} zIndex={4}>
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
                        </OnMap>
                    ) : null}
                </Pressable>
            </GestureDetector>
        </View>
    );
}

/** The dashed neutral axes, which move with the plane. */
function Axes({ camera, color }: { camera: Camera; color: string }) {
    const vertical = useAnimatedStyle(() => ({
        transform: [{ translateX: toScreenX(0, camera.valence.value, camera.zoom.value, camera.side.value) }],
    }));
    const horizontal = useAnimatedStyle(() => ({
        transform: [{ translateY: toScreenY(0, camera.arousal.value, camera.zoom.value, camera.side.value) }],
    }));
    return (
        <>
            <Animated.View pointerEvents="none" style={[{ position: "absolute", top: 0, bottom: 0, width: 1 }, vertical]}>
                <Svg pointerEvents="none" width={1} height="100%">
                    <Line x1="0.5" y1="0" x2="0.5" y2="100%" stroke={color} strokeDasharray="4 4" />
                </Svg>
            </Animated.View>
            <Animated.View pointerEvents="none" style={[{ position: "absolute", left: 0, right: 0, height: 1 }, horizontal]}>
                <Svg pointerEvents="none" width="100%" height={1}>
                    <Line x1="0" y1="0.5" x2="100%" y2="0.5" stroke={color} strokeDasharray="4 4" />
                </Svg>
            </Animated.View>
        </>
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

/** One emotion on the map: a label to pick, or a dot to fly to. */
const MapWord = memo(function MapWord({
    camera,
    emotion,
    point,
    offsetX,
    offsetY,
    width,
    height,
    labelled,
    selected,
    dotOpacity: opacity,
    background,
    color,
    labelWidth,
    reducedMotion,
    onToggle,
    onLook,
}: {
    camera: Camera;
    emotion: Emotion;
    point: AffectPoint;
    /** How far the label sits from its point, in points, so labels do not overlap. */
    offsetX: number;
    offsetY: number;
    width: number;
    height: number;
    labelled: boolean;
    selected: boolean;
    dotOpacity: number;
    background: string;
    color: string;
    labelWidth: number | undefined;
    reducedMotion: boolean;
    onToggle: (emotion: Emotion) => void;
    onLook: (point: AffectPoint) => void;
}) {
    const { name } = emotion;
    const nudgeX = useSharedValue(offsetX);
    const nudgeY = useSharedValue(offsetY);
    useEffect(() => {
        nudgeX.value = reducedMotion ? offsetX : withTiming(offsetX, NUDGE);
        nudgeY.value = reducedMotion ? offsetY : withTiming(offsetY, NUDGE);
    }, [offsetX, offsetY, reducedMotion, nudgeX, nudgeY]);

    return (
        <OnMap
            camera={camera}
            point={point}
            nudgeX={nudgeX}
            nudgeY={nudgeY}
            width={width}
            height={height}
            zIndex={selected ? 3 : labelled ? 2 : 1}
        >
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
        </OnMap>
    );
});

/**
 * A child pinned to an affect point. It follows the camera on the UI thread,
 * centred on the point plus an optional nudge.
 */
function OnMap({
    camera,
    point,
    nudgeX,
    nudgeY,
    width,
    height,
    zIndex,
    children,
}: {
    camera: Camera;
    point: AffectPoint;
    nudgeX?: SharedValue<number>;
    nudgeY?: SharedValue<number>;
    width: number;
    height: number;
    zIndex: number;
    children: React.ReactNode;
}) {
    const { valence, arousal } = point;
    const place = useAnimatedStyle(() => {
        const zoom = camera.zoom.value;
        const size = camera.side.value;
        return {
            transform: [
                { translateX: toScreenX(valence, camera.valence.value, zoom, size) + (nudgeX?.value ?? 0) - width / 2 },
                { translateY: toScreenY(arousal, camera.arousal.value, zoom, size) + (nudgeY?.value ?? 0) - height / 2 },
            ],
        };
    });

    return (
        <Animated.View
            pointerEvents="box-none"
            style={[{ position: "absolute", left: 0, top: 0, zIndex }, place]}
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
