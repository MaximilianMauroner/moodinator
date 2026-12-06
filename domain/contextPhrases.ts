/**
 * Context tags read as one sentence in the check-in: "I'm at home, with my
 * partner, and doing chores". Each line of that sentence holds one tag.
 */
export type ContextLine = "at" | "with" | "doing";

export const CONTEXT_LINES: readonly ContextLine[] = ["at", "with", "doing"];

// Only tags whose phrase is not simply the lowercase tag are listed. Keys are
// lowercase tag names.
// Maps, not object literals: a custom tag such as "constructor" must not find
// an inherited property.
const DEFAULT_PHRASES: Record<ContextLine, ReadonlyMap<string, string>> = {
    at: new Map(Object.entries({
        home: "at home",
        work: "at work",
        uni: "at uni",
        social: "out socially",
        commuting: "on the move",
    })),
    with: new Map(Object.entries({
        alone: "nobody",
        partner: "my partner",
    })),
    doing: new Map(Object.entries({
        screens: "on screens",
        chores: "doing chores",
    })),
};

/**
 * The words a tag stands for inside its sentence line. Custom tags read as the
 * plain lowercase tag.
 */
export function contextPhrase(line: ContextLine, tag: string): string {
    const key = tag.trim().toLowerCase();
    return DEFAULT_PHRASES[line].get(key) ?? key;
}
