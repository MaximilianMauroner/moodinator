import React from "react";
import { act, create, type ReactTestRenderer } from "react-test-renderer";
import { afterEach, describe, expect, it, vi } from "vitest";

import { createMockMoodEntry } from "../../db/mockClient";
import { WeekdaySummaryCard } from "../../../src/features/insights/components/WeekdaySummaryCard";
import { calculateWeekdayComparison } from "../../../src/features/insights/utils/weekdayComparison";

vi.mock("react-native", () => ({
  View: "View",
  Text: "Text",
  Platform: { select: () => undefined },
}));
vi.mock("@/constants/colors", () => ({
  useThemeColors: () => ({ isDark: true, get: (token: string) => token }),
}));
vi.mock("@/components/ui/SurfaceCard", () => ({
  SurfaceCard: ({ children }: { children: React.ReactNode }) => <>{children}</>,
}));

function entries(dayOfMonth: number, moods: number[]) {
  return moods.map((mood) =>
    createMockMoodEntry({
      mood,
      timestamp: Date.UTC(2026, 8, dayOfMonth, 12),
      utcOffsetMinutes: 0,
    }),
  );
}

let renderer: ReactTestRenderer;

async function render(moods: ReturnType<typeof entries>) {
  Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });
  await act(async () => {
    renderer = create(<WeekdaySummaryCard comparison={calculateWeekdayComparison(moods)} />);
  });
  const labels = renderer.root
    .findAll((node) => typeof node.type === "string" && typeof node.props.accessibilityLabel === "string")
    .map((node) => node.props.accessibilityLabel as string);
  const text = renderer.root
    .findAllByType("Text")
    .map((node) => node.children.join(""))
    .join(" | ");
  return { labels, text };
}

afterEach(async () => {
  await act(async () => renderer.unmount());
});

describe("WeekdaySummaryCard", () => {
  it("asks for entries on two weekdays when there are none", async () => {
    const { labels, text } = await render([]);

    expect(text).toContain("Log entries on two different weekdays to compare them.");
    expect(labels).toEqual(["Your week. Log entries on two different weekdays to compare them."]);
  });

  it("does not compare a single weekday with itself", async () => {
    const { labels, text } = await render(entries(7, [2, 4]));

    expect(text).toContain("All entries so far are on Mondays. Log on another weekday to compare them.");
    expect(text).not.toContain("best");
    expect(text).not.toContain("3.0");
    expect(labels).toHaveLength(1);
    expect(labels[0]).toContain("All entries so far are on Mondays.");
  });

  it("states the best day, the most difficult day and the weekend difference in sentences", async () => {
    const { labels, text } = await render([
      ...entries(6, [7, 8]),
      ...entries(8, [2, 2, 3]),
      ...entries(10, [5]),
    ]);

    expect(text).toContain("Tuesdays are best, Sundays most difficult");
    expect(text).toContain("Weekends average 7.5 and weekdays 3.0. Weekends are 4.5 points more difficult.");
    expect(labels[0]).toBe(
      "Your week. Tuesdays are best, with an average of 2.3 across 3 entries. " +
        "Sundays are most difficult, with an average of 7.5 across 2 entries. " +
        "Weekends average 7.5 and weekdays 3.0. Weekends are 4.5 points more difficult. " +
        "Lower ratings are better.",
    );
    expect(labels.slice(1)).toEqual([
      "Sunday: average 7.5, 2 entries",
      "Tuesday: average 2.3, 3 entries",
      "Thursday: average 5.0, 1 entry",
    ]);
  });

  it("calls a lower weekend average better", async () => {
    const { labels } = await render([...entries(12, [2]), ...entries(9, [6])]);

    expect(labels[0]).toContain("Weekends average 2.0 and weekdays 6.0. Weekends are 4.0 points better.");
  });

  it("does not name a best day when every weekday averages the same", async () => {
    const { labels, text } = await render([...entries(7, [4]), ...entries(9, [4, 4])]);

    expect(text).toContain("Every logged weekday averages 4.0");
    expect(text).not.toContain("are best");
    expect(labels[0]).toBe(
      "Your week. Every logged weekday averages 4.0. " +
        "All entries are on weekdays, so there is no weekend average yet. " +
        "Lower ratings are better.",
    );
  });

  it("explains a missing weekday average when all entries are on the weekend", async () => {
    const { text } = await render([...entries(6, [3]), ...entries(12, [5])]);

    expect(text).toContain("Sundays are best, Saturdays most difficult");
    expect(text).toContain("All entries are on weekends, so there is no weekday average yet.");
  });
});
