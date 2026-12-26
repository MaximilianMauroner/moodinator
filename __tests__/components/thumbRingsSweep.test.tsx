import React, { useState } from "react";
import { act, create, type ReactTestRenderer } from "react-test-renderer";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { ThumbRings } from "@/components/entry/ThumbRings";
import {
  GATE_HOLD_MS,
  GATE_STEP_PAUSE_MS,
  RING_BOX,
  RING_RADIUS,
  energyAngle,
  moodAngle,
  ringPoint,
  type RingId,
  type RingLevels,
} from "@/components/entry/thumbRingGeometry";
import type { CheckInHand } from "@/lib/entrySettings";

type Touch = { id: number; x: number; y: number };
type TouchEvent = { changedTouches: Touch[]; allTouches: Touch[] };
type Manager = { activate: () => void; fail: () => void; end: () => void };

const mocks = vi.hoisted(() => ({
  down: undefined as ((event: TouchEvent, manager: Manager) => void) | undefined,
  move: undefined as ((event: TouchEvent) => void) | undefined,
  up: undefined as ((event: TouchEvent, manager: Manager) => void) | undefined,
  finalize: undefined as (() => void) | undefined,
  tick: vi.fn(),
  tap: vi.fn(),
  announce: vi.fn(),
}));
vi.mock("react-native-gesture-handler", () => {
  const pan = {
    manualActivation: () => pan,
    onTouchesDown: (handler: typeof mocks.down) => {
      mocks.down = handler;
      return pan;
    },
    onTouchesMove: (handler: typeof mocks.move) => {
      mocks.move = handler;
      return pan;
    },
    onTouchesUp: (handler: typeof mocks.up) => {
      mocks.up = handler;
      return pan;
    },
    onFinalize: (handler: typeof mocks.finalize) => {
      mocks.finalize = handler;
      return pan;
    },
  };
  return {
    Gesture: { Pan: () => pan },
    GestureDetector: ({ children }: { children: React.ReactNode }) => children,
  };
});
vi.mock("react-native-reanimated", async () => {
  const { useRef } = await import("react");
  return {
    default: { View: "View", createAnimatedComponent: (component: unknown) => component },
    Easing: { linear: (value: number) => value },
    runOnJS: (callback: unknown) => callback,
    useAnimatedProps: (props: () => unknown) => props(),
    useAnimatedStyle: (style: () => unknown) => style(),
    useSharedValue: (value: unknown) => useRef({ value }).current,
    withTiming: (value: number) => value,
  };
});
vi.mock("react-native-svg", () => ({
  default: "Svg",
  Circle: "Circle",
  Defs: "Defs",
  G: "G",
  Line: "Line",
  Path: "Path",
  Text: "SvgText",
  TextPath: "TextPath",
}));
vi.mock("react-native", () => ({
  View: "View",
  Text: "Text",
  Pressable: "Pressable",
  AccessibilityInfo: { announceForAccessibility: mocks.announce },
  Platform: { select: (values: Record<string, unknown>) => values.default },
}));
vi.mock("@/hooks/useReducedMotion", () => ({ useReducedMotion: () => true }));
vi.mock("@/hooks/useColorScheme", () => ({ useColorScheme: () => "light" }));
vi.mock("@/lib/haptics", () => ({ haptics: { tick: mocks.tick, tap: mocks.tap } }));

let renderer: ReactTestRenderer;
let hand: CheckInHand = "right";
const onChange = vi.fn<(levels: RingLevels) => void>();
const manager = { activate: vi.fn(), fail: vi.fn(), end: vi.fn() };

function Harness({ start, showEnergy }: { start: RingLevels; showEnergy: boolean }) {
  const [levels, setLevels] = useState(start);
  return (
    <ThumbRings
      levels={levels}
      showEnergy={showEnergy}
      hand={hand}
      onChange={(next) => {
        onChange(next);
        setLevels(next);
      }}
    />
  );
}

const byTestId = (testID: string) =>
  renderer.root.findAll((node) => node.props.testID === testID)[0]!;
const note = () => byTestId("check-in-level-note").props.children as string;
const moodWord = () => byTestId("check-in-mood-level").props.children as string;
const lastLevels = () => onChange.mock.calls.at(-1)?.[0];
/** Centre of the mood knob, in points. The mood knob is drawn after the energy knob. */
const moodKnob = () => {
  const knobs = renderer.root.findAll(
    (node) => typeof node.type === "string" && Array.isArray(node.props.style) && node.props.style[1]?.transform,
  );
  const [x, y] = knobs.at(-1)!.props.style[1].transform as [{ translateX: number }, { translateY: number }];
  return { x: x.translateX, y: y.translateY };
};
const moodPoint = (level: number) => ringPoint(RING_RADIUS.mood, moodAngle(level), hand);

