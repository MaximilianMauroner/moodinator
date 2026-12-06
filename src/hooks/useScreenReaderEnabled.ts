import { useEffect, useState } from "react";
import { AccessibilityInfo } from "react-native";

/**
 * Tracks whether VoiceOver or TalkBack is running. Use it to swap a spatial
 * control, such as the feelings map, for a list a screen reader can walk.
 */
export function useScreenReaderEnabled(): boolean {
  const [enabled, setEnabled] = useState(false);

  useEffect(() => {
    let active = true;
    let receivedChangeEvent = false;

    // Subscribe before querying so a newer event cannot be overwritten by the
    // older snapshot returned from the asynchronous call.
    const subscription = AccessibilityInfo.addEventListener(
      "screenReaderChanged",
      (next: boolean) => {
        receivedChangeEvent = true;
        setEnabled(next);
      }
    );

    AccessibilityInfo.isScreenReaderEnabled()
      .then((next) => {
        if (active && !receivedChangeEvent) setEnabled(next);
      })
      .catch(() => {
        // Platforms without the query report no screen reader.
      });

    return () => {
      active = false;
      subscription.remove();
    };
  }, []);

  return enabled;
}
