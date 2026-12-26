import React from "react";
import { act, create, type ReactTestRenderer } from "react-test-renderer";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => {
  const lockState = {
    hydrated: true,
    hydrationError: null,
    captureReady: true,
    captureError: null as string | null,
    hydrate: () => {},
    isEnabled: true,
    isLocked: false,
    lock: () => {},
  };
  return { count: vi.fn(), onboarded: true, platform: "ios", previous: vi.fn(), registered: vi.fn(), choice: vi.fn(), save: vi.fn(), register: vi.fn(), protect: vi.fn(), lockState, appStateListener: null as ((state: string) => void) | null };
});

vi.mock("react-native", () => ({
  Modal: "Modal", View: "View", Text: "Text", Pressable: "Pressable", ScrollView: "ScrollView",
  ActivityIndicator: "ActivityIndicator",
  StyleSheet: { create: (styles: unknown) => styles, absoluteFill: {} },
  Platform: { get OS() { return mocks.platform; }, select: (values: Record<string, unknown>) => values.ios ?? values.default },
  useWindowDimensions: () => ({ width: 393, height: 851, fontScale: 1 }),
  AccessibilityInfo: { setAccessibilityFocus: vi.fn() },
  findNodeHandle: () => 42,
  AppState: {
    addEventListener: (_event: string, listener: (state: string) => void) => {
      mocks.appStateListener = listener;
      return { remove: vi.fn() };
    },
  },
}));
vi.mock("expo-router", () => ({
  Stack: "Stack",
  useNavigationContainerRef: () => ({ isReady: () => true, addListener: vi.fn() }),
  useRouter: () => ({ replace: vi.fn() }),
}));
vi.mock("expo-status-bar", () => ({ StatusBar: "StatusBar" }));
vi.mock("expo-constants", () => ({ default: { expoConfig: { extra: {} } } }));
vi.mock("@expo/vector-icons/Ionicons", () => ({ default: "Ionicons" }));
vi.mock("react-native-gesture-handler", () => ({ GestureHandlerRootView: "GestureHandlerRootView" }));
vi.mock("react-native-safe-area-context", () => ({ SafeAreaView: "SafeAreaView" }));
vi.mock("@db/db", () => ({ getMoodCount: mocks.count }));
vi.mock("@db/backup", () => ({ keepExistingBackupsOutOfICloud: mocks.protect,
  getAutomaticBackupChoice: mocks.choice, setAutomaticBackupsAllowed: mocks.save,
  hasPreviousBackup: mocks.previous }));
vi.mock("@db/backgroundBackup", () => ({ registerBackgroundBackupTask: mocks.register, isBackupTaskRegistered: mocks.registered }));
vi.mock("@/features/appLock", () => ({ LockScreen: "LockScreen", useAppLockStore: () => mocks.lockState }));
vi.mock("@/features/onboarding", () => ({
  OnboardingScreen: "OnboardingScreen",
  useOnboardingStore: () => ({ hydrated: true, hydrate: () => {}, hasCompletedOnboarding: mocks.onboarded }),
}));
vi.mock("@/components/ui/AppToaster", () => ({ AppToaster: "AppToaster" }));
vi.mock("@/shared/state/settingsStore", () => ({ useSettingsStore: () => ({ hydrated: true, hydrate: () => {} }) }));
vi.mock("@/hooks/useColorScheme", () => ({ useColorScheme: () => "dark" }));
vi.mock("@/hooks/useReducedMotion", () => ({ useReducedMotion: () => false }));
vi.mock("@/services/bootstrapService", () => ({ runAppBootstrap: () => Promise.resolve({ status: "ready" }) }));
vi.mock("@/hooks/useNotifications", () => ({ startPendingReminderNavigation: vi.fn(), useNotifications: vi.fn() }));
vi.mock("../../src/app/global.css", () => ({}));

import Layout from "@/app/_layout";
import { Alert } from "@/components/ui/AppAlert";

let renderer: ReactTestRenderer;
const alertModal = () => renderer.root.findByType("Modal");
const alertTitles = () =>
  renderer.root.findAllByProps({ accessibilityRole: "header" }).map((node) => node.props.children);

async function rerender() {
  await act(async () => renderer.update(<Layout />));
}

