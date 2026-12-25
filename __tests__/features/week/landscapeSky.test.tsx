import React from "react";
import { act, create, type ReactTestRenderer } from "react-test-renderer";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

/** An animation is only its length and its last value, so the clock below needs no frames. */
type Animation = { ms: number; end: number };
const clock = vi.hoisted(() => ({
  now: 0,
  values: [] as { current: number; runsUntil: number }[],
  appState: new Set<(state: string) => void>(),
}));

vi.mock("react-native", () => ({
  View: "View", Modal: "Modal",
  StyleSheet: { create: (styles: unknown) => styles, absoluteFill: {} },
  AppState: {
    currentState: "active",
    addEventListener: (_: string, listener: (state: string) => void) => {
      clock.appState.add(listener);
      return { remove: () => clock.appState.delete(listener) };
    },
  },
}));
vi.mock("react-native-svg", () => ({ default: "Svg", Path: "Path" }));
vi.mock("@/constants/colors", () => ({ useThemeColors: () => ({ get: (name: string) => name, isDark: false }) }));
vi.mock("react-native-reanimated", async () => {
  const ReactModule = await import("react");
  const easing = () => undefined;
  return {
    default: { View: "View" },
    Easing: { in: easing, out: easing, inOut: easing, cubic: easing, quad: easing, sin: easing, linear: easing },
    runOnJS: (fn: unknown) => fn,
    useAnimatedStyle: (style: () => unknown) => style(),
    useSharedValue: (initial: number) => ReactModule.useState(() => {
      const state = { current: initial, runsUntil: 0 };
      clock.values.push(state);
      return {
        get value() { return state.current; },
        set value(next: number | Animation) {
          const animated = typeof next === "object";
          state.current = animated ? next.end : next;
          state.runsUntil = animated ? clock.now + next.ms : 0;
        },
      };
    })[0],
    withTiming: (end: number, { duration }: { duration: number }): Animation => ({ ms: duration, end }),
    withDelay: (ms: number, next: Animation): Animation => ({ ms: ms + next.ms, end: next.end }),
    withSequence: (...steps: Animation[]): Animation =>
      ({ ms: steps.reduce((sum, step) => sum + step.ms, 0), end: steps.at(-1)!.end }),
    // A reversed repeat that runs an even number of times ends where it began, at 0.
    withRepeat: (step: Animation, times: number, reverse = false): Animation =>
      ({ ms: times < 0 ? Infinity : step.ms * times, end: reverse && times % 2 === 0 ? 0 : step.end }),
  };
});

import { NavigatorHiddenProvider, PrivateModal } from "@/components/ui/PrivateModal";
import { LandscapeSky } from "@/features/week/LandscapeSky";
import type { Sky } from "@/features/week/sky";

const SKIES: Sky[] = ["question", "none", "sunny", "partly", "cloudy", "rain", "storm"];
/** Entrances, crossfades and the return to rest are all shorter than this. */
const SETTLE = 1_000;
const VISIT = 30_000;

const running = () => clock.values.filter((value) => value.runsUntil > clock.now).length;
const wait = (ms: number) => { clock.now += ms; };
const setAppState = (state: string) => act(async () => clock.appState.forEach((listener) => listener(state)));

type Options = { sky?: Sky; active?: boolean; moving?: boolean; locked?: boolean; modal?: boolean };
const today = ({ sky = "storm", active = true, moving = true, locked = false, modal = false }: Options) => (
  <NavigatorHiddenProvider value={locked}>
    <LandscapeSky sky={sky} active={active} moving={moving} />
    <PrivateModal visible={modal} />
  </NavigatorHiddenProvider>
);
let renderer: ReactTestRenderer;
const open = (options: Options = {}) => act(async () => { renderer = create(today(options)); });
const update = (options: Options) => act(async () => renderer.update(today(options)));

beforeEach(() => {
  Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });
  clock.now = 0;
  clock.values = [];
});
afterEach(async () => { await act(async () => renderer.unmount()); });

it.each(SKIES)("moves the %s sky for a while and then runs no animation", async (sky) => {
  await open({ sky });
  wait(20_000);
  expect(running()).toBeGreaterThan(0);
  wait(VISIT - 20_000);
  expect(running()).toBe(0);
});

it.each(SKIES)("ends the %s sky on the picture reduced motion shows", async (sky) => {
  await open({ sky });
  const ended = clock.values.map((value) => value.current);
  await act(async () => renderer.unmount());
  clock.values = [];
  await open({ sky, active: false, moving: false });
  expect(clock.values.map((value) => value.current)).toEqual(ended);
});

it.each<[string, () => Promise<void>, () => Promise<void>]>([
  ["Today loses focus", () => update({ active: false }), () => update({})],
  ["App Lock covers it", () => update({ locked: true }), () => update({})],
  ["a modal covers it", () => update({ modal: true }), () => update({})],
  ["the app leaves the front", () => setAppState("background"), () => setAppState("active")],
])("stops when %s and starts again afterwards", async (_, leave, comeBack) => {
  await open();
  wait(5_000);
  await leave();
  wait(SETTLE);
  expect(running()).toBe(0);
  await comeBack();
  wait(20_000);
  expect(running()).toBeGreaterThan(0);
  wait(VISIT - 20_000);
  expect(running()).toBe(0);
});

it("starts again when the weather changes, also back to weather that is still fading", async () => {
  await open({ sky: "rain" });
  wait(VISIT);
  await update({ sky: "sunny" });
  wait(20_000);
  expect(running()).toBeGreaterThan(0);
  await update({ sky: "rain" });
  wait(20_000);
  expect(running()).toBeGreaterThan(0);
  wait(VISIT - 20_000);
  expect(running()).toBe(0);
});

it("does not start again when Today only draws again", async () => {
  await open();
  wait(VISIT);
  await update({});
  expect(running()).toBe(0);
});

it("never moves under reduced motion", async () => {
  await open({ active: false, moving: false });
  wait(SETTLE);
  await setAppState("background");
  await setAppState("active");
  expect(running()).toBe(0);
});

it("leaves nothing running or listening after unmount", async () => {
  await open();
  wait(5_000);
  await act(async () => renderer.unmount());
  wait(SETTLE);
  expect(running()).toBe(0);
  expect(clock.appState.size).toBe(0);
});
