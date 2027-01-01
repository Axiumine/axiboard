// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The editor's copy of its unsaved text: written as it is typed and at the latest when the editor goes, and taken over
// when another window changes it, as the desktop's viewers stay in step. A change that comes while something typed here
// waits is not taken: the user says which of the two stays.
import type { TextareaRenderable } from '@opentui/core';
import { useEffect, useState, type RefObject } from 'react';
import { useEngineEvent, useShell } from '../../ui/hooks';
import { withLf } from '../../ui/line-endings';
import { refPath, type FileRef } from './document';
import { withBox } from './editor-doc';
import { createKeeper, type Draft, type Heard, type Held, type Keeper } from './editor-drafts';

export interface Kept {
  readonly keeper: Keeper;
  /** Why the copy could not be written; null while it is. */
  readonly failed: string | null;
  /** Another window's change that waits for the user; no copy is written meanwhile. */
  readonly clash: Heard | null;
  /** The two are on screen, one against the other. */
  readonly comparing: boolean;
  /** Asks which of the two stays; answers false when the user said neither. */
  readonly ask: () => Promise<boolean>;
  /** From the comparison to the text. */
  readonly back: () => void;
}

interface Holding {
  readonly area: RefObject<TextareaRenderable | null>;
  readonly read: () => Held;
  readonly draft: Draft | null;
  readonly note: (text: string) => void;
  /** Another window saved the file, or let the edits go: it is read again. */
  readonly clean: () => unknown;
}

const CHOICES = [
  { id: 'mine', title: 'Keep mine', detail: 'The other window gets your text' },
  { id: 'theirs', title: 'Take the other window’s', detail: 'What you typed here goes' },
  { id: 'compare', title: 'Compare' },
];

/** Another window's text, the cursor where it was. */
function take(area: TextareaRenderable, content: string): void {
  const shown = withLf(content);
  if (area.plainText === shown) return;
  const { row, col } = area.logicalCursor;
  area.replaceText(shown);
  area.setCursor(row, col);
}

/** Puts the other window's text in the editor. */
function put({ area, note, clean }: Holding, heard: Heard): void {
  withBox(area.current, (box) => {
    take(box, heard.content);
    note(box.plainText);
  });
  if (!heard.dirty) clean();
}

interface Keeping {
  readonly keeper: Keeper;
  readonly failed: string | null;
  readonly clash: Heard | null;
}

function useMade(file: FileRef, holding: Holding): Keeping {
  const { link, dialogs } = useShell();
  const [failed, setFailed] = useState<string | null>(null);
  const [clash, setClash] = useState<Heard | null>(null);
  const [keeper] = useState(() => {
    let told: string | null = null;
    return createKeeper({
      link,
      path: refPath(file),
      read: () => holding.read(),
      stored: holding.draft,
      clashed: setClash,
      failed: (why) => {
        setFailed(why);
        if (why !== null && why !== told) dialogs.notice(`Axiboard could not keep a copy of your unsaved changes (${why}). Save the file.`, 'error');
        told = why;
      },
    });
  });
  return { keeper, failed, clash };
}

export function useKeeper(file: FileRef, holding: Holding): Kept {
  const { dialogs } = useShell();
  const { keeper, failed, clash } = useMade(file, holding);
  const [comparing, setComparing] = useState(false);
  // A draft that says what the file says goes at once; what waits to be written is, as the editor goes.
  useEffect(() => {
    keeper.flush();
    return keeper.flush;
  }, [keeper]);
  useEngineEvent(({ event, args }) => {
    if (event !== 'draft-changed') return;
    const heard = keeper.heard(args[0]);
    if (heard) put(holding, heard);
  });
  const ask = async (): Promise<boolean> => {
    const picked = await dialogs.pick({ title: 'This file changed in another window', choices: CHOICES });
    setComparing(picked === 'compare');
    if (picked !== 'mine' && picked !== 'theirs') return false;
    const theirs = keeper.answer(picked);
    if (theirs) {
      put(holding, theirs);
      keeper.flush();
    }
    return true;
  };
  return { keeper, failed, clash, comparing: comparing && clash !== null, ask, back: () => setComparing(false) };
}
