// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The files attached to the message in the Chat's composer: chosen, pasted or
// dropped. A file of this computer goes by its own path, nothing is copied; one
// with no file behind it (a screenshot on the clipboard) is saved like the
// phone's attachments first.
import { useState, useSyncExternalStore } from 'react';
import type { ClipboardEvent, DragEvent } from 'react';
import { MAX_ATTACHMENT_BYTES, TOO_LARGE } from '../../../../shared/src/attachment-paste';
import { messageIn } from '../../../common/unknown-values';
import { useFeatureSwitch } from '../../state/useFeatureSwitch';
import { getChatFiles, setChatFiles, settleChatAttachment, subscribeChatDrafts } from './chat-drafts';
import type { ChatAttachment } from './chat-drafts';

let lastId = 0;

// A newline or an escape in a pasted path would press Enter in the terminal, or end the paste.
const CONTROL = /\p{Cc}/u;

function pathOf(file: File): string {
  try {
    return window.api.getPathForFile(file);
  } catch {
    return '';
  }
}

async function save(sessionId: string, id: string, file: File): Promise<void> {
  try {
    const bytes = new Uint8Array(await file.arrayBuffer());
    const saved = await window.api.savePastedAttachment(sessionId, file.name, bytes);
    settleChatAttachment(id, saved.ok ? { path: saved.path } : { error: saved.error });
  } catch (err) {
    settleChatAttachment(id, { error: messageIn(err) ?? 'Could not save the file' });
  }
}

/** Adds one file to a session's message; why it cannot go, when it cannot. */
function add(sessionId: string, file: File): string | undefined {
  const path = pathOf(file);
  if (CONTROL.test(path)) return `${file.name}: that file name cannot be sent`;
  if (!path && file.size > MAX_ATTACHMENT_BYTES) return `${file.name}: ${TOO_LARGE}`;
  const id = `file-${++lastId}`;
  const item: ChatAttachment = { id, name: file.name };
  if (path) item.path = path;
  if (file.type.startsWith('image/')) item.preview = URL.createObjectURL(file);
  setChatFiles(sessionId, { ...getChatFiles(sessionId), items: [...getChatFiles(sessionId).items, item] });
  if (!path) void save(sessionId, id, file);
  return undefined;
}

function attach(sessionId: string, files: readonly File[]): void {
  setChatFiles(sessionId, { ...getChatFiles(sessionId), error: '' });
  const errors = files.flatMap((file) => add(sessionId, file) ?? []);
  if (errors.length) setChatFiles(sessionId, { ...getChatFiles(sessionId), error: errors.join('. ') });
}

const hasFiles = (event: DragEvent): boolean => event.dataTransfer.types.includes('Files');

/** Dropping files on the composer; `dragging` while some are held over it. */
function useFileDrop(accept: boolean, onFiles: (files: File[]) => void) {
  const [dragging, setDragging] = useState(false);
  if (!accept) return { dragging: false, handlers: {} };
  const handlers = {
    onDragOver: (event: DragEvent) => {
      if (!hasFiles(event)) return;
      event.preventDefault();
      event.dataTransfer.dropEffect = 'copy';
      setDragging(true);
    },
    onDragLeave: (event: DragEvent) => {
      const to = event.relatedTarget;
      if (!(to instanceof Node) || !event.currentTarget.contains(to)) setDragging(false);
    },
    onDrop: (event: DragEvent) => {
      if (!hasFiles(event)) return;
      event.preventDefault();
      event.stopPropagation();
      setDragging(false);
      onFiles(Array.from(event.dataTransfer.files));
    },
  };
  return { dragging, handlers };
}

/**
 * The session's attachments and the ways to add one. With the Attachments switch
 * off `on` is false, nothing is listed and paste and drop are left as they were.
 */
export function useChatAttachments(sessionId: string, running: boolean) {
  const on = useFeatureSwitch('chatAttachments');
  const kept = useSyncExternalStore(subscribeChatDrafts, () => getChatFiles(sessionId));
  const items = on ? kept.items : [];
  const addFiles = (files: File[]) => attach(sessionId, files);
  const drop = useFileDrop(on && running, addFiles);
  const onPaste = (event: ClipboardEvent) => {
    const files = Array.from(event.clipboardData.files);
    if (!on || !files.length) return;
    // Copied text often comes with a picture of itself (a table, a document): the text is what is wanted.
    if (event.clipboardData.getData('text/plain') && !files.some(pathOf)) return;
    event.preventDefault();
    addFiles(files);
  };
  return {
    on,
    items,
    error: on ? kept.error : '',
    paths: items.flatMap((item) => item.path ?? []),
    saving: items.some((item) => !item.path),
    addFiles,
    remove: (id: string) => setChatFiles(sessionId, { ...kept, items: kept.items.filter((item) => item.id !== id) }),
    clear: () => setChatFiles(sessionId, { items: [], error: '' }),
    onPaste,
    drop,
  };
}
