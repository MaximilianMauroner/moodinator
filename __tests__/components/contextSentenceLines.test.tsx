import React, { createRef } from "react";
import { act, create, type ReactTestRenderer } from "react-test-renderer";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  ContextSentenceLines,
  type ContextSentenceLinesHandle,
  type ContextValues,
} from "@/components/entry/ContextSentenceLines";

const motion = vi.hoisted(() => ({ reduced: false }));

vi.mock("expo-haptics", () => ({
  selectionAsync: vi.fn(async () => {}),
  performAndroidHapticsAsync: vi.fn(async () => {}),
  impactAsync: vi.fn(async () => {}),
  ImpactFeedbackStyle: { Light: "light" },
  AndroidHaptics: { Gesture_End: "gesture-end", Context_Click: "context-click" },
}));
vi.mock("react-native", () => ({
  View: "View",
  Text: "Text",
  Pressable: "Pressable",
  ScrollView: "ScrollView",
  StyleSheet: { create: <T,>(styles: T) => styles, absoluteFill: {} },
  Platform: { OS: "android", Version: 35, select: (v: Record<string, unknown>) => v.android ?? v.default },
  useColorScheme: () => "dark",
  AccessibilityInfo: {
    addEventListener: () => ({ remove: () => {} }),
    isReduceMotionEnabled: async () => motion.reduced,
  },
}));
vi.mock("react-native-reanimated", () => ({
  default: { View: "AnimatedView" },
  useAnimatedStyle: (style: () => unknown) => style(),
  withTiming: (value: number) => value,
  useReducedMotion: () => motion.reduced,
}));

const OPTIONS = {
  at: ["Home", "Work", "Gym"],
  with: ["Alone", "Partner", "Family"],
  doing: ["Resting", "Chores", "Screens"],
};

let renderer: ReactTestRenderer;
const scrollTo = vi.fn();

async function render(values: ContextValues, extra: Partial<React.ComponentProps<typeof ContextSentenceLines>> = {}) {
  const onChange = vi.fn();
  const ref = createRef<ContextSentenceLinesHandle>();
  await act(async () => {
    renderer = create(
      <ContextSentenceLines ref={ref} options={OPTIONS} values={values} onChange={onChange} {...extra} />,
      { createNodeMock: () => ({ scrollTo }) }
    );
  });
  return { onChange, ref };
}

const host = (id: string) =>
  renderer.root.find((node) => node.props.testID === id && typeof node.type === "string");

const texts = () =>
  renderer.root
    .findAllByType("Text" as unknown as React.ComponentType)
    .flatMap((node) => node.children)
    .filter((child): child is string => typeof child === "string");

/** Reports native layout: each word 100 pt wide, 16 pt apart, in a 300 pt line. */
async function measure() {
  await act(async () => {
    for (const scroller of renderer.root.findAll((node) => node.type === "ScrollView")) {
      scroller.props.onLayout({ nativeEvent: { layout: { width: 300 } } });
    }
    for (const [line, words] of Object.entries(OPTIONS)) {
      words.forEach((word, index) => {
        host(`context-word-${line}-${word}`).props.onLayout({
          nativeEvent: { layout: { x: index * 116, width: 100 } },
        });
      });
    }
  });
}

const SET: ContextValues = { at: "Home", with: "Partner", doing: "Resting" };

beforeEach(() => {
  motion.reduced = false;
  scrollTo.mockClear();
  Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });
});

afterEach(async () => {
  vi.useRealTimers();
  if (renderer) await act(async () => renderer.unmount());
});

