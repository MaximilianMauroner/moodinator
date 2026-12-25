import { useState } from "react";
import { createStore, useStore, type StoreApi } from "zustand";

/**
 * The note being typed, held beside the form's state so that a key press
 * renders only what shows the note, not the whole form. The form owns it, reads
 * `getState()` when it saves, and so always has the last key.
 */
export type NoteDraft = StoreApi<string>;

export function useNoteDraft(): NoteDraft {
  return useState(() => createStore<string>(() => ""))[0];
}

export function useNoteText(note: NoteDraft): string {
  return useStore(note);
}

const trimmed = (text: string) => text.trim();
const hasText = (text: string) => text.trim().length > 0;

/** The note without outer spaces, as it is saved. */
export function useTrimmedNote(note: NoteDraft): string {
  return useStore(note, trimmed);
}

/** Renders again only when the note becomes empty or stops being empty. */
export function useHasNote(note: NoteDraft): boolean {
  return useStore(note, hasText);
}
