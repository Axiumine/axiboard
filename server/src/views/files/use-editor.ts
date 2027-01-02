// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The text being edited: what is saved, what is not, saving it, and the copy of the unsaved text the engine keeps
// (editor-drafts.ts), which brings it back after a lost line, a crash or a restart.
import type { TextareaRenderable } from '@opentui/core';
import { detectEol } from '@axiboard/shared/editor-text';
import { useRef, useState, type RefObject } from 'react';
import type { Dialogs } from '../../ui/contract';
import { useShell } from '../../ui/hooks';
import { isMixed, withLf } from '../../ui/line-endings';
import { plainText } from '../../ui/plain-text';
import { refName, type FileRef } from './document';
import type { Draft } from './editor-drafts';
import { saveDraft } from './editor-save';
import { useDisk, type Disk, type Saved, type Text } from './use-disk';
import { useKeeper, type Kept } from './use-keeper';

export interface Editing {
  readonly area: RefObject<TextareaRenderable | null>;
  /** What the textarea starts with: the unsaved text kept for the file, else the file's. */
  readonly initial: string;
  readonly dirty: boolean;
  readonly saving: boolean;
  /** What the last save wrote; null before one. The change marks are measured from it then. */
  readonly lastSave: string | null;
  /** The line endings the file is saved with. */
  readonly eol: string;
  readonly setEol: (eol: string) => void;
  /** The text as it is now. */
  readonly text: () => string;
  /** The text as a save would write it, with the line endings chosen. */
  readonly content: () => string;
  readonly changed: () => void;
  /** Answers whether the text is now in the file. */
  readonly save: () => Promise<boolean>;
  /** Reads the file again; with edits, it asks first, as they are lost. */
  readonly reload: () => Promise<void>;
  /** The edits are let go, and their copy with them. */
  readonly discard: () => void;
  /** Whether it differs from the file, this moment. */
  readonly isDirty: () => boolean;
  /** The file as it changes on disk under the editor. */
  readonly disk: Disk;
  readonly kept: Kept;
}

/** No file has this version: a save that passes it is answered CHANGED, and asks. */
export const UNREAD_VERSION = '0'.repeat(40);

interface Opening {
  readonly file: FileRef;
  readonly opened: Text;
  readonly draft: Draft | null;
}

const withEol = (text: string, eol: string): string => (eol === '\r\n' ? withLf(text).replaceAll('\n', '\r\n') : text);

/** Whether a draft says something else than the file: another text, or line ends the user picked. */
const differs = ({ content, eolChosen }: Draft, file: string): boolean => (eolChosen ? content !== file : withLf(content) !== withLf(file));

/** The draft to put back: one that says something else than the file. */
function restored({ opened, draft }: Opening): { draft: Draft | null; conflict: Text | null; saved: Saved } {
  const saved = { content: opened.content, version: opened.version, missing: opened.missing ?? false, mixed: isMixed(opened.content) };
  if (!draft || !differs(draft, opened.content)) return { draft: null, conflict: null, saved };
  // The file moved on since the edits began: which stays is asked, and a save before that asks too.
  if (saved.missing || withLf(draft.base) === withLf(opened.content)) return { draft, conflict: null, saved };
  return { draft, conflict: opened, saved: { ...saved, version: UNREAD_VERSION, base: draft.base } };
}

/** What the file has, as last read or saved, the text here, and whether the two differ. */
function useWritten(opening: Opening) {
  const [start] = useState(() => restored(opening));
  const first = start.draft?.content ?? start.saved.content;
  const saved = useRef<Saved>(start.saved);
  const latest = useRef(withLf(first));
  const eol = useRef(detectEol(first));
  /** The user picked that kind: the save says so. */
  const chosen = useRef(start.draft?.eolChosen === true);
  // In a file of more than one kind, the kind picked changes it whatever it is.
  const isOtherKind = (): boolean => eol.current !== detectEol(saved.current.content) || (chosen.current && saved.current.mixed);
  const isDirty = (): boolean => latest.current !== withLf(saved.current.content) || isOtherKind();
  const [dirty, setDirty] = useState(isDirty);
  const [, setEndings] = useState(eol.current);
  const note = (text: string): void => {
    latest.current = text;
    setDirty(isDirty());
  };
  // Until the user says which stays, the draft keeps the text its edits started from.
  const held = (): Draft & { dirty: boolean } => ({ content: withEol(latest.current, eol.current), base: saved.current.base ?? saved.current.content, ...(chosen.current ? { eolChosen: true } : {}), dirty: isDirty() });
  const endings = (next: string, isChosen = false): void => {
    eol.current = next;
    chosen.current = isChosen;
    setEndings(next);
    setDirty(isDirty());
  };
  return { start, saved, latest, eol, chosen, dirty, note, held, endings, isDirty };
}