async function mount(start: RingLevels, showEnergy = true) {
  await act(async () => {
    renderer = create(<Harness start={start} showEnergy={showEnergy} />);
  });
  const frame = renderer.root.findAll((node) => typeof node.props.onLayout === "function")[0]!;
  await act(async () =>
    frame.props.onLayout({ nativeEvent: { layout: { ...RING_BOX } } }),
  );
}
function at(ring: RingId, level: number): Touch {
  const angle = ring === "mood" ? moodAngle(level) : energyAngle(level);
  return { id: 1, ...ringPoint(RING_RADIUS[ring], angle, hand) };
}
const touchDown = (touch: Touch) =>
  act(async () => mocks.down!({ changedTouches: [touch], allTouches: [touch] }, manager));
const touchMove = (touch: Touch) =>
  act(async () => mocks.move!({ changedTouches: [touch], allTouches: [touch] }));
const lift = () => act(async () => mocks.finalize!());
const wait = (ms: number) => act(async () => vi.advanceTimersByTime(ms));
const step = (testID: string, actionName: "increment" | "decrement") =>
  act(async () => byTestId(testID).props.onAccessibilityAction({ nativeEvent: { actionName } }));

beforeEach(() => {
  Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });
  vi.useFakeTimers();
  hand = "right";
  onChange.mockClear();
  mocks.tick.mockClear();
  mocks.tap.mockClear();
  mocks.announce.mockClear();
  manager.activate.mockClear();
  manager.fail.mockClear();
  manager.end.mockClear();
});
afterEach(async () => {
  await act(async () => renderer.unmount());
  vi.useRealTimers();
});

it("takes only touches on a band", async () => {
  await mount({ mood: 4, energy: 6 });
  await touchDown({ id: 1, x: 20, y: 20 });
  expect(manager.fail).toHaveBeenCalledTimes(1);
  expect(manager.activate).not.toHaveBeenCalled();
  await touchMove(at("mood", 2));
  await lift();
  expect(onChange).not.toHaveBeenCalled();

  await touchDown(at("energy", 9));
  expect(manager.activate).toHaveBeenCalledTimes(1);
  expect(lastLevels()).toEqual({ mood: 4, energy: 9 });
});

it("ignores the energy band when the energy ring is off", async () => {
  await mount({ mood: 4, energy: 6 }, false);
  expect(byTestId("check-in-energy-ring")).toBeUndefined();
  await touchDown(at("energy", 9));
  expect(manager.fail).toHaveBeenCalledTimes(1);
  expect(onChange).not.toHaveBeenCalled();
});

it("follows a sweep with one tick per step and shows the description only after the lift", async () => {
  await mount({ mood: 5, energy: 6 });
  expect(note()).toBe("Neither good nor bad");
  await touchDown(at("mood", 4));
  await touchMove(at("mood", 3));
  await touchMove(at("mood", 3));
  expect(onChange.mock.calls.map(([levels]) => levels.mood)).toEqual([4, 3]);
  expect(mocks.tick).toHaveBeenCalledTimes(2);
  expect(mocks.tap).not.toHaveBeenCalled();
  expect(moodWord()).toBe("Positive");
  expect(note()).toBe("");
  await lift();
  expect(note()).toBe("Generally fine, occasional stress");
  expect(byTestId("check-in-mood-ring").props.accessibilityValue).toEqual({ text: "Positive" });
});

it("stops a sweep at Overwhelmed and crosses to Emergency only after the hold", async () => {
  await mount({ mood: 6, energy: 6 });
  await touchDown(at("mood", 7));
  await touchMove(at("mood", 10));
  expect(lastLevels()).toEqual({ mood: 8, energy: 6 });
  expect(moodKnob().x).toBeCloseTo(moodPoint(8).x);
  expect(moodKnob().y).toBeCloseTo(moodPoint(8).y);
  expect(note()).toBe("Hold here for a moment to go past Overwhelmed.");
  expect(mocks.tick).toHaveBeenCalledTimes(1);
  expect(mocks.tap).toHaveBeenCalledTimes(1);

  await wait(GATE_HOLD_MS - 1);
  expect(lastLevels()!.mood).toBe(8);
  await wait(1);
  expect(lastLevels()!.mood).toBe(10);
  expect(mocks.tap).toHaveBeenCalledTimes(2);
  expect(moodWord()).toBe("Emergency");
  expect(note()).toBe("");
  await touchMove(at("mood", 9));
  expect(lastLevels()!.mood).toBe(9);
  expect(note()).toBe("");
  await lift();
  expect(note()).toBe("Strong urge to end life; thoughts of action");
});

