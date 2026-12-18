import React from "react";
import { act, create } from "react-test-renderer";
import { expect, it, vi } from "vitest";

const store = vi.hoisted(() => {
  const state = {
    emotions: [],
    contexts: ["Home"],
    contextWithOptions: ["Partner"],
    contextDoingOptions: ["Resting"],
    quickEntryPrefs: { showEmotions: true, showContext: true, showEnergy: true, showNotes: true },
    showDetailedLabels: false,
    checkInHand: "right",
    setContexts: vi.fn(async (values: string[]) => { state.contexts = values; }),
    setContextWithOptions: vi.fn(async (values: string[]) => { state.contextWithOptions = values; }),
    setContextDoingOptions: vi.fn(async (values: string[]) => { state.contextDoingOptions = values; }),
  };
  const useSettingsStore = Object.assign(
    (select: (value: typeof state) => unknown) => select(state),
    { getState: () => state },
  );
  return { state, useSettingsStore };
});
vi.mock("@/shared/state/settingsStore", () => ({ useSettingsStore: store.useSettingsStore }));

import { useEntrySettings } from "@/hooks/useEntrySettings";

it("adds a context option to the list of the line it belongs to", async () => {
  let settings!: ReturnType<typeof useEntrySettings>;
  function Probe() {
    settings = useEntrySettings();
    return null;
  }
  await act(async () => {
    create(React.createElement(Probe));
  });

  await expect(settings.createContextOption(" Kids ", "with")).resolves.toEqual({ value: "Kids", created: true });
  expect(store.state.contextWithOptions).toEqual(["Partner", "Kids"]);
  await expect(settings.createContextOption("Reading", "doing")).resolves.toEqual({ value: "Reading", created: true });
  expect(store.state.contextDoingOptions).toEqual(["Resting", "Reading"]);
  await expect(settings.createContextOption("Gym")).resolves.toEqual({ value: "Gym", created: true });
  expect(store.state.contexts).toEqual(["Home", "Gym"]);

  // Another casing of an existing tag returns the stored one and saves nothing.
  store.state.setContextWithOptions.mockClear();
  await expect(settings.createContextOption("partner", "with")).resolves.toEqual({ value: "Partner", created: false });
  expect(store.state.setContextWithOptions).not.toHaveBeenCalled();
  await expect(settings.createContextOption("   ", "with")).resolves.toBeNull();
});
