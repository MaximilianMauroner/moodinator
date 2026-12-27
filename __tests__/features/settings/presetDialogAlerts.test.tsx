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
import { NavigatorHiddenProvider } from "@/components/ui/PrivateModal";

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

  it.each(["ios", "android"] as const)(
    "asks Update Past Entries inside EmotionModal on %s and closes after the answer",
    async (os) => {
      mocks.platform.OS = os;
      mocks.previewRename.mockResolvedValue({ affectedMoodEntryCount: 2 });
      mocks.applyRename.mockResolvedValue(undefined);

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

      expect(mocks.setEmotions).toHaveBeenCalledTimes(1);
      expect(mocks.globalAlert).not.toHaveBeenCalled();
      expect(mocks.modalAlert).toHaveBeenCalledWith(
        "Update Past Entries?",
        expect.stringContaining("2 past entries"),
        expect.any(Array)
      );
      // Modal stays open while waiting for the user's answer.
      expect(renderer.root.findAllByType("Modal")[0].props.visible).toBe(true);

      const buttons = mocks.modalAlert.mock.calls[0][2] as { text: string; onPress?: () => Promise<void> | void }[];
      await act(async () => {
        await buttons.find((b) => b.text === "Update All")!.onPress?.();
      });

      expect(mocks.applyRename).toHaveBeenCalledWith("CustomJoy", "CustomJoyRenamed");
      expect(renderer.root.findAllByType("Modal")[0].props.visible).toBe(false);
    }
  );

  it.each(["ios", "android"] as const)(
    "asks Update Past Entries inside MoveEmotionDialog on %s and closes after the answer",
    async (os) => {
      mocks.platform.OS = os;
      mocks.previewCategory.mockResolvedValue({ affectedMoodEntryCount: 3 });
      mocks.applyCategory.mockResolvedValue(undefined);

      await act(async () => {
        renderer = create(<EmotionsSettingsScreen />);
      });

      const customChip = renderer.root.find(
        (node) => node.props?.label === "CustomJoy" && typeof node.props?.onLongPress === "function"
      );
      await act(async () => {
        customChip.props.onLongPress();
      });

      // Press the "Negative" category option inside MoveEmotionDialog.
      const moveDialog = renderer.root.findAllByType("Modal")[1];
      expect(moveDialog.props.visible).toBe(true);
      const negativeOption = moveDialog.findAllByType("Pressable").find((p) =>
        p.findAllByType("Text").some((t) => t.props.children === "Negative")
      );
      expect(negativeOption).toBeTruthy();

      await act(async () => {
        await negativeOption!.props.onPress();
      });

      expect(mocks.setEmotions).toHaveBeenCalledTimes(1);
      expect(mocks.globalAlert).not.toHaveBeenCalled();
      expect(mocks.modalAlert).toHaveBeenCalledWith(
        "Update Past Entries?",
        expect.stringContaining("3 past entries"),
        expect.any(Array)
      );
      expect(renderer.root.findAllByType("Modal")[1].props.visible).toBe(true);

      const buttons = mocks.modalAlert.mock.calls[0][2] as { text: string; onPress?: () => Promise<void> | void }[];
      await act(async () => {
        await buttons.find((b) => b.text === "Future Only")!.onPress?.();
      });

      expect(mocks.applyCategory).not.toHaveBeenCalled();
      expect(renderer.root.findAllByType("Modal")[1].props.visible).toBe(false);
    }
  );

  it("asks on the screen if the sheet is closed while saving, and closing another sheet later shows no old question", async () => {
    mocks.platform.OS = "ios";
    mocks.previewRename.mockResolvedValue({ affectedMoodEntryCount: 2 });
    let resolveSave!: () => void;
    mocks.setEmotions.mockImplementationOnce(
      () => new Promise<void>((resolve) => { resolveSave = resolve; })
    );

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

    // Start saving without resolving setEmotions yet.
    let savePromise!: Promise<void> | void;
    await act(async () => {
      savePromise = input.props.onSubmitEditing();
    });

    // User closes the sheet via backdrop/requestClose while saving.
    await act(async () => {
      renderer.root.findAllByType("Modal")[0].props.onRequestClose();
    });
    expect(renderer.root.findAllByType("Modal")[0].props.visible).toBe(false);

    // Save finishes while screen is still mounted -> prompt appears on screen via global Alert.alert.
    await act(async () => {
      resolveSave();
      await savePromise;
    });

    expect(mocks.modalAlert).not.toHaveBeenCalled();
    expect(mocks.globalAlert).toHaveBeenCalledTimes(1);
    expect(mocks.globalAlert).toHaveBeenCalledWith(
      "Update Past Entries?",
      expect.stringContaining("2 past entries"),
      expect.any(Array)
    );
    expect(mocks.applyRename).not.toHaveBeenCalled();

    // Opening and closing another sheet later must not trigger any stale question.
    mocks.globalAlert.mockClear();
    mocks.modalAlert.mockClear();
    await act(async () => {
      renderer.root.findByProps({ testID: "add-preset-btn" }).props.onPress();
    });
    await act(async () => {
      renderer.root.findAllByType("Modal")[0].props.onRequestClose();
    });
    expect(mocks.globalAlert).not.toHaveBeenCalled();
    expect(mocks.modalAlert).not.toHaveBeenCalled();
  });

  it("asks nothing if the screen is left while saving, while keeping the rename saved", async () => {
    mocks.platform.OS = "ios";
    mocks.previewRename.mockResolvedValue({ affectedMoodEntryCount: 2 });
    let resolveSave!: () => void;
    mocks.setEmotions.mockImplementationOnce(
      () => new Promise<void>((resolve) => { resolveSave = resolve; })
    );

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

    let savePromise!: Promise<void> | void;
    await act(async () => {
      savePromise = input.props.onSubmitEditing();
    });

    // Leave the screen (unmount) while saving.
    await act(async () => {
      renderer.unmount();
    });

    // Save resolves after unmount -> no alert, no historical update.
    await act(async () => {
      resolveSave();
      await savePromise;
    });

    expect(mocks.setEmotions).toHaveBeenCalledTimes(1);
    expect(mocks.modalAlert).not.toHaveBeenCalled();
    expect(mocks.globalAlert).not.toHaveBeenCalled();
    expect(mocks.applyRename).not.toHaveBeenCalled();
  });

  it("ignores a double tap on Save and Move so setEmotions and preview run only once", async () => {
    mocks.platform.OS = "ios";
    mocks.previewRename.mockResolvedValue({ affectedMoodEntryCount: 2 });
    mocks.previewCategory.mockResolvedValue({ affectedMoodEntryCount: 2 });
    let resolveSave!: () => void;
    mocks.setEmotions.mockImplementationOnce(
      () => new Promise<void>((resolve) => { resolveSave = resolve; })
    );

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

    let p1!: Promise<void> | void;
    let p2!: Promise<void> | void;
    await act(async () => {
      p1 = input.props.onSubmitEditing();
      p2 = input.props.onSubmitEditing();
    });
    await act(async () => {
      resolveSave();
      await Promise.all([p1, p2]);
    });

    expect(mocks.setEmotions).toHaveBeenCalledTimes(1);
    expect(mocks.previewRename).toHaveBeenCalledTimes(1);
    expect(mocks.modalAlert).toHaveBeenCalledTimes(1);
    expect(mocks.globalAlert).not.toHaveBeenCalled();

    // Answer Future Only to close EmotionModal.
    const buttons = mocks.modalAlert.mock.calls[0][2] as { text: string; onPress?: () => void }[];
    await act(async () => {
      buttons.find((b) => b.text === "Future Only")!.onPress?.();
    });

    // Also test double tap on MoveEmotionDialog.
    mocks.setEmotions.mockClear();
    mocks.modalAlert.mockClear();
    let resolveMove!: () => void;
    mocks.setEmotions.mockImplementationOnce(
      () => new Promise<void>((resolve) => { resolveMove = resolve; })
    );
    await act(async () => {
      customChip.props.onLongPress();
    });
    const moveDialog = renderer.root.findAllByType("Modal")[1];
    const negativeOption = moveDialog.findAllByType("Pressable").find((p) =>
      p.findAllByType("Text").some((t) => t.props.children === "Negative")
    )!;
    let m1!: Promise<void> | void;
    let m2!: Promise<void> | void;
    await act(async () => {
      m1 = negativeOption.props.onPress();
      m2 = negativeOption.props.onPress();
    });
    await act(async () => {
      resolveMove();
      await Promise.all([m1, m2]);
    });

    expect(mocks.setEmotions).toHaveBeenCalledTimes(1);
    expect(mocks.previewCategory).toHaveBeenCalledTimes(1);
    expect(mocks.modalAlert).toHaveBeenCalledTimes(1);
    expect(mocks.globalAlert).not.toHaveBeenCalled();
  });

  it("closes the dialog when App Lock hides it while saving, both with and without past entries", async () => {
    mocks.platform.OS = "ios";
    mocks.previewRename.mockResolvedValue({ affectedMoodEntryCount: 2 });
    let resolveSave!: () => void;
    mocks.setEmotions.mockImplementationOnce(
      () => new Promise<void>((resolve) => { resolveSave = resolve; })
    );

    await act(async () => {
      renderer = create(
        <NavigatorHiddenProvider value={false}>
          <EmotionsSettingsScreen />
        </NavigatorHiddenProvider>
      );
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

    let savePromise!: Promise<void> | void;
    await act(async () => {
      savePromise = input.props.onSubmitEditing();
    });

    // App Lock hides the navigator while save is in flight.
    await act(async () => {
      renderer.update(
        <NavigatorHiddenProvider value={true}>
          <EmotionsSettingsScreen />
        </NavigatorHiddenProvider>
      );
    });

    await act(async () => {
      resolveSave();
      await savePromise;
    });

    // Unlocking App Lock must NOT re-present EmotionModal alongside the global alert.
    await act(async () => {
      renderer.update(
        <NavigatorHiddenProvider value={false}>
          <EmotionsSettingsScreen />
        </NavigatorHiddenProvider>
      );
    });

    expect(renderer.root.findAllByType("Modal")[0].props.visible).toBe(false);
    expect(mocks.modalAlert).not.toHaveBeenCalled();
    expect(mocks.globalAlert).toHaveBeenCalledWith(
      "Update Past Entries?",
      expect.stringContaining("2 past entries"),
      expect.any(Array)
    );

    // Also verify affectedMoodEntryCount === 0 closes the dialog under App Lock.
    mocks.globalAlert.mockClear();
    mocks.previewRename.mockResolvedValue({ affectedMoodEntryCount: 0 });
    let resolveSave2!: () => void;
    mocks.setEmotions.mockImplementationOnce(
      () => new Promise<void>((resolve) => { resolveSave2 = resolve; })
    );
    await act(async () => {
      customChip.props.onEdit();
    });
    const input2 = renderer.root.findByType("TextInput");
    await act(async () => {
      input2.props.onChangeText("CustomJoyRenamed2");
    });
    let savePromise2!: Promise<void> | void;
    await act(async () => {
      savePromise2 = input2.props.onSubmitEditing();
    });
    await act(async () => {
      renderer.update(
        <NavigatorHiddenProvider value={true}>
          <EmotionsSettingsScreen />
        </NavigatorHiddenProvider>
      );
    });
    await act(async () => {
      resolveSave2();
      await savePromise2;
    });
    await act(async () => {
      renderer.update(
        <NavigatorHiddenProvider value={false}>
          <EmotionsSettingsScreen />
        </NavigatorHiddenProvider>
      );
    });
    expect(renderer.root.findAllByType("Modal")[0].props.visible).toBe(false);
    expect(mocks.globalAlert).not.toHaveBeenCalled();
  });

  it("shows an inline error and keeps the dialog and typed text when setEmotions fails, then allows retry", async () => {
    mocks.platform.OS = "ios";
    mocks.setEmotions.mockRejectedValueOnce(new Error("storage full"));

    await act(async () => {
      renderer = create(<EmotionsSettingsScreen />);
    });

    await act(async () => {
      renderer.root.findByProps({ testID: "add-preset-btn" }).props.onPress();
    });

    const input = renderer.root.findByType("TextInput");
    await act(async () => {
      input.props.onChangeText("BrandNew");
    });
    await act(async () => {
      await input.props.onSubmitEditing();
    });

    expect(renderer.root.findAllByType("Modal")[0].props.visible).toBe(true);
    expect(renderer.root.findByType("TextInput").props.value).toBe("BrandNew");
    expect(mocks.modalAlert).toHaveBeenCalledWith("Error", "Could not save emotion.");
    expect(mocks.globalAlert).not.toHaveBeenCalled();

    // Saving lock must be released after failure so a retry succeeds.
    mocks.setEmotions.mockResolvedValueOnce(undefined);
    await act(async () => {
      await renderer.root.findByType("TextInput").props.onSubmitEditing();
    });
    expect(mocks.setEmotions).toHaveBeenCalledTimes(2);
    expect(renderer.root.findAllByType("Modal")[0].props.visible).toBe(false);
  });
});