describe("ContextSentenceLines", () => {
  it("reads as a sentence, with custom tags as the plain lowercase word", async () => {
    await render({ at: "Gym", with: "Partner", doing: "Chores" });

    const shown = texts();
    for (const part of ["I'm", "gym", "with", "my partner", "and", "doing chores", "at home"]) {
      expect(shown).toContain(part);
    }
  });

  it("uses a caller's phrase function", async () => {
    await render(SET, { phrase: (line, tag) => `${line}:${tag}` });

    expect(texts()).toContain("with:Partner");
  });

  it("makes each line an adjustable control", async () => {
    const { onChange } = await render(SET);
    const line = host("context-line-at");

    expect(line.props.accessibilityRole).toBe("adjustable");
    expect(line.props.accessibilityLabel).toBe("Where you are");
    expect(line.props.accessibilityValue).toEqual({ text: "at home" });

    await act(async () => line.props.onAccessibilityAction({ nativeEvent: { actionName: "increment" } }));
    expect(onChange).toHaveBeenCalledWith("at", "Work");

    // Unset sits before the first word.
    onChange.mockClear();
    await act(async () => line.props.onAccessibilityAction({ nativeEvent: { actionName: "decrement" } }));
    expect(onChange).toHaveBeenCalledExactlyOnceWith("at", null);
  });

  it("reports an unset line, and sets it from the first word", async () => {
    const { onChange } = await render({ ...SET, with: null });
    const line = host("context-line-with");

    expect(line.props.accessibilityValue).toEqual({ text: "Not set" });
    await act(async () => line.props.onAccessibilityAction({ nativeEvent: { actionName: "increment" } }));
    expect(onChange).toHaveBeenCalledWith("with", "Alone");
  });

  it("picks a word when it is tapped", async () => {
    const { onChange } = await render(SET);

    await act(async () => host("context-word-doing-Screens").props.onPress());

    expect(onChange).toHaveBeenCalledWith("doing", "Screens");
  });

  it("clears a line when its chosen word is tapped", async () => {
    const { onChange } = await render(SET);

    await act(async () => host("context-word-doing-Resting").props.onPress());

    expect(onChange).toHaveBeenCalledExactlyOnceWith("doing", null);
  });

  it("lets a tap during a spin win, and highlights the tapped word", async () => {
    vi.useFakeTimers();
    const { onChange, ref } = await render(SET);
    await measure();

    act(() => ref.current!.spinTo({ at: "Gym" }));
    await act(async () => vi.advanceTimersByTime(200));
    // The reel is passing Gym when the tap lands on Work.
    await act(async () =>
      host("context-line-at")
        .findByType("ScrollView" as unknown as React.ComponentType)
        .props.onScroll({ nativeEvent: { contentOffset: { x: 232 } } })
    );
    await act(async () => host("context-word-at-Work").props.onPress());
    await act(async () =>
      renderer.update(
        <ContextSentenceLines ref={ref} options={OPTIONS} values={{ ...SET, at: "Work" }} onChange={onChange} />
      )
    );
    await act(async () => vi.advanceTimersByTime(2000));

    expect(onChange.mock.calls).toEqual([["at", "Work"]]);
    const active = renderer.root.findAll(
      (node) => typeof node.props.testID === "string" && node.props.testID.startsWith("context-word-at-") && node.props.active
    );
    expect(active.map((node) => node.props.testID)).toEqual(["context-word-at-Work"]);
  });

  it("picks the saved word when it is tapped during a spin", async () => {
    vi.useFakeTimers();
    const { onChange, ref } = await render(SET);
    await measure();

    act(() => ref.current!.spinTo({ at: "Gym" }));
    await act(async () => vi.advanceTimersByTime(200));
    await act(async () => host("context-word-at-Home").props.onPress());
    await act(async () => vi.advanceTimersByTime(2000));

    expect(onChange).not.toHaveBeenCalled();
  });

  it("ends a spin when an accessibility step meets the end of the line", async () => {
    vi.useFakeTimers();
    const { onChange, ref } = await render({ ...SET, at: "Gym" });
    await measure();

    act(() => ref.current!.spinTo({ at: "Home" }));
    await act(async () =>
      host("context-line-at").props.onAccessibilityAction({ nativeEvent: { actionName: "increment" } })
    );
    await act(async () => vi.advanceTimersByTime(2000));

    expect(onChange).not.toHaveBeenCalled();
  });

  it("keeps a saved tag that settings no longer offer", async () => {
    await render({ ...SET, at: "Library" });

    expect(texts()).toContain("library");
    expect(host("context-line-at").props.accessibilityValue).toEqual({ text: "library" });
  });

  it("puts the chosen word at the start of its line", async () => {
    await render({ ...SET, doing: "Screens" });
    await measure();

    expect(scrollTo).toHaveBeenCalledWith({ x: 232, animated: false });
  });

  it("spins to the usual values, landing the top line first", async () => {
    vi.useFakeTimers();
    const { onChange, ref } = await render(SET);
    await measure();
    scrollTo.mockClear();

    act(() => ref.current!.spinTo({ at: "Work", with: "Family", doing: "Chores" }));

    // Every line first runs to its last word, then turns back.
    await act(async () => vi.advanceTimersByTime(250));
    expect(scrollTo).toHaveBeenCalledWith({ x: 232, animated: true });

    await act(async () => vi.advanceTimersByTime(850)); // 1100 ms
    expect(onChange.mock.calls).toEqual([["at", "Work"]]);

    await act(async () => vi.advanceTimersByTime(280)); // 1380 ms
    expect(onChange.mock.calls).toEqual([["at", "Work"], ["with", "Family"]]);

    await act(async () => vi.advanceTimersByTime(280)); // 1660 ms
    expect(onChange.mock.calls).toEqual([["at", "Work"], ["with", "Family"], ["doing", "Chores"]]);
  });

  it("lands at once when motion is reduced, and ignores values a line lacks", async () => {
    motion.reduced = true;
    const { onChange, ref } = await render(SET);
    await measure();

    act(() => ref.current!.spinTo({ at: "Work", with: "Somebody" }));

    expect(onChange.mock.calls).toEqual([["at", "Work"]]);
  });
});
