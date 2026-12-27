import React from "react";
import { act, create, type ReactTestRenderer } from "react-test-renderer";
import { expect, it, vi } from "vitest";
import { CalendarDay } from "@/components/calendar/CalendarDay";

vi.mock("react-native", () => ({ View: "View", Text: "Text", Pressable: "Pressable" }));
vi.mock("@/constants/colors", () => ({ useThemeColors: () => ({ isDark: false, get: () => "black" }) }));
vi.mock("@/lib/haptics", () => ({ haptics: {} }));
vi.mock("@expo/vector-icons/Ionicons", () => ({ default: "Ionicons" }));

it("lets calendar days grow with the text size", async () => {
  Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });
  let renderer!: ReactTestRenderer;
  await act(async () => {
    renderer = create(<CalendarDay day={21} isToday onPress={vi.fn()} />);
  });
  try {
    const { style } = renderer.root.findByProps({ accessibilityRole: "button" }).props;
    expect(style.height).toBeUndefined();
    expect(style.minHeight).toBe(46);
  } finally {
    await act(async () => renderer.unmount());
  }
});
