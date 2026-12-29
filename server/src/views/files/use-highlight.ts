// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Highlights the editor's text a moment after it changes.
import { getTreeSitterClient, pathToFiletype, type TextareaRenderable } from '@opentui/core';
import { useCallback, useEffect, useRef, type RefObject } from 'react';
import { useSyntaxStyle } from '../../ui/syntax';
import { HIGHLIGHT_LIMIT, paintHighlights } from './editor-highlight';

const PAUSE_MS = 150;

/** Answers what to call when the text changed. */
export function useHighlight(area: RefObject<TextareaRenderable | null>, path: string): () => void {
  const style = useSyntaxStyle();
  const filetype = pathToFiletype(path);
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  const paint = useCallback(async () => {
    const content = area.current?.plainText;
    if (!filetype || content === undefined || content.length > HIGHLIGHT_LIMIT) return;
    const { highlights } = await getTreeSitterClient().highlightOnce(content, filetype);
    // Written on meanwhile: the next change paints.
    if (highlights && area.current && !area.current.isDestroyed && area.current.plainText === content) {
      paintHighlights(area.current, highlights, (capture) => style.getStyleId(capture));
    }
  }, [area, filetype, style]);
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
