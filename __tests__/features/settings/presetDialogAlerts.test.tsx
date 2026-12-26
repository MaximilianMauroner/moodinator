import React from "react";
import { act, create, type ReactTestRenderer } from "react-test-renderer";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  platform: { OS: "ios" as "ios" | "android" },
  globalAlert: vi.fn(),
  modalAlert: vi.fn(),
  setEmotions: vi.fn(async () => {}),
  setContexts: vi.fn(async () => {}),
  previewRename: vi.fn(),
  previewCategory: vi.fn(),
  applyRename: vi.fn(),
  applyCategory: vi.fn(),
  alertEvents: [] as string[],
}));

vi.mock("react-native", () => ({
  KeyboardAvoidingView: "KeyboardAvoidingView",
  Modal: "Modal",
  Platform: {
    get OS() {
      return mocks.platform.OS;
    },
    select: (v: Record<string, unknown>) => v[mocks.platform.OS] ?? v.default,
  },
  Pressable: "Pressable",
  ScrollView: "ScrollView",
  StyleSheet: {
    create: <T,>(s: T) => s,
    absoluteFillObject: { position: "absolute", left: 0, right: 0, top: 0, bottom: 0 },
  },
  Text: "Text",
  TextInput: "TextInput",
  View: "View",
  useColorScheme: () => "light",
}));
vi.mock("react-native-safe-area-context", () => ({
  SafeAreaView: "SafeAreaView",
  useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }),
}));
vi.mock("@expo/vector-icons/Ionicons", () => ({ default: "Ionicons" }));
vi.mock("react-native-reanimated", () => {
  const anim = { duration: () => anim, delay: () => anim };
  return {
    default: {
      View: "AnimatedView",
      createAnimatedComponent: (comp: unknown) => comp,
    },
    FadeIn: anim,
    FadeInDown: anim,
    FadeInUp: anim,
    FadeOut: anim,
    SlideOutDown: anim,
    useSharedValue: (v: unknown) => ({ value: v }),
    useAnimatedStyle: () => ({}),
    withSpring: (v: unknown) => v,
    withTiming: (v: unknown) => v,
  };
});
vi.mock("@/components/ui/AppAlert", () => ({
  Alert: { alert: mocks.globalAlert },
  useModalAlert: () => ({
    alert: mocks.modalAlert,
    alertView: null,
    hasAlert: false,
    onRequestClose: undefined,
  }),
}));
vi.mock("@/lib/haptics", () => ({
  haptics: { tap: vi.fn(), tick: vi.fn(), commit: vi.fn(), reject: vi.fn() },
}));
vi.mock("@/hooks/useColorScheme", () => ({ useColorScheme: () => "light" }));
vi.mock("@/services/emotionService", () => ({
  emotionService: {
    previewRenameHistoricalUpdate: mocks.previewRename,
    previewCategoryHistoricalUpdate: mocks.previewCategory,
    applyRenameHistoricalUpdate: mocks.applyRename,
    applyCategoryHistoricalUpdate: mocks.applyCategory,
  },
}));
vi.mock("@/shared/state/settingsStore", () => ({
  useSettingsStore: (select: (state: Record<string, unknown>) => unknown) =>
    select({
      emotions: [
        { name: "Happy", category: "positive", energy: "neutral" },
        { name: "CustomJoy", category: "positive", energy: "neutral" },
      ],
      setEmotions: mocks.setEmotions,
      contexts: ["Home", "Work"],
      setContexts: mocks.setContexts,
      contextWithOptions: ["Alone"],
      setContextWithOptions: vi.fn(),
      contextDoingOptions: ["Working"],
      setContextDoingOptions: vi.fn(),
    }),
}));
vi.mock("@/features/settings/presets/usePresetHistorySync", () => ({
  usePresetHistorySync: () => ({ loading: false, addFromHistory: vi.fn() }),
}));
vi.mock("@/features/settings/presets/PresetSettingsScreen", () => ({
  PresetSettingsScreen: ({
    children,
    overlays,
    onAdd,
  }: {
    children: React.ReactNode;
    overlays: React.ReactNode;
    onAdd: () => void;
  }) => (
    <>
      <PressableButton testID="add-preset-btn" onPress={onAdd} />
      {children}
      {overlays}
    </>
  ),
}));
vi.mock("@/components/ui/SegmentedControl", () => ({ SegmentedControl: "SegmentedControl" }));

