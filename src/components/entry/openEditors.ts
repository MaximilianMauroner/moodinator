/** Time for a closing sheet to leave; a dialog opened before that does not show on Android. */
const CLOSE_DELAY_MS = 400;

let openEditors = 0;
let waiting: (() => void)[] = [];

/** Call while an entry editor is on screen. Returns the function that ends it. */
export function editorOpened(): () => void {
  openEditors += 1;
  return () => {
    openEditors -= 1;
    const ready = waiting;
    waiting = [];
    ready.forEach(whenNoEditorIsOpen);
  };
}

/**
 * Runs once no entry editor is open. The result of a save whose sheet was closed
 * must not appear over another entry, where it would seem to be about that one.
 */
export function whenNoEditorIsOpen(run: () => void): void {
  setTimeout(() => {
    if (openEditors > 0) waiting.push(run);
    else run();
  }, CLOSE_DELAY_MS);
}
