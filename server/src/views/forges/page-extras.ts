// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What stands over the page of a pull request and of a merge request alike: it has conflicts, other open ones change the
// same files. Each with its line, its key and what the page's menu offers.
import type { KeyBinding } from '../../ui/contract';
import { plainText } from '../../ui/plain-text';
import type { Tone } from '../../ui/tone';
import type { MenuEntry } from './dialogs';

export interface PageExtra {
  readonly line: { readonly text: string; readonly tone: Tone };
  readonly key: KeyBinding;
  readonly entries: readonly MenuEntry[];
}

export function conflictsExtra(base: string, show: () => void, resolve: () => unknown): PageExtra {
  return {
    line: { text: `This branch has conflicts with ${plainText(base)} · x shows them`, tone: 'warning' },
    key: { key: 'x', label: 'conflicts', run: show },
    entries: [
      { title: 'Show conflicts', run: show },
      { title: 'Resolve with an agent', run: resolve },
    ],
  };
}

/** `words` say how many change the same files; `title` is the menu's entry. */
export function overlapExtra(words: string, title: string, show: () => void): PageExtra {
  return { line: { text: `${words} · w shows them`, tone: 'muted' }, key: { key: 'w', label: 'same files', run: show }, entries: [{ title, run: show }] };
}
