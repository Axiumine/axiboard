// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Vim mode (@replit/codemirror-vim), loaded the first time the "Vim Mode"
// preference is on (editor/vim-hook.mjs). Its CodeMirror is the editor's own
// (one copy for the whole build): see scripts/editor-chunks.mjs.
import type { EditorView } from '@codemirror/view';
import { vim, getCM, Vim } from '@replit/codemirror-vim';

// :w saves, as the editor's Cmd/Ctrl+S does (the panel around it hears cm-save).
Vim.defineEx('write', 'w', (cm: { cm6?: EditorView }) => {
  const view = cm.cm6;
  if (view) view.dom.dispatchEvent(new CustomEvent('cm-save', { bubbles: true }));
});

export { vim, getCM, Vim };
