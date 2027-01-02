// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What Vim's keys ask of the editor: undo, redo, find, and the ':' line with w, q, wq, x, q! and a line number.
import type { TextareaRenderable } from '@opentui/core';
import type { Dialogs } from '../../ui/contract';
import { withBox } from './editor-doc';
import type { VimAct } from './editor-vim';

export interface VimActsOn {
  readonly area: () => TextareaRenderable | null;
  readonly dialogs: Dialogs;
  readonly find: { readonly open: () => void; readonly step: (direction: 1 | -1) => void };
  readonly save: () => Promise<boolean>;
  readonly discard: () => void;
  readonly close: () => void;
}

async function saveAndClose(on: VimActsOn): Promise<void> {
  if (await on.save()) on.close();
}

/** The words of the ':' line, but for a line number. */
const WORDS: ReadonlyMap<string, (on: VimActsOn) => unknown> = new Map<string, (on: VimActsOn) => unknown>([
  ['w', (on) => on.save()],
  ['wq', saveAndClose],
  ['x', saveAndClose],
  ['q', (on) => on.close()],
  [
    'q!',
    (on) => {
      on.discard();
      on.close();
    },
  ],
]);

async function commandLine(on: VimActsOn): Promise<void> {
  const typed = (await on.dialogs.prompt({ title: 'Vim', label: 'w, q, wq, x, q! or a line number', verb: 'run' }))?.trim() ?? '';
  const line = Number(typed);
  const act = WORDS.get(typed);
  if (Number.isInteger(line) && line > 0) withBox(on.area(), (box) => box.gotoLine(Math.min(line, 1_000_000_000) - 1));
  else if (act) await act(on);
  else if (typed) on.dialogs.notice(`Not a command here: ${typed}`, 'error');
}

const ACTS: Readonly<Record<VimAct, (on: VimActsOn) => void>> = {
  undo: (on) => withBox(on.area(), (box) => box.undo()),
  redo: (on) => withBox(on.area(), (box) => box.redo()),
  find: (on) => on.find.open(),
  next: (on) => on.find.step(1),
  previous: (on) => on.find.step(-1),
  ex: (on) => void commandLine(on),
};

export const vimAct = (act: VimAct, on: VimActsOn): void => ACTS[act](on);
