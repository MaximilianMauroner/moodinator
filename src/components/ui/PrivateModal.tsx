import React, { createContext, useContext, useEffect, useSyncExternalStore } from "react";
import { Modal, type ModalProps } from "react-native";

const NavigatorHiddenContext = createContext(false);

/** The root layout sets this while it hides the navigator, e.g. behind App Lock. */
export const NavigatorHiddenProvider = NavigatorHiddenContext.Provider;

export function useNavigatorHidden() {
  return useContext(NavigatorHiddenContext);
}

let openModals = 0;
const modalListeners = new Set<() => void>();

function countModal(change: 1 | -1) {
  openModals += change;
  modalListeners.forEach((listener) => listener());
}

function subscribeToModals(listener: () => void) {
  modalListeners.add(listener);
  return () => {
    modalListeners.delete(listener);
  };
}

/** True while any PrivateModal is open. A modal does not take focus from the screen below it. */
export function useModalOpen() {
  return useSyncExternalStore(subscribeToModals, () => openModals > 0);
}

/**
 * A React Native Modal opens its own native window above the root layout, so
 * the App Lock screen cannot cover it. This Modal closes that window while the
 * navigator is hidden and opens it again afterwards. The owner stays mounted,
 * so drafts kept in the owner survive; the modal's own content remounts.
 */
export function PrivateModal({ visible = true, animationType, ...props }: ModalProps) {
  const navigatorHidden = useNavigatorHidden();
  const open = visible && !navigatorHidden;
  useEffect(() => {
    if (!open) return;
    countModal(1);
    return () => countModal(-1);
  }, [open]);
  return (
    <Modal
      {...props}
      // iOS animates the dismissal with this setting; close at once instead of sliding out above the lock.
      animationType={navigatorHidden ? "none" : animationType}
      visible={open}
    />
  );
}
