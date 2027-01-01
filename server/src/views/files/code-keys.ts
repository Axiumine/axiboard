// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The keys of what stands over the editor (a list of suggestions, a signature, a hover), taken before anything else hears
// them: the textarea, and the editor's own Escape, get what is left.
import type { KeyEvent } from '@opentui/core';
import { useRenderer } from '@opentui/react';
import { useEffect, useRef } from 'react';
import { keyName, useShell } from '../../ui/hooks';

/** While `active`, each key named here runs and goes no further; one that answers false leaves the key to the text. */
export function useTakenKeys(active: boolean, bindings: Readonly<Partial<Record<string, () => unknown>>>): void {
  const renderer = useRenderer();
  const { keysFree } = useShell();
  const latest = useRef(bindings);
  latest.current = bindings;
  const live = active && keysFree;
  useEffect(() => {
    if (!live) return undefined;
    const take = (event: KeyEvent): void => {
      const run = latest.current[keyName(event)];
      if (!run || run() === false) return;
      event.preventDefault();
      event.stopPropagation();
    };
    renderer.keyInput.prependListener('keypress', take);
    return () => {
      renderer.keyInput.off('keypress', take);
    };
  }, [live, renderer]);
}
