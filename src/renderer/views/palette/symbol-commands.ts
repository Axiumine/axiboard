// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The command palette's @: the symbols of the file open in a project's Files tab (functions, classes, headings, keys, as Go to
// Symbol lists them), each going to its place in the editor.
import { editor } from '../../editor/factories';
import type { FilesProject } from '../files-common/paths';
import { projectEditors } from '../project-files/files-tab';
import type { PaletteCommand } from './palette-commands';

/** The symbols of the file on screen in the project's editor; none without one. */
export function symbolCommands(project: FilesProject): PaletteCommand[] {
  const panel = projectEditors.get(project.id)?.panel;
  const view = panel?.isShown() ? panel.editorView : null;
  if (!panel || !view) return [];
  return editor.documentSymbols(view.state).map((symbol, at) => ({
    id: `symbol:${at}`,
    label: symbol.name,
    group: symbol.container ? `${symbol.kind} · ${symbol.container}` : symbol.kind,
    keys: '',
    transient: true,
    run: () => {
      const line = view.state.doc.lineAt(symbol.from);
      panel.selectRange(line.number, symbol.from - line.from, 0);
    },
  }));
}
