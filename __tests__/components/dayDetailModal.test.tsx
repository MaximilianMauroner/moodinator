import React from "react";
import { act, create, type ReactTestRenderer } from "react-test-renderer";
import { expect, it, vi } from "vitest";
import type { MoodEntry } from "@db/types";

vi.mock("react-native", () => ({
  View: "View", Text: "Text", Modal: "Modal", Pressable: "Pressable", ScrollView: "ScrollView",
  useColorScheme: () => "dark",
  Platform: { OS: "android", select: (values: Record<string, unknown>) => values.android ?? values.default },
}));
vi.mock("@/lib/haptics", () => ({ haptics: { tap: vi.fn(), tick: vi.fn() } }));
vi.mock("@expo/vector-icons/Ionicons", () => ({ default: "Ionicons" }));

import { DayDetailModal } from "@/components/calendar/DayDetailModal";

it("distinguishes archived days with the same weekday, month and day in different years", async () => {
  Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });
  const headings: string[] = [];
  for (const year of [2020, 2026]) {
    let renderer!: ReactTestRenderer;
    await act(async () => {
      renderer = create(<DayDetailModal visible date={new Date(year, 9, 4)} entries={[]} onClose={vi.fn()} />);
    });
    try {
      const texts = renderer.root.findAll((node) => node.type === "Text");
      headings.push(texts[0]!.props.children);
      expect(texts.some((node) => node.props.children === "No entries")).toBe(true);
    } finally {
      await act(async () => renderer.unmount());
    }
  }
  expect(headings[0]).not.toBe(headings[1]);
  expect(headings[0]).toContain("2020");
  expect(headings[1]).toContain("2026");
});

it("lists where, with whom and doing what for a saved entry", async () => {
  Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });
  const entry: MoodEntry = {
    id: 1, mood: 3, timestamp: Date.UTC(2026, 9, 4, 12), utcOffsetMinutes: 0, note: null, emotions: [], energy: null,
    contextTags: [], contextWith: ["Partner"], contextDoing: ["Chores", "Screens"],
    moodScale: { version: 1, min: 0, max: 10, lowerIsBetter: true }, basedOnEntryId: null,
  };
  let renderer!: ReactTestRenderer;
  await act(async () => {
    renderer = create(<DayDetailModal visible date={new Date(2026, 9, 4)} entries={[entry]} onClose={vi.fn()} />);
  });
  try {
    const texts = renderer.root.findAll((node) => node.type === "Text").map((node) => [node.props.children].flat().join(""));
    expect(texts).toEqual(expect.arrayContaining(["#Partner", "#Chores", "#Screens"]));
  } finally {
    await act(async () => renderer.unmount());
  }
});

it("gives Close a 44 point target", async () => {
  Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });
  let renderer!: ReactTestRenderer;
  await act(async () => {
    renderer = create(<DayDetailModal visible date={new Date(2026, 9, 4)} entries={[]} onClose={vi.fn()} />);
  });
  try {
    const close = renderer.root.findByProps({ accessibilityLabel: "Close" });
    expect(close.props.className).toContain("min-h-[44px]");
    expect(close.props.className).toContain("min-w-[44px]");
  } finally {
    await act(async () => renderer.unmount());
  }
});
