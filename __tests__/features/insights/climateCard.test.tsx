import React from "react";
import { act, create, type ReactTestRenderer } from "react-test-renderer";
import { afterEach, describe, expect, it, vi } from "vitest";

import { ClimateCard } from "../../../src/features/insights/components/ClimateCard";
import type { DaypartMean } from "../../../src/features/insights/utils/rhythm";

const window = vi.hoisted(() => ({ fontScale: 1 }));

vi.mock("react-native", () => ({
  View: "View",
  Text: "Text",
  Platform: { select: () => undefined },
  useWindowDimensions: () => ({ width: 360, height: 800, scale: 3, fontScale: window.fontScale }),
}));
vi.mock("@expo/vector-icons/Ionicons", () => ({ default: "Ionicons" }));
vi.mock("@/components/ui/SurfaceCard", () => ({
  SurfaceCard: ({ children }: { children: React.ReactNode }) => children,
}));
vi.mock("@/constants/colors", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/constants/colors")>()),
  useThemeColors: () => ({ isDark: false, get: (token: string) => token }),
}));

const DAYPARTS: DaypartMean[] = [
  { daypart: "Morning", count: 20, mean: 5 },
  { daypart: "Midday", count: 11, mean: 7 },
  { daypart: "Evening", count: 0, mean: null },
  { daypart: "Night", count: 1, mean: 3 },
];

let renderer: ReactTestRenderer;

async function renderTexts(fontScale: number): Promise<string[]> {
  window.fontScale = fontScale;
  Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });
  await act(async () => {
    renderer = create(<ClimateCard averageMood={5.4} entryCount={32} dayparts={DAYPARTS} />);
  });
  return renderer.root.findAllByType("Text").map((node) => node.children.join(""));
}

afterEach(async () => {
  await act(async () => renderer.unmount());
});

describe("ClimateCard dayparts", () => {
  it("shows four columns with the rating and the count on separate lines at normal text size", async () => {
    const texts = await renderTexts(1);

    expect(texts).toContain("20 entries");
    expect(texts).not.toContain("Neutral 5 · 20 entries");
  });

  it("gives each daypart a full-width row at large text sizes so words do not break", async () => {
    const texts = await renderTexts(2);

    expect(texts).toContain("Neutral 5 · 20 entries");
    expect(texts).toContain("Positive 3 · 1 entry");
    expect(texts).toContain("No entries");
    expect(texts).not.toContain("20 entries");
  });
});