it("does not select Crisis from a quick tap past the gate", async () => {
  await mount({ mood: 2, energy: 6 });
  await touchDown(at("mood", 9));
  await wait(GATE_HOLD_MS - 50);
  await lift();
  await wait(GATE_HOLD_MS * 2);
  expect(onChange.mock.calls.map(([levels]) => levels.mood)).toEqual([8]);
  expect(note()).toBe("Hold here for a moment to go past Overwhelmed.");
  await wait(3000);
  expect(note()).toBe("Unable to function; tasks feel impossible");
});

it("restarts the hold when the thumb leaves the gate and comes back", async () => {
  await mount({ mood: 7, energy: 6 });
  await touchDown(at("mood", 9));
  await wait(GATE_HOLD_MS - 100);
  await touchMove(at("mood", 7));
  expect(note()).toBe("");
  await wait(200);
  expect(lastLevels()!.mood).toBe(7);
  await touchMove(at("mood", 9));
  await wait(GATE_HOLD_MS - 1);
  expect(lastLevels()!.mood).toBe(8);
  await wait(1);
  expect(lastLevels()!.mood).toBe(9);
});

it("moves freely past the gate when the mood is already there", async () => {
  await mount({ mood: 9, energy: 6 });
  await touchDown(at("mood", 10));
  expect(lastLevels()!.mood).toBe(10);
  expect(mocks.tap).not.toHaveBeenCalled();
});

it("steps each ring with accessibility actions and stops repeated steps at the gate", async () => {
  await mount({ mood: 7, energy: 9 });
  await wait(GATE_STEP_PAUSE_MS);
  await step("check-in-energy-ring", "increment");
  await step("check-in-energy-ring", "increment");
  expect(lastLevels()).toEqual({ mood: 7, energy: 10 });
  expect(byTestId("check-in-energy-ring").props.accessibilityValue).toEqual({ text: "Wired energy" });

  await step("check-in-mood-ring", "increment");
  expect(lastLevels()!.mood).toBe(6);
  await step("check-in-mood-ring", "decrement");
  await step("check-in-mood-ring", "decrement");
  expect(lastLevels()!.mood).toBe(8);
  await step("check-in-mood-ring", "decrement");
  await wait(GATE_STEP_PAUSE_MS - 1);
  await step("check-in-mood-ring", "decrement");
  expect(lastLevels()!.mood).toBe(8);
  expect(note()).toBe("Pause, then repeat to go past Overwhelmed.");
  expect(mocks.announce).toHaveBeenCalledWith("Pause, then repeat to go past Overwhelmed.");

  await wait(GATE_STEP_PAUSE_MS);
  await step("check-in-mood-ring", "decrement");
  expect(lastLevels()!.mood).toBe(9);
  expect(byTestId("check-in-mood-ring").props.accessibilityValue).toEqual({ text: "Crisis" });
});

it("reads the mirrored rings for the left hand", async () => {
  hand = "left";
  await mount({ mood: 4, energy: 6 });
  await touchDown(at("mood", 1));
  expect(lastLevels()).toEqual({ mood: 1, energy: 6 });
  await lift();
  const leftTouch = at("mood", 1);
  hand = "right";
  await act(async () => renderer.update(<Harness start={{ mood: 4, energy: 6 }} showEnergy />));
  onChange.mockClear();
  await touchDown(leftTouch);
  expect(onChange).not.toHaveBeenCalled();
});

it("ends the sweep when a second finger joins, so the hold cannot finish", async () => {
  await mount({ mood: 6, energy: 6 });
  await touchDown(at("mood", 7));
  await touchMove(at("mood", 10));
  expect(lastLevels()!.mood).toBe(8);

  const second = { ...at("mood", 3), id: 2 };
  await act(async () =>
    mocks.down!({ changedTouches: [second], allTouches: [at("mood", 10), second] }, manager),
  );
  expect(manager.end).toHaveBeenCalledTimes(1);
  await wait(GATE_HOLD_MS * 2);
  expect(lastLevels()!.mood).toBe(8);
});

it("ends the sweep when the tracked finger lifts", async () => {
  await mount({ mood: 6, energy: 6 });
  await touchDown(at("mood", 7));
  await touchMove(at("mood", 10));
  const first = at("mood", 10);
  await act(async () => mocks.up!({ changedTouches: [first], allTouches: [] }, manager));
  expect(manager.end).toHaveBeenCalledTimes(1);
  await wait(GATE_HOLD_MS * 2);
  expect(lastLevels()!.mood).toBe(8);
});

