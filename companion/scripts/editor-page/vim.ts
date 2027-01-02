// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Vim's keys and modes, for the computers and the tablets that want them. Its package is a script of its own, which the app
// puts in the page the first time it is asked for, as the grammars (languages.ts, scripts/build-editor-html.mjs).
import { Compartment, StateEffect, StateField, type Extension } from '@codemirror/state';
import { ViewPlugin, type EditorView } from '@codemirror/view';

interface VimMode {
  mode?: string;
  subMode?: string;
}
interface VimKeys {
  on(event: 'vim-mode-change', heard: (mode: VimMode) => void): void;
  off(event: 'vim-mode-change', heard: (mode: VimMode) => void): void;
}
/** What the script of Vim registers (VIM_SOURCE of grammars.ts). */
export interface VimAddon {
  vim(options: { status: boolean }): Extension;
  getCM(view: EditorView): VimKeys | null;
}

const setMode = StateEffect.define<string | null>();
/** The mode as the status line shows it; null without Vim. */
export const vimField = StateField.define<string | null>({
  create: () => null,
  update(value, tr) {
    for (const effect of tr.effects) if (effect.is(setMode)) return effect.value;
    return value;
  },
});
export const vimMode = new Compartment();

/** As the desktop names them (src/renderer/editor/vim-hook.ts). */
export function modeName({ mode = 'normal', subMode }: VimMode): string {
  if (mode !== 'visual') return mode.toUpperCase();
  return subMode === 'linewise' ? 'VISUAL LINE' : subMode === 'blockwise' ? 'VISUAL BLOCK' : 'VISUAL';
}

const following = (addon: VimAddon) =>
  ViewPlugin.define((view) => {
    const keys = addon.getCM(view);
    // After the change that is being made: an editor takes no other one meanwhile.
    const show = (mode: string | null) => void Promise.resolve().then(() => (view.dom.isConnected ? view.dispatch({ effects: setMode.of(mode) }) : undefined));
    const heard = (mode: VimMode) => show(modeName(mode));
    keys?.on('vim-mode-change', heard);
    show('NORMAL');
    return {
      destroy() {
        keys?.off('vim-mode-change', heard);
        show(null);
      },
    };
  });

/** Vim in the editor, before every other key, or out of it. */
export function putVim(view: EditorView, addon: VimAddon | null): void {
  view.dispatch({ effects: vimMode.reconfigure(addon ? [addon.vim({ status: false }), following(addon)] : []) });
}
