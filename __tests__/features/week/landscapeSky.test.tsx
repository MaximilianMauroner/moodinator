import React from "react";
import { act, create, type ReactTestRenderer } from "react-test-renderer";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

/**
 * Reanimated's rules in small: an animation steps once per frame, and the next
 * part of a sequence or repeat starts at the time of the frame that ended the last.
 */
type Animation = {
  start: (from: number, now: number) => void;
  /** The new value, and whether the animation ended with it. */
  step: (now: number) => [value: number, done: boolean];
  callback?: (finished: boolean) => void;
  /** Only a plain timing has one. */
  target?: number;
};
type Value = { current: number; animation: Animation | null };
const clock = vi.hoisted(() => ({
  now: 0,
  values: [] as Value[],
  styles: new Map<number, () => Record<string, unknown>>(),
  repeats: [] as number[],
  appState: { currentState: "active" as string | null, listeners: new Set<(state: string) => void>() },
}));

vi.mock("react-native", () => ({
  View: "View", Modal: "Modal",
  StyleSheet: { create: (styles: unknown) => styles, absoluteFill: {} },
  AppState: {
    get currentState() { return clock.appState.currentState; },
    addEventListener: (_: string, listener: (state: string) => void) => {
      clock.appState.listeners.add(listener);
      return { remove: () => clock.appState.listeners.delete(listener) };
    },
  },
}));
vi.mock("react-native-svg", () => ({ default: "Svg", Path: "Path" }));
vi.mock("@/constants/colors", () => ({ useThemeColors: () => ({ get: (name: string) => name, isDark: false }) }));
vi.mock("react-native-reanimated", async () => {
  const ReactModule = await import("react");
  type Ease = (t: number) => number;
  const linear: Ease = (t) => t;
  const out = (ease: Ease): Ease => (t) => 1 - ease(1 - t);
  const inOut = (ease: Ease): Ease => (t) => (t < 0.5 ? ease(t * 2) / 2 : 1 - ease((1 - t) * 2) / 2);

  const withTiming = (
    to: number, { duration, easing = linear }: { duration: number; easing?: Ease }, callback?: Animation["callback"],
  ): Animation => {
    let from = 0;
    let began = 0;
    return {
      callback,
      target: to,
      start: (value, now) => { from = value; began = now; },
      step: (now) => now - began >= duration ? [to, true] : [from + (to - from) * easing((now - began) / duration), false],
    };
  };
  const withDelay = (ms: number, next: Animation): Animation => {
    let from = 0;
    let began = 0;
    let started = false;
    return {
      start: (value, now) => { from = value; began = now; started = false; },
      step: (now) => {
        if (now - began < ms) return [from, false];
        if (!started) next.start(from, now);
        started = true;
        return next.step(now);
      },
    };
  };
  const withSequence = (...steps: Animation[]): Animation => {
    let index = 0;
    return {
      start: (value, now) => { index = 0; steps[0]!.start(value, now); },
      step: (now) => {
        const [value, done] = steps[index]!.step(now);
        if (done && ++index < steps.length) steps[index]!.start(value, now);
        return [value, done && index === steps.length];
      },
    };
  };
  const withRepeat = (next: Animation, times: number, reverse = false): Animation => {
    clock.repeats.push(times);
    let from = 0;
    let ran = 0;
    // Backwards is the same way mirrored, which holds for the symmetric curves used here.
    const show = (value: number) => (reverse && ran % 2 === 1 ? from + 1 - value : value);
    return {
      start: (value, now) => { from = value; ran = 0; next.start(value, now); },
      step: (now) => {
        const [raw, done] = next.step(now);
        const value = show(raw);
        if (!done) return [value, false];
        ran++;
        if (times > 0 && ran >= times) return [value, true];
        next.start(from, now);
        return [value, false];
      },
    };
  };
  let styleId = 0;
  return {
    default: { View: "View" },
    Easing: {
      linear, in: (ease: Ease) => ease, out, inOut,
      quad: (t: number) => t * t, cubic: (t: number) => t ** 3, sin: (t: number) => 1 - Math.cos((t * Math.PI) / 2),
    },
    runOnJS: (fn: unknown) => fn,
    cancelAnimation: (value: { value: number }) => { value.value = Number(value.value); },
    useAnimatedStyle: (style: () => Record<string, unknown>) => {
      const [id] = ReactModule.useState(() => ++styleId);
      ReactModule.useEffect(() => {
        clock.styles.set(id, style);
        return () => { clock.styles.delete(id); };
      });
      return style();
    },
    useSharedValue: (initial: number) => ReactModule.useState(() => {
      const state: Value = { current: initial, animation: null };
      clock.values.push(state);
      return {
        get value() { return state.current; },
        set value(next: number | Animation) {
          const replaced = state.animation;
          state.animation = null;
          replaced?.callback?.(false);
          if (typeof next === "number") state.current = next;
          else if (next.target === state.current) next.callback?.(true);
          else {
            next.start(state.current, clock.now);
            state.animation = next;
          }
        },
      };
    })[0],
    withTiming, withDelay, withSequence, withRepeat,
  };
});