beforeEach(async () => {
  Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });
  vi.stubGlobal("requestAnimationFrame", (callback: FrameRequestCallback) => { callback(0); return 1; });
  vi.stubGlobal("cancelAnimationFrame", vi.fn());
  mocks.count.mockResolvedValue(0);
  mocks.onboarded = true;
  mocks.platform = "ios";
  mocks.save.mockReset().mockImplementation(async (allowed: boolean) => { mocks.choice.mockResolvedValue(allowed); });
  mocks.previous.mockResolvedValue(false);
  mocks.registered.mockResolvedValue(true);
  mocks.choice.mockResolvedValue(false);
  mocks.protect.mockResolvedValue(undefined);
  mocks.register.mockResolvedValue(undefined);
  mocks.lockState.isLocked = false;
  mocks.lockState.captureReady = true;
  mocks.lockState.captureError = null;
  mocks.lockState.lock = () => { mocks.lockState.isLocked = true; };
  await act(async () => {
    renderer = create(<Layout />);
  });
});

afterEach(async () => {
  await act(async () => renderer.unmount());
  vi.unstubAllGlobals();
});

describe("root layout app alert behind App Lock", () => {
  it("closes an open alert without its fade while locked and shows it again after unlock", async () => {
    await act(async () => Alert.alert("Delete \"Therapy check-in\"?", "This reminder will stop.", [
      { text: "Cancel", style: "cancel" },
      { text: "Delete", style: "destructive" },
    ]));
    expect(alertModal().props).toMatchObject({ visible: true, animationType: "fade" });

    await act(async () => mocks.appStateListener?.("background"));
    await rerender();

    expect(alertModal().props).toMatchObject({ visible: false, animationType: "none" });

    mocks.lockState.isLocked = false;
    await rerender();

    expect(alertModal().props).toMatchObject({ visible: true, animationType: "fade" });
    expect(alertTitles()).toEqual(["Delete \"Therapy check-in\"?"]);
  });

  it("hides private windows during capture updates without discarding the alert", async () => {
    await act(async () => Alert.alert("Private reminder", "Saved detail"));
    mocks.lockState.captureReady = false;
    await rerender();
    expect(alertModal().props).toMatchObject({ visible: false, animationType: "none" });

    mocks.lockState.captureReady = true;
    await rerender();
    expect(alertModal().props.visible).toBe(true);
    expect(alertTitles()).toEqual(["Private reminder"]);
  });

  it("shows truthful recovery and keeps alerts hidden after a capture API failure", async () => {
    await act(async () => Alert.alert("Private reminder", "Saved detail"));
    mocks.lockState.captureReady = false;
    mocks.lockState.captureError = "Capture protection could not be applied.";
    await rerender();

    expect(alertModal().props.visible).toBe(false);
    expect(alertTitles()).toContain("App lock needs attention");
    expect(renderer.root.findAllByType("Text").map((node) => node.props.children).join(" "))
      .toContain("Capture protection could not be applied. Your private content remains hidden.");
  });
});

