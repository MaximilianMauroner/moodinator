import { useEffect, useState } from "react";
import { AppState } from "react-native";

/** False while the app is in the background or behind a system sheet. */
export function useAppForeground(): boolean {
  // The state can still be unknown during launch; only a known background counts.
  const [foreground, setForeground] = useState(() => AppState.currentState !== "background");
  useEffect(() => {
    const subscription = AppState.addEventListener("change", (state) => setForeground(state === "active"));
    return () => subscription.remove();
  }, []);
  return foreground;
}
