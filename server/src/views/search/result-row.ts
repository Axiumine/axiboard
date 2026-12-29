// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What a line of the results says: a file, or one of its matches with what would replace it.
import { matchParts, replacementText, splitPath, type ResultRow, type SearchForm } from '@axiboard/shared/file-search';
import type { ListRow } from '../../ui/list';

export function resultRow(row: ResultRow, form: SearchForm, replacing: boolean): ListRow {
  if (row.kind === 'file') {
    const { name, folder } = splitPath(row.file.path);
    return { title: name, detail: `${folder} (${row.file.matches.length})`.trim(), mark: row.collapsed ? '▸' : '▾', tone: 'accent' };
  }
  const { before, text, after } = matchParts(row.match);
  const shown = replacing && form.replace !== '' ? `⟦${text} → ${replacementText(form, row.match)}⟧` : `⟦${text}⟧`;
  return { title: `${before}${shown}${after}`, detail: String(row.match.line), indent: 4 };
}
