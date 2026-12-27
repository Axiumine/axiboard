// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { useCallback, useMemo, useState } from 'react';

import { canEdit, editPhotos } from '@/photos/editing';
import { MAX_ATTACHMENTS, pickAttachments, TOO_LARGE, uploadAttachment, type AttachmentSource, type PendingAttachment } from '@/sessions/attachments';
import { getDraft, updateDraftAttachments as update, useDraft, type AttachmentItem } from '@/sessions/drafts';
import { ON_COMPUTER } from '@/shell/words';

export type { AttachmentItem };

// Kept with the session's draft (src/sessions/drafts.ts), while the app is
// alive: switching between Chat and Terminal, or leaving the session and
// coming back, keeps what is attached.

function patch(sessionId: string, id: string, values: Partial<AttachmentItem>) {
  update(sessionId, (items) => items.map((item) => (item.id === id ? { ...item, ...values } : item)));
}

// Uploads go one at a time (each holds its file in memory as text).
let queue: Promise<void> = Promise.resolve();
let nextId = 1;

function upload(sessionId: string, item: AttachmentItem) {
  patch(sessionId, item.id, { state: 'uploading', error: undefined });
  queue = queue.then(async () => {
    // Removed while it waited.
    if (!getDraft(sessionId).attachments.some((it) => it.id === item.id)) return;
    try {
      const path = await uploadAttachment(sessionId, item);
      patch(sessionId, item.id, { state: 'done', path });
    } catch (err: any) {
      const error = err?.message || 'Could not upload';
      patch(sessionId, item.id, { state: 'failed', error, retryable: error !== TOO_LARGE });
    }
  });
}

/** Puts files with a session's draft, as many as there is room for; they upload right away. */
function attach(sessionId: string, files: PendingAttachment[]) {
  const room = MAX_ATTACHMENTS - getDraft(sessionId).attachments.length;
  const added: AttachmentItem[] = files.slice(0, Math.max(0, room)).map((file) => ({ ...file, id: `a${nextId++}`, state: 'uploading' }));
  update(sessionId, (current) => [...current, ...added]);
  for (const item of added) upload(sessionId, item);
}

/**
 * The attachments of a session's composer: pick them (they upload to the
 * computer right away), retry or remove them, and the paths to send.
 */
export function useAttachments(sessionId: string) {
  const items = useDraft(sessionId).attachments;
  const [picking, setPicking] = useState(false);

  /**
   * Pick photos or files; they upload right away. On a phone photos stop in the
   * editor first, to be cropped and drawn on; closed there, they are left out.
   * Throws an error to show (a refused permission).
   */
  const add = useCallback(
    async (source: AttachmentSource) => {
      const room = MAX_ATTACHMENTS - getDraft(sessionId).attachments.length;
      if (room <= 0) return;
      setPicking(true);
      try {
        const picked = await pickAttachments(source, room);
        const files = ON_COMPUTER || source === 'file' ? picked : await editPhotos(picked, { fresh: true });
        if (files) attach(sessionId, files);
      } finally {
        setPicking(false);
      }
    },
    [sessionId],
  );

  /** Files dropped on the session or pasted in it (a computer's): as many as there is room for. */
  const addGiven = useCallback((files: PendingAttachment[]) => attach(sessionId, files), [sessionId]);

  const retry = useCallback(
    (id: string) => {
      const item = getDraft(sessionId).attachments.find((it) => it.id === id);
      if (item && item.state === 'failed' && item.retryable !== false) upload(sessionId, item);
    },
    [sessionId],
  );

  /** Crop a picture attached already, or draw on it: the new one takes its place, and uploads. */
  const edit = useCallback(
    async (id: string) => {
      const item = getDraft(sessionId).attachments.find((it) => it.id === id);
      if (!item || !canEdit(item)) return;
      const [edited] = (await editPhotos([{ uri: item.uri, name: item.name, mimeType: item.mimeType, size: item.size }], { fresh: false })) ?? [];
      if (!edited || edited.uri === item.uri) return;
      // With an id of its own: an upload of the old one still on its way is not taken for this one's.
      const next: AttachmentItem = { ...edited, id: `a${nextId++}`, state: 'uploading' };
      update(sessionId, (current) => current.map((it) => (it.id === id ? next : it)));
      if (getDraft(sessionId).attachments.some((it) => it.id === next.id)) upload(sessionId, next);
    },
    [sessionId],
  );

  // The file stays on the computer, which removes it after a week.
  const remove = useCallback((id: string) => update(sessionId, (current) => current.filter((item) => item.id !== id)), [sessionId]);

  const clear = useCallback(() => update(sessionId, () => []), [sessionId]);

  return useMemo(
    () => ({
      items,
      add,
      addGiven,
      retry,
      edit,
      remove,
      clear,
      picking,
      full: items.length >= MAX_ATTACHMENTS,
      uploading: items.some((item) => item.state === 'uploading'),
      failed: items.some((item) => item.state === 'failed'),
      /** Paths on the computer of what is uploaded, in order. */
      paths: items.flatMap((item) => (item.state === 'done' && item.path ? [item.path] : [])),
    }),
    [items, add, addGiven, retry, edit, remove, clear, picking],
  );
}

export type Attachments = ReturnType<typeof useAttachments>;
