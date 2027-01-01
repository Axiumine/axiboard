// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Who takes what is typed: several cursors, Vim's keys, or the text with the desktop's Enter and Tab.
import { useShell, useTyping } from '../../ui/hooks';
import type { VimAct } from './editor-vim';
import { vimAct } from './editor-vim-acts';
import { useCursors, type Cursors } from './use-cursors';
import type { Editing } from './use-editor';
import type { Settings } from './use-editor-settings';
import type { Find } from './use-find';
import { useIndentKeys } from './use-indent-keys';
import { useVim, type VimEditing } from './use-vim';

interface ModesOn {
  readonly editing: Editing;
  readonly settings: Settings;
  /** The textarea has the keyboard. */
  readonly live: boolean;
  readonly find: Find;
  readonly openFind: () => void;
}

export function useEditorModes({ editing, settings, live, find, openFind }: ModesOn): { cursors: Cursors; vim: VimEditing } {
  const { dialogs, navigation } = useShell();
  const { area } = editing;
  const cursors = useCursors(area, live);
  const act = (done: VimAct): void => vimAct(done, { area: () => area.current, dialogs, find: { open: openFind, step: find.step }, save: editing.save, discard: editing.discard, close: () => navigation.close() });
  const vim = useVim(area, { enabled: settings.vim, live, indent: settings.indent, act });
  // A letter is the text's, or Vim's: no view takes it.
  useTyping(live);
  const writing = live && (vim.mode === null || vim.mode === 'insert');
  useIndentKeys(area, writing && !cursors.count, settings.indent);
  return { cursors, vim };
}
