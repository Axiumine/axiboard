// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Vim mode, off by default: the "Vim Mode" preference (status bar menu,
// right-click menu, Settings › Editor). The first time it is on, the add-on
// (editor/addons/vim.mjs) loads and every editor gets it; its extension goes
// first, as Vim asks, so that it sees the keys before the editor's keymaps.
//
// The app's keys stay the app's: a plugin placed before Vim's runs the keys
// of the 'ax-editor-keys' scope (find, replace, find next, go to line, save,
// go to symbol: Cmd/Ctrl+F, Cmd+G, Ctrl+G, Cmd/Ctrl+S, Cmd/Ctrl+Shift+O …)
// before Vim can take them. Escape is Vim's: from Insert back to Normal; in
// Normal mode it reaches the editor, which closes the find bar.
// The status bar shows the mode (NORMAL, INSERT, VISUAL …).
import { StateField, StateEffect } from '@codemirror/state';
import type { Extension } from '@codemirror/state';
import { ViewPlugin, type EditorView } from '@codemirror/view';
import { loadAddon, loadedAddon } from './addons';
import { runEditorKeys } from './find';
import type * as VimAddonModule from './addons/vim';
import { effectsOf } from './effects';
import { fieldOf, textOr } from '../../common/unknown-values';

/** What the Vim add-on exports (editor/addons/vim.ts). */
type VimAddon = typeof VimAddonModule;
/** What Vim says on a mode change. */
interface VimModeChange {
  mode?: string;
  subMode?: string;
}

const setVimMode = StateEffect.define<string | null>();

/** The Vim mode the status bar shows: null when Vim is off. */
const vimMode = StateField.define<string | null>({
  create: () => null,
  update(value, tr) {
    for (const e of effectsOf(tr)) if (e.is(setVimMode)) return e.value;
    return value;
  },
});

/** The app's keys, before Vim sees them. */
const appKeysFirst = ViewPlugin.define(() => ({}), {
  eventHandlers: {
    keydown(event, view) {
      if (!runEditorKeys(view, event)) return false;
      event.preventDefault();
      return true;
    },
  },
});

/** The name of a visual mode, by the kind of selection it makes. */
function visualName(subMode: string | undefined): string {
  if (subMode === 'linewise') return 'VISUAL LINE';
  return subMode === 'blockwise' ? 'VISUAL BLOCK' : 'VISUAL';
}

function modeName(e: VimModeChange | null | undefined): string {
  if (!e) return 'NORMAL';
  const mode = textOr(e.mode, 'normal');
  return mode === 'visual' ? visualName(e.subMode) : mode.toUpperCase();
}

/** Follows Vim's mode for the status bar. */
const modeTracker = ViewPlugin.fromClass(
  class {
    declare view: EditorView;
    declare cm: ReturnType<VimAddon['getCM']> | null;
    declare onMode: (e: VimModeChange) => void;
    constructor(view: EditorView) {
      this.view = view;
      const addon = loadedAddon('vim');
      this.cm = addon && addon.getCM(view);
      this.onMode = (e) => this.show(modeName(e));
      if (this.cm) this.cm.on('vim-mode-change', this.onMode);
      this.show('NORMAL');
    }
    show(mode: string) {
      void Promise.resolve().then(() => {
        if (this.view.state.field(vimMode, false) !== mode) this.view.dispatch({ effects: setVimMode.of(mode) });
      });
    }
    destroy() {
      if (this.cm) this.cm.off('vim-mode-change', this.onMode);
      // The field outlives the plugin (Vim off): show nothing.
      const view = this.view;
      void Promise.resolve().then(() => {
        try {
          if (view.state.field(vimMode, false)) view.dispatch({ effects: setVimMode.of(null) });
        } catch {
          // The editor was destroyed with the plugin: there is no status bar left to tell.
        }
      });
    }
  },
);

/**
 * The editor's Vim extensions for the preference: Vim when it is on and its
 * add-on is loaded; when it is on and not loaded yet, nothing now, and
 * `whenLoaded` once it is (the preferences reconfigure every editor then).
 */
function vimExtension(on: boolean, whenLoaded: () => void): Extension[] {
  if (!on) return [];
  const addon = loadedAddon('vim');
  if (!addon) {
    loadAddon<VimAddon>('vim').then(whenLoaded, (err: unknown) => console.error('[vim]', fieldOf(err, 'message')));
    return [];
  }
  return [appKeysFirst, addon.vim({ status: false }), modeTracker];
}

export { vimExtension, vimMode, appKeysFirst, modeName };
