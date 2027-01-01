// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The editor's copy of its unsaved text: written as it is typed and at the latest when the editor goes, and taken over
// when another window changes it, as the desktop's viewers stay in step.
import type { TextareaRenderable } from '@opentui/core';
import { useEffect, useState, type RefObject } from 'react';
import { useEngineEvent, useShell } from '../../ui/hooks';
import { withLf } from '../../ui/line-endings';
import { refPath, type FileRef } from './document';
import { withBox } from './editor-doc';
import { createKeeper, type Draft, type Held, type Keeper } from './editor-drafts';

export interface Kept {
  readonly keeper: Keeper;
  /** Why the copy could not be written; null while it is. */
  readonly failed: string | null;
}

interface Holding {
  readonly area: RefObject<TextareaRenderable | null>;
  readonly read: () => Held;
  readonly draft: Draft | null;
  readonly note: (text: string) => void;
  /** Another window saved the file, or let the edits go: it is read again. */
  readonly clean: () => unknown;
}

/** Another window's text, the cursor where it was. */
function take(area: TextareaRenderable, content: string): void {
  const shown = withLf(content);
  if (area.plainText === shown) return;
  const { row, col } = area.logicalCursor;
  area.replaceText(shown);
  area.setCursor(row, col);
}

export function useKeeper(file: FileRef, holding: Holding): Kept {
  const { link, dialogs } = useShell();
  const [failed, setFailed] = useState<string | null>(null);
  const [keeper] = useState(() => {
    let told: string | null = null;
    return createKeeper({
      link,
      path: refPath(file),
      read: () => holding.read(),
      stored: holding.draft,
      failed: (why) => {
        setFailed(why);
        if (why !== null && why !== told) dialogs.notice(`Axiboard could not keep a copy of your unsaved changes (${why}). Save the file.`, 'error');
        told = why;
      },
    });
  });
  // A draft that says what the file says goes at once; what waits to be written is, as the editor goes.
  useEffect(() => {
    keeper.flush();
    return keeper.flush;
  }, [keeper]);
  useEngineEvent(({ event, args }) => {
    if (event !== 'draft-changed') return;
    const heard = keeper.heard(args[0]);
    if (!heard) return;
    withBox(holding.area.current, (area) => {
      take(area, heard.content);
      holding.note(area.plainText);
    });
    if (!heard.dirty) holding.clean();
  });
  return { keeper, failed };
}
