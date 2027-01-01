// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Highlights the editor's text a moment after it changes: with OpenTUI's grammar where it has one, else by its words
// (editor-tokens.ts).
import { getTreeSitterClient, type TextareaRenderable } from '@opentui/core';
import type { LanguageName } from '@axiboard/shared/code-languages';
import { useCallback, useEffect, useRef, type RefObject } from 'react';
import { useSyntaxStyle } from '../../ui/syntax';
import { HIGHLIGHT_LIMIT, paintHighlights, type Capture } from './editor-highlight';
import { colouredAs } from './editor-language';
import { tokenize } from './editor-tokens';

const PAUSE_MS = 150;

/** The languages OpenTUI carries a tree-sitter grammar for. */
const GRAMMARS: Readonly<Partial<Record<LanguageName, string>>> = { JavaScript: 'javascript', TypeScript: 'typescript', TSX: 'typescriptreact', Markdown: 'markdown', Zig: 'zig' };

/** The coloured pieces of a text; none for one of no language, or too long to colour as it is typed. */
async function capturesOf(content: string, language: LanguageName | null): Promise<readonly Capture[]> {
  if (language === null || content.length > HIGHLIGHT_LIMIT) return [];
  const grammar = GRAMMARS[language];
  if (grammar === undefined) return tokenize(content, language);
  const { highlights } = await getTreeSitterClient().highlightOnce(content, grammar);
  return highlights ?? [];
}

export interface Painting {
  /** Chosen by hand; else the file's own. */
  readonly language?: LanguageName | undefined;
  /** Painted over the colours, as the other cursors. */
  readonly extra?: ((area: TextareaRenderable) => void) | undefined;
}

/** Answers what to call when the text changed. */
export function useHighlight(area: RefObject<TextareaRenderable | null>, path: string, { language, extra }: Painting = {}): () => void {
  const style = useSyntaxStyle();
  const name = language ?? colouredAs(path);
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  const over = useRef(extra);
  over.current = extra;
  const paint = useCallback(async () => {
    const content = area.current?.plainText;
    if (content === undefined) return;
    const captures = await capturesOf(content, name);
    // Written on meanwhile: the next change paints.
    if (area.current && !area.current.isDestroyed && area.current.plainText === content) {
      paintHighlights(area.current, captures, (capture) => style.getStyleId(capture));
      over.current?.(area.current);
    }
  }, [area, name, style]);
  const later = useCallback(() => {
    clearTimeout(timer.current);
    // A highlight that fails leaves the text plain: nothing to tell.
    timer.current = setTimeout(() => void paint().catch(Boolean), PAUSE_MS);
  }, [paint]);
  useEffect(() => {
    later();
    return () => clearTimeout(timer.current);
  }, [later]);
  return later;
}
