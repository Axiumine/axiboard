// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The texts being written and not sent yet, in <data>/server/drafts.json, so that they outlive a restart. A text field
// that must not lose what is in it takes its text from useDraft, under a key that names what is written:
//
//   const [text, write, clear] = useDraft(chatDraft(sessionId));
//   <TextField value={text} onChange={write} focused />     and clear() once it is sent
//
// A prompt dialog does the same when it is given `draft` (contract.ts). Never for a secret. The unsaved text of a file
// does not go here: the engine keeps that one, for the desktop too (src/main/file-drafts.ts).
import { createContext, useContext, useRef } from 'react';
import { createKeptFile, type KeptFile } from './kept-file';
import { useStore } from './store';

/** The most drafts that are kept: the one written longest ago goes. */
export const MOST_DRAFTS = 200;

export interface Drafts {
  readonly kept: KeptFile;
  /** '' when there is none. */
  readonly read: (key: string) => string;
  /** An empty text drops the draft. */
  readonly keep: (key: string, text: string) => void;
  /**
   * Goes with what was given another id; what the new id holds already stays. What holds the old key since before, as an
   * open dialog does, reads and writes the new one from now on.
   */
  readonly move: (from: string, to: string) => void;
  /** A key taken up anew is its own again: an old session can be opened after another went on from it (useDraft). */
  readonly claim: (key: string) => void;
}

/** With no file they are kept in memory alone. */
export function createDrafts(file: string | null, pause?: number): Drafts {
  const kept = createKeptFile(file, pause);
  /** The keys that were moved, and where to: for what still holds them. */
  const moved = new Map<string, string>();
  const now = (key: string): string => {
    const to = moved.get(key);
    return to === undefined ? key : now(to);
  };
  const read = (key: string): string => {
    const stored = kept.get()[now(key)];
    return typeof stored === 'string' ? stored : '';
  };
  const keep = (key: string, text: string): void => {
    const at = now(key);
    if (text === read(at)) return;
    kept.set((was) => {
      const others = Object.entries(was).filter(([name]) => name !== at);
      const all: [string, unknown][] = text ? [...others, [at, text]] : others;
      return Object.fromEntries(all.slice(-MOST_DRAFTS));
    });
  };
  const claim = (key: string): void => {
    moved.delete(key);
  };
  const move = (from: string, to: string): void => {
    if (from === to) return;
    // Both names are themselves while the text goes over; `to` then leads nowhere, so no chain closes on itself.
    claim(from);
    claim(to);
    const text = read(from);
    if (text) {
      if (!read(to)) keep(to, text);
      keep(from, '');
    }
    moved.set(from, to);
  };
  return { kept, read, keep, move, claim };
}

/** The key of the draft of a session's message: it goes with the session when it gets another id (use-places.ts). */
export const chatDraft = (sessionId: string): string => `chat:${sessionId}`;
/** The key of the files that go with that message, as a JSON list of their paths: it moves as the draft does. */
export const chatFiles = (sessionId: string): string => `chat-files:${sessionId}`;

export const DraftsContext = createContext<Drafts>(createDrafts(null));

export const useDrafts = (): Drafts => useContext(DraftsContext);

/** The draft under a key, how to write it, and how to drop it once it is sent. */
export function useDraft(key: string): readonly [text: string, write: (text: string) => void, clear: () => void] {
  const drafts = useDrafts();
  useStore(drafts.kept);
  // Before the first read, and once: a field that was already there follows a move, a new one does not.
  const claimed = useRef<string | null>(null);
  if (claimed.current !== key) {
    claimed.current = key;
    drafts.claim(key);
  }
  return [drafts.read(key), (text) => drafts.keep(key, text), () => drafts.keep(key, '')];
}
