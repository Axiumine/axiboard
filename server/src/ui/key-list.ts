// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Every key that works now, as a list, each run from there: for those the status line has no room for. It opens on "?"
// outside a text field and a terminal, on a click on the "…" of the status line, and as the command "view-keys".
import { useContext, useEffect, useState } from 'react';
import type { Dialogs, KeyBinding } from './contract';
import { useUntakenKey } from './escape-back';
import { TypingContext, useShell } from './hooks';
import { keyLabel, type KeyStore } from './key-store';

/** The keys that have a name, as the status line: one with none is a second way to another, or is said in the view. */
export async function listKeys(dialogs: Dialogs, bindings: readonly KeyBinding[]): Promise<void> {
  const named = bindings.flatMap(({ key, label, run }) => (label ? [{ key, label, run }] : []));
  if (!named.length) {
    dialogs.notice('No keys here but those after the prefix');
    return;
  }
  const choices = named.map(({ key, label }, at) => ({ id: String(at), title: label, detail: keyLabel(key) }));
  const picked = await dialogs.pick({ title: 'Keys of this view', choices });
  if (picked !== null) named[Number(picked)]?.run();
}

/**
 * Answers how to open the list; `free` while nothing is over the views. It opens after the draw in which that is so: what
 * the palette closes over has by then said its keys again.
 */
export function useKeyList(keys: KeyStore, free: boolean): () => void {
  const { dialogs } = useShell();
  const [wanted, setWanted] = useState(false);
  const typing = useContext(TypingContext);
  const open = (): void => setWanted(true);
  // "?" that no field and no terminal takes.
  useUntakenKey((event) => event.name === '?' && free && typing.count === 0, open);
  useEffect(() => {
    if (!wanted || !free) return;
    setWanted(false);
    void listKeys(dialogs, keys.shown.get().flat());
  }, [wanted, free, dialogs, keys]);
  return open;
}
