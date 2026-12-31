// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The notes the settings drawer grows after it is drawn (D2b): the note a
// repository-config export leaves at the end of the drawer, and the parse error
// under the Advanced textarea. They were elements added by hand to the drawer;
// now they are React, kept as state of the drawer's element.
//
// The parse error sits inside a section, so the drawer's own root draws it
// (AdvancedError). The export note is a new child of the drawer itself, which
// the drawer's root does not know it has (it holds the nodes of its last draw):
// a root of its own draws it into the drawer through a portal, and lets it go
// before the drawer is drawn again.
import { useSyncExternalStore } from 'react';
import { createPortal, flushSync } from 'react-dom';
import { createRoot } from 'react-dom/client';
import type { Root } from 'react-dom/client';

export interface DrawerNote {
  className: string;
  text: string;
}

interface Notes {
  exported: readonly DrawerNote[];
  advancedError: string | null;
}

const EMPTY: Notes = { exported: [], advancedError: null };
const notes = new WeakMap<Element, Notes>();
const noteRoots = new WeakMap<Element, Root>();
const listeners = new Set<() => void>();

const subscribe = (listener: () => void): (() => void) => {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
};
const read = (host: Element | undefined): Notes => (host && notes.get(host)) || EMPTY;

/** Stores the notes and redraws what reads them, before returning (as an element added by hand was there at once). */
function write(host: Element, next: Notes): void {
  notes.set(host, next);
  flushSync(() => {
    listeners.forEach((listener) => listener());
  });
}

/** A drawer drawn again starts without notes (its draw is a new generation, as an innerHTML was). */
export function gitGraphResetDrawerNotes(host: Element): void {
  notes.delete(host);
  const root = noteRoots.get(host);
  if (!root) return;
  noteRoots.delete(host);
  try {
    flushSync(() => root.unmount());
  } catch {
    // The note was taken out of the drawer by whoever replaced the drawer's content: nothing left to remove.
  }
}

/** The export note: after the ones already at the end of the drawer. */
export function gitGraphAddDrawerNote(host: Element, note: DrawerNote): void {
  // A stand-in for the drawer (a test's) has nowhere to draw into.
  if ((host as Node).nodeType !== 1) return;
  const exported = [...read(host).exported, note];
  const root = noteRoots.get(host);
  if (root) {
    write(host, { ...read(host), exported });
    return;
  }
  notes.set(host, { ...read(host), exported });
  const created = createRoot(document.createDocumentFragment());
  noteRoots.set(host, created);
  flushSync(() => created.render(createPortal(<DrawerNotes host={host} />, host)));
}

/** The parse error under the Advanced textarea (null: none). */
export function gitGraphSetAdvancedError(host: Element, message: string | null): void {
  write(host, { ...read(host), advancedError: message });
}

export function gitGraphAdvancedError(host: Element): string | null {
  return read(host).advancedError;
}

function DrawerNotes({ host }: Readonly<{ host: Element }>) {
  const current = useSyncExternalStore(subscribe, () => read(host));
  return (
    <>
      {current.exported.map((note, i) => (
        <div key={i} className={note.className}>
          {note.text}
        </div>
      ))}
    </>
  );
}

/** The parse error right after the Advanced textarea. */
export function AdvancedError({ host }: Readonly<{ host?: Element | undefined }>) {
  const message = useSyncExternalStore(subscribe, () => read(host).advancedError);
  return message === null ? null : (
    <div id="gg-pref-advanced-error" className="gg-dialog-error">
      {message}
    </div>
  );
}
