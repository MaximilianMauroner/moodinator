import { useSyncExternalStore } from "react";
import { AppState } from "react-native";

function subscribe(listener: () => void) {
  const subscription = AppState.addEventListener("change", listener);
  return () => subscription.remove();
}

/**
 * React Native updates `currentState` before it calls listeners. At launch it can
 * be missing or "unknown", which counts as in front so the first screen can move.
 */
function isInFront() {
  const state = AppState.currentState;
  return state === "active" || state === "unknown" || state == null;
}

/** False while the app is in the background or behind a system sheet. */
export function useAppForeground(): boolean {
  return useSyncExternalStore(subscribe, isInFront);
}
