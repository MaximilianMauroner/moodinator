import React, { useCallback, useEffect, useRef, useState } from "react";
import { View, Text, AppState, AppStateStatus, ActivityIndicator, Pressable } from "react-native";
import { Stack, useNavigationContainerRef, useRouter } from "expo-router";
import { StatusBar } from "expo-status-bar";
import Constants from "expo-constants";
import Ionicons from "@expo/vector-icons/Ionicons";
import { GestureHandlerRootView } from "react-native-gesture-handler";
import { offerAutomaticBackups, shouldOfferAutomaticBackups, startBackups } from "@/services/backupStartup";
import { LockScreen, useAppLockStore } from "@/features/appLock";
import { OnboardingScreen, useOnboardingStore } from "@/features/onboarding";
import { AppToaster } from "@/components/ui/AppToaster";
import { AppAlertProvider } from "@/components/ui/AppAlert";
import { NavigatorHiddenProvider, useModalOpen } from "@/components/ui/PrivateModal";
import { useSettingsStore } from "@/shared/state/settingsStore";
import { useColorScheme } from "@/hooks/useColorScheme";
import { runAppBootstrap, type AppBootstrapStatus } from "@/services/bootstrapService";
import {
  startPendingReminderNavigation,
  useNotifications,
} from "@/hooks/useNotifications";

import "./global.css";

function AppBootSplash() {
  return (
    <View className="flex-1 bg-paper-100 dark:bg-paper-900 justify-center items-center px-8">
      <View className="w-20 h-20 rounded-3xl items-center justify-center mb-5 bg-sage-100 dark:bg-sage-600/20">
        <Ionicons name="leaf-outline" size={36} color="#5B8A5B" />
      </View>
      <Text className="text-2xl font-bold text-paper-800 dark:text-paper-100 mb-2">
        Moodinator
      </Text>
      <Text className="text-sm text-paper-700 dark:text-sand-400 mb-5 text-center">
        Preparing your private space...
      </Text>
      <ActivityIndicator size="small" color="#5B8A5B" />
    </View>
  );
}

function AppLockRecovery({ retry, captureError }: { retry: () => void; captureError: string | null }) {
  return (
    <View
      accessibilityViewIsModal
      className="flex-1 bg-paper-100 dark:bg-paper-900 justify-center items-center px-8"
    >
      <View className="w-16 h-16 rounded-2xl items-center justify-center mb-5 bg-coral-100 dark:bg-coral-600/20">
        <Ionicons name="warning-outline" size={30} color="#C75441" />
      </View>
      <Text accessibilityRole="header" className="text-xl font-bold text-paper-800 dark:text-paper-100 text-center">
        App lock needs attention
      </Text>
      <Text className="text-sm text-paper-700 dark:text-paper-300 mt-2 mb-5 text-center">
        {captureError
          ? `${captureError} Your private content remains hidden.`
          : "Moodinator could not safely read your security settings. Your private content remains hidden."}
      </Text>
      <Pressable
        onPress={retry}
        className="min-h-11 px-6 rounded-xl items-center justify-center bg-sage-600 dark:bg-sage-400"
        accessibilityRole="button"
        accessibilityLabel="Retry loading app lock settings"
      >
        <Text className="font-semibold text-white dark:text-paper-900">Try again</Text>
      </Pressable>
    </View>
  );
}

function AppDatabaseRecovery({ retry }: { retry: () => void }) {
  return (
    <View accessibilityViewIsModal className="flex-1 bg-paper-100 dark:bg-paper-900 justify-center items-center px-8">
      <Ionicons name="lock-closed-outline" size={30} color="#BDA77D" />
      <Text accessibilityRole="header" className="text-xl font-bold text-paper-800 dark:text-paper-100 mt-5 text-center">
        Your mood history could not be opened
      </Text>
      <Text className="text-sm text-paper-700 dark:text-paper-300 mt-2 mb-5 text-center">
        Your saved files have been kept. Try again. If this continues, contact support before you reinstall the app or clear its storage.
      </Text>
      <Pressable onPress={retry} accessibilityRole="button" accessibilityLabel="Retry opening mood history" className="min-h-11 px-6 rounded-xl items-center justify-center bg-sage-600 dark:bg-sage-400">
        <Text className="font-semibold text-white dark:text-paper-900">Try again</Text>
      </Pressable>
    </View>
  );
}

