import { MAX_CONTEXT_TAGS } from "../../../domain/contextPhrases";

export const CONTEXT_LIMIT_TITLE = `${MAX_CONTEXT_TAGS} tags chosen`;
export const CONTEXT_LIMIT_MESSAGE =
  `An entry can hold ${MAX_CONTEXT_TAGS} tags here. Remove one to add another.`;

/** Whether no other tag can be added. The entry would be saved without it. */
export const isContextFull = (chosen: readonly string[]) => chosen.length >= MAX_CONTEXT_TAGS;
