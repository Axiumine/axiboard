// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The text being edited: what is saved, what is not, and saving it.
import type { TextareaRenderable } from '@opentui/core';
import { useRef, useState, type RefObject } from 'react';
import { useShell } from '../../ui/hooks';
import { openDocument, refKey, refName, type FileRef, type OpenedDocument } from './document';
import { saveDraft, type Draft } from './editor-save';

type Text = Extract<OpenedDocument, { kind: 'text' }>;

/** Edits not saved yet, by file: they stay when the user goes to another view. */
export const drafts = new Map<string, Draft>();

export interface Editing {
  readonly area: RefObject<TextareaRenderable | null>;
  /** What the textarea starts with. */
  readonly initial: string;
  readonly dirty: boolean;
  readonly saving: boolean;
  readonly changed: () => void;
  readonly save: () => Promise<void>;
  /** Throws the edits away and reads the file again. */
  readonly reload: () => Promise<void>;
  readonly close: () => Promise<void>;
}

interface Saved {
  content: string;
  version: string;
  missing: boolean;
}

function useWritten(key: string, opened: Text) {
  const draft = drafts.get(key);
  const saved = useRef<Saved>({ content: opened.content, version: draft?.version ?? opened.version, missing: draft?.missing ?? opened.missing ?? false });
  const [dirty, setDirty] = useState(!!draft);
  const note = (text: string): void => {
    const differs = text !== saved.current.content;
    if (differs) drafts.set(key, { content: text, version: saved.current.version, missing: saved.current.missing });
    else drafts.delete(key);
    setDirty(differs);
  };
  return { saved, dirty, initial: draft?.content ?? opened.content, note };
}

export function useEditor(file: FileRef, opened: Text): Editing {
  const { link, dialogs, navigation } = useShell();
  const area = useRef<TextareaRenderable>(null);
  const key = refKey(file);
  const written = useWritten(key, opened);
  const [saving, setSaving] = useState(false);
  const text = (): string => String(area.current?.plainText);
  const reload = async (): Promise<void> => {
    const now = await openDocument(link, file);
    if (now.kind !== 'text') {
      dialogs.notice(now.reason, 'error');
      return;
    }
    written.saved.current = { content: now.content, version: now.version, missing: false };
    area.current?.setText(now.content);
    written.note(now.content);
  };
  const save = async (): Promise<void> => {
    const content = text();
    setSaving(true);
    const outcome = await saveDraft({ link, dialogs }, file, { ...written.saved.current, content });
    setSaving(false);
    if (outcome.kind === 'reload') return reload();
    if (outcome.kind !== 'saved') return;
    written.saved.current = { content, version: outcome.version, missing: false };
    written.note(text());
    dialogs.notice(/^local(\.env)?\.sh$/.test(refName(file)) ? 'Saved. Running sessions keep the environment they started with.' : 'Saved');
  };
  const close = async (): Promise<void> => {
    if (written.dirty && !(await dialogs.confirm({ title: 'Discard your changes?', text: refName(file), yes: 'Discard', danger: true }))) return;
    drafts.delete(key);
    navigation.close();
  };
  return { area, initial: written.initial, dirty: written.dirty, saving, changed: () => written.note(text()), save, reload, close };
}
