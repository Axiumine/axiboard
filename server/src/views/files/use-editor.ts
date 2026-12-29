// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The text being edited: what is saved, what is not, and saving it.
import type { TextareaRenderable } from '@opentui/core';
import { useRef, useState, type RefObject } from 'react';
import { messageOf, useShell } from '../../ui/hooks';
import { asRead, withLf } from '../../ui/line-endings';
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
  /** Reads the file again; with edits, it asks first, as they are lost. */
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
  // A file that is gone is made again by the save, whatever version the draft was written over.
  const missing = opened.missing === true;
  const saved = useRef<Saved>({ content: opened.content, version: missing ? opened.version : (draft?.version ?? opened.version), missing });
  const [dirty, setDirty] = useState(!!draft);
  const note = (text: string): void => {
    const differs = text !== withLf(saved.current.content);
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
  const read = async (): Promise<void> => {
    try {
      const now = await openDocument(link, file);
      if (now.kind !== 'text') {
        dialogs.notice(now.reason, 'error');
        return;
      }
      written.saved.current = { content: now.content, version: now.version, missing: false };
      area.current?.setText(now.content);
      written.note(withLf(now.content));
    } catch (error) {
      dialogs.notice(messageOf(error), 'error');
    }
  };
  const reload = async (): Promise<void> => {
    if (written.dirty && !(await dialogs.confirm({ title: 'Reload the file?', text: `Your changes to ${refName(file)} are lost.`, yes: 'Reload', danger: true }))) return;
    await read();
  };
  const save = async (): Promise<void> => {
    const content = asRead(text(), written.saved.current.content);
    setSaving(true);
    const outcome = await saveDraft({ link, dialogs }, file, { ...written.saved.current, content });
    setSaving(false);
    if (outcome.kind === 'reload') return read();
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