import { NavigatorHiddenProvider, PrivateModal } from "@/components/ui/PrivateModal";
import { fallAt, LandscapeSky, wholeCycles } from "@/features/week/LandscapeSky";
import type { Sky } from "@/features/week/sky";

const SKIES: Sky[] = ["question", "none", "sunny", "partly", "cloudy", "rain", "storm"];
/** Entrances, crossfades and the return to rest are all shorter than this. */
const SETTLE = 1_000;
const VISIT = 30_000;

const running = () => clock.values.filter((value) => value.animation).length;
/** One frame, `ms` after the last one. A long one is a stall. */
function frame(ms = 1000 / 60) {
  clock.now += ms;
  for (const value of clock.values) {
    const { animation } = value;
    if (!animation) continue;
    const [current, done] = animation.step(clock.now);
    value.current = current;
    if (!done) continue;
    value.animation = null;
    animation.callback?.(true);
  }
}
const wait = (ms: number) => act(async () => {
  for (const until = clock.now + ms; clock.now < until;) frame();
});
const picture = () => JSON.stringify([...clock.styles.values()].map((style) => style()));
/** How far each set of drops has fallen, read back from its style. */
const falls = () => [...clock.styles.values()].map((style) => style() as { opacity?: number; transform?: object[] })
  .filter((style) => style.opacity !== undefined && style.transform?.length === 2)
  .map((style) => ((style.transform![1] as { translateY: number }).translateY + 8) / 16);
const setAppState = (state: string) => act(async () => {
  clock.appState.currentState = state;
  clock.appState.listeners.forEach((listener) => listener(state));
});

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
  clock.repeats = [];
  clock.appState.currentState = "active";
});
afterEach(async () => { await act(async () => renderer.unmount()); });

it.each(SKIES)("moves the %s sky for a while and then runs no animation", async (sky) => {
  await open({ sky });
  await wait(20_000);
  expect(running()).toBeGreaterThan(0);
  await wait(VISIT - 20_000);
  expect(running()).toBe(0);
});

it.each(SKIES)("ends the %s sky on the picture reduced motion shows", async (sky) => {
  await open({ sky });
  await wait(VISIT);
  const ended = picture();
  await act(async () => renderer.unmount());
  await open({ sky, active: false, moving: false });
  expect(picture()).toBe(ended);
});

it.each<[string, () => Promise<void>, () => Promise<void>]>([
  ["Today loses focus", () => update({ active: false }), () => update({})],
  ["App Lock covers it", () => update({ locked: true }), () => update({})],
  ["a modal covers it", () => update({ modal: true }), () => update({})],
  ["the app leaves the front", () => setAppState("background"), () => setAppState("active")],
])("stops when %s and starts again afterwards", async (_, leave, comeBack) => {
  await open();
  await wait(5_000);
  await leave();
  await wait(SETTLE);
  expect(running()).toBe(0);
  await comeBack();
  await wait(20_000);
  expect(running()).toBeGreaterThan(0);
  await wait(VISIT - 20_000);
  expect(running()).toBe(0);
});

it("starts again when the weather changes, also back to weather that is still fading", async () => {
  await open({ sky: "rain" });
  await wait(VISIT);
  await update({ sky: "sunny" });
  await wait(20_000);
  expect(running()).toBeGreaterThan(0);
  await update({ sky: "rain" });
  await wait(20_000);
  expect(running()).toBeGreaterThan(0);
  await wait(VISIT - 20_000);
  expect(running()).toBe(0);
});

it("does not start again when Today only draws again", async () => {
  await open();
  await wait(VISIT);
  await update({});
  expect(running()).toBe(0);
});

it("never moves under reduced motion", async () => {
  await open({ active: false, moving: false });
  await wait(SETTLE);
  await setAppState("background");
  await setAppState("active");
  expect(running()).toBe(0);
});

