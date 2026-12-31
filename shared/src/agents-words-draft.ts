// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The instructions of an agent being written and not saved: what is kept of them as the user types and saves. The
// desktop and the phone keep them by agent, each in its own store.
//
// Shared with the phone app: no DOM, no Node.

interface Draft {
  text: string;
  /** The saved instructions it began from. */
  base: string;
}

type Drafts = ReadonlyMap<string, Draft>;

const isDraft = (value: unknown): value is Draft => !!value && typeof value === 'object' && 'text' in value && typeof value.text === 'string' && 'base' in value && typeof value.base === 'string';

/** The drafts in what was stored; what is not a draft is left out. */
function draftsIn(saved: unknown): Drafts {
  return new Map(Object.entries<unknown>(saved && typeof saved === 'object' ? { ...saved } : {}).filter((entry): entry is [string, Draft] => isDraft(entry[1])));
}

/** Without the draft of `id`; the same map when it has none. */
function draftDropped(drafts: Drafts, id: string): Drafts {
  if (!drafts.has(id)) return drafts;
  const next = new Map(drafts);
  next.delete(id);
  return next;
}

/**
 * What was typed; the draft is dropped once it says what is saved again. `sending` is the text on its way to being saved:
 * while it is another one, what is saved now is about to change, and what is typed stays a draft.
 */
function draftTyped(drafts: Drafts, id: string, text: string, { saved, sending }: { saved: string; sending: string | undefined }): Drafts {
  if (text === saved && (sending ?? saved) === saved) return draftDropped(drafts, id);
  return new Map(drafts).set(id, { text, base: drafts.get(id)?.base ?? saved });
}

/** After `sent` was saved: what was typed on while it was being saved stays a draft. */
function draftSaved(drafts: Drafts, id: string, sent: string): Drafts {
  const now = drafts.get(id);
  if (now?.text === sent) return draftDropped(drafts, id);
  return now ? new Map(drafts).set(id, { text: now.text, base: sent }) : drafts;
}

/** After a save that failed: typed back to what is still saved while it was being tried, it is no draft. */
function draftNotSaved(drafts: Drafts, id: string): Drafts {
  const left = drafts.get(id);
  return left?.text === left?.base ? draftDropped(drafts, id) : drafts;
}

export { isDraft, draftsIn, draftDropped, draftTyped, draftSaved, draftNotSaved };
export type { Draft, Drafts };