describe("backup prompts on launch", () => {
  async function relaunch() {
    await act(async () => renderer.unmount());
    await act(async () => { renderer = create(<Layout />); });
  }

  const invitation = "Turn on automatic backups?";
  function newUser(count: number) {
    mocks.choice.mockResolvedValue(null);
    mocks.registered.mockResolvedValue(false);
    mocks.count.mockResolvedValue(count);
  }

  it.each([["Turn On", true], ["Keep Off", false]] as const)("asks once after three entries and remembers %s", async (label, allowed) => {
    newUser(2);
    await relaunch();
    expect(alertTitles()).not.toContain(invitation);
    mocks.count.mockResolvedValue(3);
    await relaunch();
    expect(alertTitles()).toEqual([invitation]);
    expect(mocks.register).not.toHaveBeenCalled();
    expect(mocks.save).not.toHaveBeenCalled();
    await act(async () => renderer.root.findByProps({ accessibilityLabel: label }).props.onPress());
    expect(mocks.save).toHaveBeenCalledExactlyOnceWith(allowed);
    expect(mocks.register).toHaveBeenCalledTimes(allowed ? 1 : 0);
    await relaunch();
    expect(alertTitles()).not.toContain(invitation);
  });

  it("skips the entire onboarding launch even if three entries are already present", async () => {
    newUser(3);
    mocks.onboarded = false;
    await relaunch();
    mocks.onboarded = true;
    await rerender();
    expect(alertTitles()).not.toContain(invitation);
    await relaunch();
    expect(alertTitles()).toEqual([invitation]);
  });

  it("waits behind an existing dialog", async () => {
    newUser(4);
    mocks.protect.mockRejectedValueOnce(new Error("unavailable"));
    await relaunch();
    expect(alertTitles()).toEqual(["Backup protection unavailable"]);
    await act(async () => renderer.root.findByProps({ accessibilityLabel: "Later" }).props.onPress());
    expect(alertTitles()).toEqual([invitation]);
  });

  it.each([true, false])("respects an existing Settings choice of %s", async (choice) => {
    newUser(5);
    mocks.choice.mockResolvedValue(choice);
    await relaunch();
    expect(alertTitles()).not.toContain(invitation);
    expect(mocks.count).not.toHaveBeenCalled();
  });

  it.each(["registration", "storage"])("stays off after Turn On fails during %s", async (failure) => {
    newUser(3);
    const failingStep = failure === "registration" ? mocks.register : mocks.save;
    failingStep.mockRejectedValueOnce(new Error("unavailable"));
    await relaunch();
    await act(async () => renderer.root.findByProps({ accessibilityLabel: "Turn On" }).props.onPress());
    expect(mocks.save).toHaveBeenLastCalledWith(false);
    expect(alertTitles()).toEqual(["Automatic backups are paused"]);
    await relaunch();
    expect(alertTitles()).toEqual([]);
  });

  it("waits for unlock and respects a Settings change before the count returns", async () => {
    newUser(3);
    mocks.lockState.isLocked = true;
    await relaunch();
    expect(mocks.count).not.toHaveBeenCalled();
    mocks.count.mockImplementationOnce(async () => {
      mocks.choice.mockResolvedValue(false);
      return 3;
    });
    mocks.lockState.isLocked = false;
    await rerender();
    expect(mocks.count).toHaveBeenCalledOnce();
    expect(alertTitles()).toEqual([]);
  });

  it("leaves Android on its existing folder-based schedule", async () => {
    newUser(5);
    mocks.platform = "android";
    await relaunch();
    expect(alertTitles()).not.toContain(invitation);
    expect(mocks.register).toHaveBeenCalledOnce();
    expect(mocks.count).not.toHaveBeenCalled();
  });

  it.each([["Turn On", true], ["Keep Off", false]] as const)("asks about a paused schedule and saves %s", async (label, allowed) => {
    mocks.choice.mockResolvedValue(null);
    await relaunch();
    expect(alertTitles()).toContain("Automatic backups are paused");
    await act(async () => renderer.root.findByProps({ accessibilityLabel: label }).props.onPress());
    expect(mocks.save).toHaveBeenCalledWith(allowed);
    if (allowed) expect(mocks.register).toHaveBeenCalled();
  });

  it("leaves a fresh install off and asks before resuming after an earlier copy", async () => {
    mocks.choice.mockResolvedValue(null);
    mocks.registered.mockResolvedValue(false);
    await relaunch();
    expect(alertTitles()).not.toContain("Automatic backups are paused");
    mocks.previous.mockResolvedValue(true);
    await relaunch();
    expect(alertTitles()).toContain("Automatic backups are paused");
    expect(mocks.register).not.toHaveBeenCalled();
    expect(mocks.save).not.toHaveBeenCalled();
  });

  it("warns about existing copies and offers to retry exclusion", async () => {
    mocks.protect.mockRejectedValueOnce(new Error("unavailable"));
    await relaunch();
    expect(alertTitles()).toContain("Backup protection unavailable");
    mocks.protect.mockClear();
    await act(async () => renderer.root.findByProps({ accessibilityLabel: "Retry" }).props.onPress());
    expect(mocks.protect).toHaveBeenCalledOnce();
  });

  it("warns when a saved schedule cannot be registered", async () => {
    mocks.choice.mockResolvedValue(true);
    mocks.register.mockRejectedValueOnce(new Error("unavailable"));
    await relaunch();
    expect(alertTitles()).toContain("Automatic backups unavailable");
  });
});