export default function Layout() {
  const router = useRouter();
  const navigationRef = useNavigationContainerRef();
  const isDark = useColorScheme() === "dark";
  const [bootstrapStatus, setBootstrapStatus] =
    useState<AppBootstrapStatus>("running");
  const [bootstrapAttempt, setBootstrapAttempt] = useState(0);
  const retryBootstrap = useCallback(() => {
    setBootstrapStatus("running");
    setBootstrapAttempt((attempt) => attempt + 1);
  }, []);
  const [hasPendingReminderNavigation, setHasPendingReminderNavigation] =
    useState(false);
  const {
    hydrated: lockHydrated,
    hydrationError: lockHydrationError,
    captureReady,
    captureError,
    hydrate: hydrateLock,
    isEnabled,
    isLocked,
    lock,
  } = useAppLockStore();
  const { hydrated: onboardingHydrated, hydrate: hydrateOnboarding, hasCompletedOnboarding } = useOnboardingStore();
  const { hydrated: settingsHydrated, hydrate: hydrateSettings } = useSettingsStore();
  const handleMoodReminderResponse = useCallback(() => {
    setHasPendingReminderNavigation(true);
  }, []);
  useNotifications(handleMoodReminderResponse);

  // Hydrate all stores on mount before any screen renders.
  // AppBootSplash is shown until all three resolve.
  useEffect(() => {
    hydrateLock();
    hydrateOnboarding();
    hydrateSettings();
  }, [hydrateLock, hydrateOnboarding, hydrateSettings]);

  const hydrated =
    lockHydrated && onboardingHydrated && settingsHydrated &&
    (bootstrapStatus === "ready" || bootstrapStatus === "ready-with-warning");
  const showLockScreen =
    hydrated && captureReady && !lockHydrationError && !captureError && hasCompletedOnboarding && isEnabled && isLocked;
  const shouldMountNavigator = hydrated && !lockHydrationError && hasCompletedOnboarding;
  const blocksNavigator =
    !hydrated || !captureReady || Boolean(lockHydrationError) || Boolean(captureError) ||
    !hasCompletedOnboarding || showLockScreen;

  useEffect(() => {
    if (!hasPendingReminderNavigation || !shouldMountNavigator || blocksNavigator) {
      return;
    }

    return startPendingReminderNavigation({
      isReady: () => navigationRef.isReady(),
      subscribeToState: (listener) => navigationRef.addListener("state", listener),
      navigate: () => {
        router.replace("/");
        setHasPendingReminderNavigation(false);
      },
    });
  }, [
    blocksNavigator,
    hasPendingReminderNavigation,
    navigationRef,
    router,
    shouldMountNavigator,
  ]);

  // Lock app when it goes to background
  useEffect(() => {
    const handleAppStateChange = (nextAppState: AppStateStatus) => {
      if (nextAppState === "background" || nextAppState === "inactive") {
        lock();
      }
    };

    const subscription = AppState.addEventListener("change", handleAppStateChange);
    return () => subscription.remove();
  }, [lock]);

  const modalOpen = useModalOpen();
  const firstLaunch = useRef(false);
  const [backupInvitationPending, setBackupInvitationPending] = useState(false);
  useEffect(() => {
    startBackups(() => setBackupInvitationPending(true));
  }, []);

  useEffect(() => {
    // Completing onboarding must not make this same launch eligible.
    if (onboardingHydrated && !hasCompletedOnboarding) firstLaunch.current = true;
    if (!backupInvitationPending || firstLaunch.current || blocksNavigator || modalOpen) return;

    let current = true;
    void shouldOfferAutomaticBackups().then((eligible) => {
      if (!current) return;
      setBackupInvitationPending(false);
      if (eligible) offerAutomaticBackups();
    });
    return () => { current = false; };
  }, [backupInvitationPending, blocksNavigator, modalOpen, onboardingHydrated, hasCompletedOnboarding]);

  useEffect(() => {
    let isMounted = true;

    runAppBootstrap()
      .then((result) => {
        if (isMounted) {
          setBootstrapStatus(result.status);
        }
      })
      .catch((error) => {
        console.error("[layout] Failed to run app bootstrap:", error);
        if (isMounted) {
          setBootstrapStatus("blocked");
        }
      });

    return () => {
      isMounted = false;
    };
  }, [bootstrapAttempt]);

  return (
    <GestureHandlerRootView style={{ flex: 1 }}>
      <StatusBar style={isDark ? "light" : "dark"} />
      <View className="flex-1 bg-paper-100 dark:bg-paper-900">
        {typeof Constants.expoConfig?.extra?.qaSourceSha === "string" && (
          <Text
            testID={`qa-source-sha-${Constants.expoConfig.extra.qaSourceSha}`}
            accessibilityLabel={`QA source ${Constants.expoConfig.extra.qaSourceSha}`}
            className="absolute h-px w-px text-transparent"
          >
            QA source
          </Text>
        )}
        <View
          className="flex-1"
          style={blocksNavigator ? { display: "none" } : undefined}
          accessibilityElementsHidden={blocksNavigator}
          importantForAccessibility={blocksNavigator ? "no-hide-descendants" : "auto"}
        >
          {shouldMountNavigator && (
            // Sheets open native windows that display: none cannot hide.
            <NavigatorHiddenProvider value={blocksNavigator}>
              <Stack
                screenOptions={{
                  headerShown: false,
                  contentStyle: {
                    backgroundColor: "transparent",
                  },
                }}
              />
            </NavigatorHiddenProvider>
          )}
        </View>

        {(!hydrated || !captureReady) && !lockHydrationError && !captureError && bootstrapStatus !== "blocked" && (
          <View className="absolute inset-0">
            <AppBootSplash />
          </View>
        )}

        {hydrated && captureReady && !lockHydrationError && !captureError && !hasCompletedOnboarding && (
          <View className="absolute inset-0">
            <OnboardingScreen />
          </View>
        )}

        {showLockScreen && (
          <View className="absolute inset-0">
            <LockScreen />
          </View>
        )}

        {(lockHydrationError || captureError) && (
          <View className="absolute inset-0">
            <AppLockRecovery retry={() => void hydrateLock()} captureError={captureError} />
          </View>
        )}

        {bootstrapStatus === "blocked" && !lockHydrationError && !captureError && (
          <View className="absolute inset-0">
            <AppDatabaseRecovery retry={retryBootstrap} />
          </View>
        )}

        {!blocksNavigator && <AppToaster />}
        {/* Stays mounted, so an open alert closes at once behind the lock and returns after unlock. */}
        <NavigatorHiddenProvider value={blocksNavigator}>
          <AppAlertProvider />
        </NavigatorHiddenProvider>
      </View>
    </GestureHandlerRootView>
  );
}
