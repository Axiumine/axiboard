// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What the file in the editor is on disk after it was written to, as the desktop's viewer follows it: taken in place,
// the cursor where it was; with edits here, kept aside until the user says which stays.
import type { TextareaRenderable } from '@opentui/core';
import { useState, type RefObject } from 'react';
import { messageOf, useShell, type Shell } from '../../ui/hooks';
import { isHeld, isMixed, withLf } from '../../ui/line-endings';
import { openDocument, refPath, type FileRef, type OpenedDocument } from './document';
import { useWatched } from './use-watch';

export type Text = Extract<OpenedDocument, { kind: 'text' }>;

export interface Saved {
  content: string;
  version: string;
  missing: boolean;
  /** The file has more than one kind of line end, which `content` no longer says once it is what a save sent. */
  mixed: boolean;
  /** What the unsaved text started from, while that is not what the file has. */
  base?: string;
}

interface Written {
  /** What the file has, as last read or saved. */
  readonly saved: RefObject<Saved>;
  /** Says whether the text differs from it. */
  readonly note: (text: string) => void;
  /** The text is now the file's, with its line endings. */
  readonly took: (content: string) => void;
}

interface Editor {
  readonly area: RefObject<TextareaRenderable | null>;
  readonly written: Written;
  /** The file as it is on disk, when the unsaved text kept for it started from another. */
  readonly conflict?: Text | null | undefined;
}

export interface Disk {
  /** The file as it is now, while the text here has edits it does not. */
  readonly changed: Text | null;
  readonly comparing: boolean;
  /**
   * Reads the file again: what is typed here is lost, but for what is typed while it is read with `keepTyped`, as after
   * another window saved: that stays, and the file is held as one that changed under edits.
   */
  readonly read: (keepTyped?: boolean) => Promise<void>;
  /** Asks what to do with a file that changed under edits. */
  readonly ask: (changed: Text) => Promise<void>;
  /** What was kept aside is answered, as by a save. */
  readonly forget: () => void;
  /** From the comparison to the text. */
  readonly back: () => void;
}

const savedAs = ({ content, version }: Text): Saved => ({ content, version, missing: false, mixed: isMixed(content) });

const CHOICES = [
  { id: 'reload', title: 'Reload it', detail: 'Your edits are lost' },
  { id: 'keep', title: 'Keep mine', detail: 'A save writes over the new file' },
  { id: 'compare', title: 'Compare' },
];

/** Puts what was read in the textarea, the cursor where it was. */
function put({ area, written }: Editor, now: Text): void {
  const box = area.current;
  // Closed while it was read.
  if (!box) return;
  written.saved.current = savedAs(now);
  written.took(now.content);
  const shown = withLf(now.content);
  if (box.plainText !== shown) {
    const { row, col } = box.logicalCursor;
    box.setText(now.content);
    box.setCursor(row, col);
  }
  written.note(shown);
}

/** The edits stay, and start from the file as it is now: a save writes over it. */
function keep({ area, written }: Editor, now: Text): void {
  written.saved.current = savedAs(now);
  written.note(String(area.current?.plainText));
}

/** The file as it is now, or null after saying why it cannot be read or edited. */
async function readAsked(file: FileRef, { link, dialogs }: Pick<Shell, 'link' | 'dialogs'>): Promise<Text | null> {
  try {
    const now = await openDocument(link, file);
    if (now.kind === 'text') return now;
    dialogs.notice(now.reason, 'error');
  } catch (error) {
    dialogs.notice(messageOf(error), 'error');
  }
  return null;
}

export function useDisk(file: FileRef, editor: Editor): Disk {
  const { area, written } = editor;
  const shell = useShell();
  const { link, dialogs } = shell;
  const [changed, setChanged] = useState<Text | null>(editor.conflict ?? null);
  const [comparing, setComparing] = useState(false);
  const forget = (): void => {
    setChanged(null);
    setComparing(false);
  };
  const take = (now: Text): void => {
    put(editor, now);
    forget();
  };
  const read = async (keepTyped = false): Promise<void> => {
    const shown = area.current?.plainText;
    const now = await readAsked(file, shell);
    if (!now) return;
    if (keepTyped && area.current?.plainText !== shown) setChanged(now);
    else take(now);
  };
  const follow = async (): Promise<void> => {
    // One that is gone has nothing to show: the computer tells when it is back.
    const now = await openDocument(link, file).catch(() => null);
    if (now?.kind !== 'text') return;
    const known = written.saved.current.content;
    if (isHeld(now.content, known)) {
      // The question of a draft that started from another text is not answered by a write that changed nothing.
      if (written.saved.current.base === undefined) forget();
      return;
    }
    const mine = String(area.current?.plainText);
    if (mine !== withLf(known) && mine !== withLf(now.content)) setChanged(now);
    else take(now);
  };
  useWatched(refPath(file), () => void follow());
  const ask = async (now: Text): Promise<void> => {
    const picked = await dialogs.pick({ title: 'This file changed on disk', choices: CHOICES });
    if (picked === 'reload') take(now);
    else if (picked === 'compare') setComparing(true);
    else if (picked === 'keep') {
      keep(editor, now);
      forget();
    }
  };
  return { changed, comparing, read, ask, forget, back: () => setComparing(false) };
}
