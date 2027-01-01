// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The keys of the files of a commit or a comparison, beside their diff.
import type { KeyBinding } from '../../ui/contract';
import { turnDiffLayout } from '../../ui/diff-layout';
import { escapeIsHeld, useKeys } from '../../ui/hooks';
import type { FileMode } from './file-actions';

export interface FilesKeys {
  readonly focused: boolean;
  readonly side: 'left' | 'right';
  readonly mode: FileMode;
  readonly canWhole: boolean;
  readonly canWorking: boolean;
  /** A code review is under way. */
  readonly reviewing: boolean;
  /** To the list. */
  readonly list: () => void;
  /** To the diff of the file in front. */
  readonly enter: () => void;
  readonly show: (mode: FileMode) => void;
  readonly close: () => void;
  readonly menu: () => void;
  readonly turnTree: () => void;
  readonly review: () => void;
  readonly mark: () => void;
  /** "Who changed it" of the file in front; null where there is none to ask about. */
  readonly who: (() => void) | null;
}

/** A key that turns the right side to a way of showing the file, and back to its diff. */
function turning(keys: FilesKeys, { key, mode, label }: { key: string; mode: FileMode; label: string }): KeyBinding {
  const on = keys.mode === mode;
  return { key, label: on ? 'diff' : label, run: () => keys.show(on ? 'diff' : mode) };
}

/** What the list alone takes: beside it the diff has keys of its own. */
function listKeys(keys: FilesKeys): KeyBinding[] {
  if (keys.side !== 'left') return [];
  return [
    { key: 'v', label: 'split', run: turnDiffLayout },
    { key: '.', label: 'actions', run: keys.menu },
    { key: 't', label: 'tree or list', run: keys.turnTree },
    { key: 'shift+r', label: keys.reviewing ? 'end review' : 'start review', run: keys.review },
    ...(keys.reviewing ? [{ key: 'space', label: 'reviewed', run: keys.mark }] : []),
    ...(keys.who ? [{ key: 'b', label: 'who changed it', run: keys.who }] : []),
  ];
}

export function useFilesKeys(keys: FilesKeys): void {
  const back = (): void => {
    if (escapeIsHeld()) return;
    if (keys.side === 'right') keys.list();
    else keys.close();
  };
  useKeys(keys.focused, [
    { key: 'escape', label: 'back', run: back },
    { key: 'left', label: 'files', run: keys.list },
    { key: 'right', label: 'diff', run: keys.enter },
    ...listKeys(keys),
    // Every file's diff at once: find goes over them all.
    turning(keys, { key: 'a', mode: 'all', label: 'all files' }),
    ...(keys.canWhole ? [turning(keys, { key: 'o', mode: 'whole', label: 'whole file' })] : []),
    ...(keys.canWorking ? [turning(keys, { key: 'w', mode: 'working', label: 'working file' })] : []),
  ]);
}
