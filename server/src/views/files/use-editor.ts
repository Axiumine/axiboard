// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The text being edited: what is saved, what is not, and saving it.
import type { TextareaRenderable } from '@opentui/core';
import { useRef, useState, type RefObject } from 'react';
import { useShell, useUnsaved } from '../../ui/hooks';
import { asRead, withLf } from '../../ui/line-endings';
import { refName, type FileRef } from './document';
import { saveDraft } from './editor-save';
import { useDisk, type Disk, type Saved, type Text } from './use-disk';

export interface Editing {
  readonly area: RefObject<TextareaRenderable | null>;
  readonly dirty: boolean;
  readonly saving: boolean;
  /** What the last save wrote; null before one. The change marks are measured from it then. */
  readonly lastSave: string | null;
  /** The text as it is now. */
  readonly text: () => string;
  readonly changed: () => void;
  readonly save: () => Promise<void>;
  /** Reads the file again; with edits, it asks first, as they are lost. */
  readonly reload: () => Promise<void>;
  /** With edits, the shell asks first. */
  readonly close: () => void;
  /** The file as it changes on disk under the editor. */
  readonly disk: Disk;
}

/** What the file has, as last read or saved, and whether the textarea differs from it. */
function useWritten(opened: Text) {
  const saved = useRef<Saved>({ content: opened.content, version: opened.version, missing: opened.missing ?? false });
  const [dirty, setDirty] = useState(false);
  const note = (text: string): void => setDirty(text !== withLf(saved.current.content));
  return { saved, dirty, note };
}

export function useEditor(file: FileRef, opened: Text): Editing {
  const { link, dialogs, navigation } = useShell();
  const area = useRef<TextareaRenderable>(null);
  const written = useWritten(opened);
  useUnsaved(written.dirty ? `your edits of ${refName(file)}` : null);
  const [saving, setSaving] = useState(false);
  const [lastSave, setLastSave] = useState<string | null>(null);
  const text = (): string => String(area.current?.plainText);
  const disk = useDisk(file, { area, written });
  const reload = async (): Promise<void> => {
    // Changed on disk under the edits: which stays is asked.
    if (disk.changed) return disk.ask(disk.changed);
    if (written.dirty && !(await dialogs.confirm({ title: 'Reload the file?', text: `Your changes to ${refName(file)} are lost.`, yes: 'Reload', danger: true }))) return;
    await disk.read();
  };
  const save = async (): Promise<void> => {
    const content = asRead(text(), written.saved.current.content);
    setSaving(true);
    const outcome = await saveDraft({ link, dialogs }, file, { ...written.saved.current, content });
    setSaving(false);
    if (outcome.kind === 'reload') return disk.read();
    if (outcome.kind !== 'saved') return;
    written.saved.current = { content, version: outcome.version, missing: false };
    setLastSave(content);
    written.note(text());
    disk.forget();
    // nosemgrep: ajinabraham.njsscan.dos.regex_dos.regex_dos -- an anchored name with nothing repeated
    dialogs.notice(/^local(\.env)?\.sh$/.test(refName(file)) ? 'Saved. Running sessions keep the environment they started with.' : 'Saved');
  };
  return { area, dirty: written.dirty, saving, lastSave, text, changed: () => written.note(text()), save, reload, close: () => navigation.close(), disk };
}
