// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The editor's status line, as the desktop's status bar: where the cursor is and what is selected, the indentation, the
// line endings, the encoding, the language, word wrap and the Vim mode.
import type { TextareaRenderable } from '@opentui/core';
import type { IndentationSetting } from '@axiboard/shared/editor-text';
import type { LanguageName } from '@axiboard/shared/code-languages';
import type { ReactNode } from 'react';
import { useStore, type Store } from '../../ui/store';
import { useTheme } from '../../ui/theme';

export interface CursorAt {
  /** From 1. */
  readonly line: number;
  readonly column: number;
  /** How many characters are selected. */
  readonly selected: number;
}

export const AT_TOP: CursorAt = { line: 1, column: 1, selected: 0 };

/** Where the textarea's cursor is; the top while there is none. */
export function cursorOf(area: TextareaRenderable | null): CursorAt {
  if (!area) return AT_TOP;
  const { row, col } = area.logicalCursor;
  return { line: row + 1, column: col + 1, selected: area.getSelectedText().length };
}

interface StatusProps {
  readonly at: Store<CursorAt>;
  /** The unsaved text is in no copy now: a crash would lose it. */
  readonly unkept: boolean;
  /** How many cursors write at once; 0 with one alone. */
  readonly cursors: number;
  readonly indent: IndentationSetting;
  readonly eol: string;
  readonly hasBom: boolean;
  readonly language: LanguageName;
  readonly wrap: boolean;
  /** null with Vim mode off. */
  readonly vim: string | null;
}

function place({ line, column, selected }: CursorAt, cursors: number): string {
  const at = `Ln ${line}, Col ${column}`;
  if (cursors) return `${at} (${cursors} selections)`;
  return selected ? `${at} (${selected} selected)` : at;
}

export function EditorStatus({ at, unkept, cursors, indent, eol, hasBom, language, wrap, vim }: StatusProps): ReactNode {
  const theme = useTheme();
  const parts = [unkept ? 'NO COPY KEPT' : '', vim === null ? '' : `-- ${vim.toUpperCase()} --`, place(useStore(at), cursors), indent.insertSpaces ? `Spaces: ${indent.size}` : `Tab Size: ${indent.size}`, eol === '\r\n' ? 'CRLF' : 'LF', hasBom ? 'UTF-8 with BOM' : 'UTF-8', language, wrap ? 'Wrap' : ''];
  return (
    <box height={1} flexShrink={0} paddingLeft={1} overflow="hidden" backgroundColor={theme.surface}>
      <text wrapMode="none" truncate fg={theme.muted}>
        {parts.filter(Boolean).join('  ')}
      </text>
    </box>
  );
}