it.each([
  ["mood", 4, 3, { mood: 3, energy: 6 }],
  ["mood", 4, 5, { mood: 5, energy: 6 }],
  ["energy", 4, 5, { mood: 6, energy: 5 }],
  ["energy", 4, 3, { mood: 6, energy: 3 }],
] as const)("takes the %s level under the finger as it lifts, from %d to %d", async (ring, from, to, levels) => {
  await mount({ mood: 6, energy: 6 });
  await touchDown(at(ring, from));
  await act(async () => mocks.up!({ changedTouches: [at(ring, to)], allTouches: [] }, manager));
  expect(lastLevels()).toEqual(levels);
  expect(manager.end).toHaveBeenCalledTimes(1);
});

it.each(["mood", "energy"] as const)("keeps the last %s level and ends when the lift has no usable position", async (ring) => {
  const lifts: Partial<Touch>[] = [{}, { x: Number.NaN, y: Number.NaN }, { ...at(ring, 2), y: undefined }, { ...at(ring, 2), x: Infinity }];
  for (const position of lifts) {
    manager.end.mockClear();
    onChange.mockClear();
    await mount({ mood: 6, energy: 6 });
    await touchDown(at(ring, 5));
    await act(async () => mocks.up!({ changedTouches: [{ ...position, id: 1 } as Touch], allTouches: [] }, manager));
    expect(onChange.mock.calls.map(([levels]) => levels[ring])).toEqual([5]);
    expect(manager.end).toHaveBeenCalledTimes(1);
    await act(async () => renderer.unmount());
  }
  await mount({ mood: 6, energy: 6 });
});

it("keeps the last level and ends when the rings lose their size before the lift", async () => {
  await mount({ mood: 6, energy: 6 });
  await touchDown(at("energy", 5));
  const frame = renderer.root.findAll((node) => typeof node.props.onLayout === "function")[0]!;
  await act(async () => frame.props.onLayout({ nativeEvent: { layout: { width: 0, height: 0 } } }));
  await act(async () => mocks.up!({ changedTouches: [at("energy", 8)], allTouches: [] }, manager));
  expect(lastLevels()).toEqual({ mood: 6, energy: 5 });
  expect(manager.end).toHaveBeenCalledTimes(1);
});

it("stops at the gate when the finger lifts past it without a hold", async () => {
  await mount({ mood: 6, energy: 6 });
  await touchDown(at("mood", 7));
  await act(async () => mocks.up!({ changedTouches: [at("mood", 10)], allTouches: [] }, manager));
  await wait(GATE_HOLD_MS * 2);
  expect(lastLevels()!.mood).toBe(8);
  expect(moodKnob().x).toBeCloseTo(moodPoint(8).x);
});

it("takes a newly loaded value for the ring that is not being swept", async () => {
  function Loading() {
    const [levels, setLevels] = useState<RingLevels>({ mood: 5, energy: 5 });
    loadEntry = () => setLevels((current) => ({ ...current, energy: 2 }));
    return (
      <ThumbRings
        levels={levels}
        hand={hand}
        onChange={(next) => {
          onChange(next);
          setLevels(next);
        }}
      />
    );
  }
  let loadEntry = () => {};
  await act(async () => {
    renderer = create(<Loading />);
  });
  const frame = renderer.root.findAll((node) => typeof node.props.onLayout === "function")[0]!;
  await act(async () => frame.props.onLayout({ nativeEvent: { layout: { ...RING_BOX } } }));

  await touchDown(at("mood", 5));
  await act(async () => loadEntry());
  await touchMove(at("mood", 4));
  expect(lastLevels()).toEqual({ mood: 4, energy: 2 });
});

it("gives the two rings screen-reader frames that do not overlap", async () => {
  for (const side of ["right", "left"] as const) {
    hand = side;
    await mount({ mood: 5, energy: 5 });
    const a = byTestId("check-in-mood-ring").props.style;
    const b = byTestId("check-in-energy-ring").props.style;
    const overlapX = Math.min(a.left + a.width, b.left + b.width) - Math.max(a.left, b.left);
    const overlapY = Math.min(a.top + a.height, b.top + b.height) - Math.max(a.top, b.top);
    expect(overlapX > 0 && overlapY > 0, side).toBe(false);
    expect(a.height).toBeGreaterThan(44);
    await act(async () => renderer.unmount());
  }
  hand = "right";
  await mount({ mood: 5, energy: 5 });
});

