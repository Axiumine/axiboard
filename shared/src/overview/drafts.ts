// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// drafts.ts — what is being written in the fields of the widgets, by field: it is there again when the field is drawn anew,
// as on a return to the tab. Only while the app runs.
//
// Shared with the phone app (@axiboard/shared): no DOM, no Node.

/** A store of React's useSyncExternalStore. Its functions can be taken out of it. */
interface Drafts {
  /** Empty for a field nobody wrote in. */
  read: (field: string) => string;
  write: (field: string, text: string) => void;
  /** What was written is where it had to go: it leaves the field, and what was written after it meanwhile stays. */
  sent: (field: string, text: string) => void;
  subscribe: (listener: () => void) => () => void;
}

function createDrafts(): Drafts {
  const texts = new Map<string, string>();
  const listeners = new Set<() => void>();
  const read = (field: string): string => texts.get(field) ?? '';
  const write = (field: string, text: string): void => {
    if (text) texts.set(field, text);
    else texts.delete(field);
    for (const listener of listeners) listener();
  };
  const sent = (field: string, text: string): void => {
    const now = read(field);
    if (now.startsWith(text)) write(field, now.slice(text.length).trimStart());
  };
  const subscribe = (listener: () => void): (() => void) => {
    listeners.add(listener);
    return () => {
      listeners.delete(listener);
    };
  };
  return { read, write, sent, subscribe };
}

export type { Drafts };
export { createDrafts };