it("leaves nothing running or listening after unmount", async () => {
  await open();
  await wait(5_000);
  await act(async () => renderer.unmount());
  await wait(SETTLE);
  expect(running()).toBe(0);
  expect(clock.appState.listeners.size).toBe(0);
});

it("starts when the app comes to the front between the first render and the subscription", async () => {
  clock.appState.currentState = "background";
  function ComesToFront() {
    // Layout effects run before the subscription, so no listener hears this change.
    React.useLayoutEffect(() => {
      expect(clock.appState.listeners.size).toBe(0);
      clock.appState.currentState = "active";
    }, []);
    return today({});
  }
  await act(async () => { renderer = create(<ComesToFront />); });
  await wait(SETTLE);
  expect(running()).toBeGreaterThan(0);
});

it("waits while iOS launches as inactive and starts once the app is active", async () => {
  clock.appState.currentState = "inactive";
  await open();
  await wait(SETTLE);
  expect(running()).toBe(0);
  await setAppState("active");
  await wait(SETTLE);
  expect(running()).toBeGreaterThan(0);
});

it.each([null, "unknown"])("moves while the launch state is still %s", async (state) => {
  clock.appState.currentState = state;
  await open();
  await wait(SETTLE);
  expect(running()).toBeGreaterThan(0);
});

it.each([1_400, 2_100, 5_000])("keeps the drops half a beat apart after a stall of %i ms", async (stall) => {
  await open({ sky: "rain" });
  await wait(6_000);
  await act(async () => frame(stall));
  for (let i = 0; i < 120; i++) {
    await act(async () => frame());
    const [first, second] = falls();
    expect(Math.abs(first! - second!)).toBeCloseTo(0.5, 6);
  }
  await wait(VISIT);
  expect(running()).toBe(0);
});

it("moves the drops out of rest, between falls and back to rest without a jump", () => {
  const step = 0.001;
  for (const delay of [0, 0.5]) {
    expect(fallAt(0, delay)).toBe(0.5);
    expect(fallAt(1_000, delay)).toBe(0.5);
    for (let beats = 0; beats < 40; beats += step) {
      const moved = Math.abs(fallAt(beats + step, delay) - fallAt(beats, delay));
      // From 1 back to 0 a drop is invisible; anything else is at most the steady speed.
      expect(moved < step * 1.01 || moved > 1 - step * 2).toBe(true);
    }
  }
});

it.each([1, 10, 30])("eases interrupted rain to rest and starts it from there after %i frames away", async (away) => {
  // Moments across a whole fall of both sets, also just before a new fall starts.
  for (let moment = 6_000; moment < 7_300; moment += 90) {
    await open({ sky: "rain" });
    await wait(moment);
    let before = falls();
    const smooth = async (frames: number) => {
      for (let i = 0; i < frames; i++) {
        await act(async () => frame());
        const now = falls();
        now.forEach((fall, set) => {
          const from = before[set]!;
          // A drop fades out towards both ends of its fall, so only there it may start over.
          const visible = Math.min(from, 1 - from, fall, 1 - fall) > 0.02;
          if (visible) expect(Math.abs(fall - from)).toBeLessThan(0.1);
        });
        before = now;
      }
    };
    await setAppState("background");
    expect(falls()).toEqual(before);
    await smooth(away);
    await setAppState("active");
    await smooth(90);
    expect(running()).toBeGreaterThan(0);
    await act(async () => renderer.unmount());
  }
});

it("moves and then rests after a quick change of weather and back", async () => {
  await open({ sky: "rain" });
  await wait(5_000);
  await update({ sky: "sunny" });
  await wait(150);
  await update({ sky: "rain" });
  await wait(SETTLE);
  expect(falls()).toHaveLength(2);
  const start = falls();
  await wait(500);
  expect(falls()).not.toEqual(start);
  await wait(VISIT);
  expect(running()).toBe(0);
  expect(falls()).toEqual([0.5, 0.5]);
});

it("never asks for zero repeats, which Reanimated runs forever", async () => {
  await open({ sky: "storm" });
  await update({ sky: "partly" });
  expect(clock.repeats.length).toBeGreaterThan(0);
  expect(Math.min(...clock.repeats)).toBeGreaterThan(0);
  // Also when someone makes the sky move for much shorter than one cycle.
  expect(wholeCycles(1_000, 14_000)).toBe(1);
});