function PressableButton(props: { testID: string; onPress: () => void }) {
  return React.createElement("Pressable", props);
}

import EmotionsSettingsScreen from "@/app/settings/emotions";
import ContextsSettingsScreen from "@/app/settings/contexts";

let renderer: ReactTestRenderer;

beforeEach(() => {
  Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });
  mocks.platform.OS = "ios";
  vi.clearAllMocks();
});

afterEach(async () => {
  if (renderer) await act(async () => renderer.unmount());
});

describe("modal alerts on iOS", () => {
  it("shows duplicate emotion alert via useModalAlert without calling global Alert.alert or clearing input", async () => {
    await act(async () => {
      renderer = create(<EmotionsSettingsScreen />);
    });

    await act(async () => {
      renderer.root.findByProps({ testID: "add-preset-btn" }).props.onPress();
    });

    const input = renderer.root.findByType("TextInput");
    await act(async () => {
      input.props.onChangeText("Happy");
    });
    await act(async () => {
      await input.props.onSubmitEditing();
    });

    expect(mocks.globalAlert).not.toHaveBeenCalled();
    expect(mocks.modalAlert).toHaveBeenCalledWith("Duplicate", "This emotion already exists.");
    expect(renderer.root.findByType("TextInput").props.value).toBe("Happy");
  });

  it("shows duplicate context alert via useModalAlert without calling global Alert.alert", async () => {
    await act(async () => {
      renderer = create(<ContextsSettingsScreen />);
    });

    await act(async () => {
      renderer.root.findByProps({ testID: "add-preset-btn" }).props.onPress();
    });

    const input = renderer.root.findByType("TextInput");
    await act(async () => {
      input.props.onChangeText("Home");
    });
    await act(async () => {
      await input.props.onSubmitEditing();
    });

    expect(mocks.globalAlert).not.toHaveBeenCalled();
    expect(mocks.modalAlert).toHaveBeenCalledWith(
      "Duplicate Context",
      "This context already exists."
    );
  });

  it("waits for EmotionModal onDismiss on iOS before prompting for historical updates", async () => {
    mocks.platform.OS = "ios";
    mocks.previewRename.mockResolvedValue({ affectedMoodEntryCount: 2 });

    await act(async () => {
      renderer = create(<EmotionsSettingsScreen />);
    });

    const customChip = renderer.root.find(
      (node) => node.props?.label === "CustomJoy" && typeof node.props?.onEdit === "function"
    );
    await act(async () => {
      customChip.props.onEdit();
    });

    const input = renderer.root.findByType("TextInput");
    await act(async () => {
      input.props.onChangeText("CustomJoyRenamed");
    });
    await act(async () => {
      await input.props.onSubmitEditing();
    });

    // Modal is closing, but native onDismiss has not fired yet — alert must wait.
    expect(mocks.globalAlert).not.toHaveBeenCalled();

    const emotionModal = renderer.root.findAllByType("Modal")[0];
    expect(emotionModal.props.visible).toBe(false);
    expect(typeof emotionModal.props.onDismiss).toBe("function");

    await act(async () => {
      emotionModal.props.onDismiss();
    });

    expect(mocks.globalAlert).toHaveBeenCalledWith(
      "Update Past Entries?",
      expect.stringContaining("2 past entries"),
      expect.any(Array)
    );
  });

  it("shows the historical update prompt on Android without waiting for onDismiss", async () => {
    mocks.platform.OS = "android";
    mocks.previewRename.mockResolvedValue({ affectedMoodEntryCount: 2 });

    await act(async () => {
      renderer = create(<EmotionsSettingsScreen />);
    });

    const customChip = renderer.root.find(
      (node) => node.props?.label === "CustomJoy" && typeof node.props?.onEdit === "function"
    );
    await act(async () => {
      customChip.props.onEdit();
    });

    const input = renderer.root.findByType("TextInput");
    await act(async () => {
      input.props.onChangeText("CustomJoyRenamed");
    });
    await act(async () => {
      await input.props.onSubmitEditing();
    });

    expect(mocks.globalAlert).toHaveBeenCalledWith(
      "Update Past Entries?",
      expect.stringContaining("2 past entries"),
      expect.any(Array)
    );
  });
});
