// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Vim mode on the textarea (editor-vim.ts): the keys of normal and visual mode are its, Escape leaves insert mode, and
// the app's own keys stay the app's.
import type { KeyEvent, TextareaRenderable } from '@opentui/core';
import type { IndentationSetting } from '@axiboard/shared/editor-text';
import { useRef, useState, type RefObject } from 'react';
import { keyName } from '../../ui/hooks';
import { useTextKeys, writtenBy } from '../../ui/text-keys';
import { applyDoc, docOf, withBox } from './editor-doc';
import { NORMAL, vimKey, type Vim, type VimAct, type VimMode } from './editor-vim';

/** The keys that write no character and are Vim's. */
const NAMED: ReadonlySet<string> = new Set(['escape', 'left', 'right', 'up', 'down', 'home', 'end', 'backspace', 'return', 'tab']);

/** The text area's own keys that take text away: outside insert mode they do nothing, as in Vim. */
const ERASING: ReadonlySet<string> = new Set(['ctrl+w', 'ctrl+u', 'ctrl+k', 'ctrl+d', 'ctrl+shift+d', 'ctrl+backspace', 'ctrl+delete', 'alt+d', 'alt+delete', 'alt+backspace']);

/** A key as editor-vim.ts names it; null for one that is the app's. */
export function vimName(key: Pick<KeyEvent, 'name' | 'ctrl' | 'meta' | 'sequence'>): string | null {
  if (key.meta) return null;
  if (key.ctrl) return key.name === 'r' ? 'ctrl+r' : null;
  if (key.name === 'delete') return 'x';
  return NAMED.has(key.name) ? key.name : writtenBy(key);
}

interface VimOptions {
  readonly enabled: boolean;
  readonly live: boolean;
  readonly indent: IndentationSetting;
  readonly act: (act: VimAct) => void;
}

export interface VimEditing {
  /** null while Vim mode is off. */
  readonly mode: VimMode | null;
  /** Some keys of a command are typed already: Escape drops them. */
  readonly waiting: boolean;
}

export function useVim(area: RefObject<TextareaRenderable | null>, { enabled, live, indent, act }: VimOptions): VimEditing {
  const vim = useRef<Vim>(NORMAL);
  const [shown, setShown] = useState<Vim>(NORMAL);
  const run = (box: TextareaRenderable, name: string): boolean => {
    const step = vimKey({ vim: vim.current, doc: docOf(box), indent }, name);
    if (!step) return false;
    vim.current = step.vim;
    setShown(step.vim);
    if (step.doc) applyDoc(box, step.doc);
    if (step.act) act(step.act);
    return true;
  };
  useTextKeys(live && enabled, (key) => {
    const name = vimName(key);
    // The app still hears these: only the text does not get them.
    let took = name === null && vim.current.mode !== 'insert' && ERASING.has(keyName(key));
    if (name !== null) {
      withBox(area.current, (box) => {
        took = run(box, name);
      });
    }
    return took;
  });
  return { mode: enabled ? shown.mode : null, waiting: enabled && (shown.pending !== '' || shown.count > 0) };
}