interface Reloading {
  readonly file: FileRef;
  readonly kept: Kept;
  readonly disk: Disk;
  readonly dialogs: Dialogs;
  readonly isDirty: () => boolean;
}

/** Reads the file again, once what waits is answered: another window's text, a change on disk, or the edits here. */
async function reloaded({ file, kept, disk, dialogs, isDirty }: Reloading): Promise<void> {
  if (kept.clash) {
    await kept.ask();
    return;
  }
  // Changed on disk under the edits: which stays is asked.
  if (disk.changed) return disk.ask(disk.changed);
  if (isDirty() && !(await dialogs.confirm({ title: 'Reload the file?', text: `Your changes to ${plainText(refName(file))} are lost.`, yes: 'Reload', danger: true }))) return;
  await disk.read();
}

export function useEditor(opening: Opening, saveAs?: (content: string, discard: () => void) => Promise<boolean>): Editing {
  const { file } = opening;
  const { link, dialogs } = useShell();
  const area = useRef<TextareaRenderable>(null);
  const written = useWritten(opening);
  const reread = useRef<() => unknown>(() => undefined);
  const kept = useKeeper(file, { area, read: written.held, draft: opening.draft, note: written.note, clean: () => reread.current() });
  const [saving, setSaving] = useState(false);
  const [lastSave, setLastSave] = useState<string | null>(null);
  const text = (): string => String(area.current?.plainText);
  const changed = (): void => {
    written.note(text());
    kept.keeper.note();
  };
  const disk = useDisk(file, { area, written: { saved: written.saved, note: changed, took: (content) => written.endings(detectEol(content)) }, conflict: written.start.conflict });
  reread.current = () => disk.read(true);
  const reload = (): Promise<void> => reloaded({ file, kept, disk, dialogs, isDirty: written.isDirty });
  const store = async (content: string): Promise<boolean> => {
    const eolChosen = written.chosen.current;
    const outcome = await saveDraft({ link, dialogs }, file, { ...written.saved.current, content, eolChosen });
    if (outcome.kind === 'reload') await disk.read();
    if (outcome.kind !== 'saved') return false;
    // With no kind picked, the computer keeps each line's own end: a file of more than one stays so.
    written.saved.current = { content, version: outcome.version, missing: false, mixed: !eolChosen && written.saved.current.mixed };
    // The choice is written: a later save says nothing of it. Another one, picked while this save was on its way, stays.
    written.chosen.current &&= written.eol.current !== detectEol(content);
    setLastSave(content);
    written.note(text());
    kept.keeper.flush();
    disk.forget();
    // nosemgrep: ajinabraham.njsscan.dos.regex_dos.regex_dos -- an anchored name with nothing repeated
    dialogs.notice(/^local(\.env)?\.sh$/.test(refName(file)) ? 'Saved. Running sessions keep the environment they started with.' : 'Saved');
    return true;
  };
  const content = (): string => withEol(text(), written.eol.current);
  const save = async (): Promise<boolean> => {
    // A save over a text of another window that waits would drop it unread: which of the two stays comes first.
    if (kept.clash && !(await kept.ask())) return false;
    if (saveAs) return saveAs(content(), kept.keeper.discard);
    setSaving(true);
    const done = await store(content());
    setSaving(false);
    return done;
  };
  const setEol = (next: string): void => {
    written.endings(next, true);
    kept.keeper.note();
  };
  return { area, initial: written.latest.current, dirty: written.dirty, saving, lastSave, eol: written.eol.current, setEol, text, content, changed, save, reload, discard: kept.keeper.discard, isDirty: written.isDirty, disk, kept };
}
