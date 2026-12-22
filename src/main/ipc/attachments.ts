// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Files a session is given: a paired phone sends them (main.ts's method map),
// and the desktop's Chat saves here the ones that have no file of their own (a
// pasted screenshot). Both go to the one store, so the limits and the cleanup
// are the same.

import { MAX_ATTACHMENT_BYTES, TOO_LARGE } from '../../../shared/src/attachment-paste';
import { createAttachments } from '../remote-attachments';
import type { IpcMainLike } from './handler-types';

export function register(ipcMain: IpcMainLike, dir: string): ReturnType<typeof createAttachments> {
  const attachments = createAttachments({ dir });
  ipcMain.handle('save-pasted-attachment', (_event: unknown, sessionId: unknown, name: unknown, data: unknown) => {
    // The window says what it sends; anything that is not bytes is as good as nothing.
    const bytes = data instanceof Uint8Array ? Buffer.from(data) : null;
    if (bytes && bytes.length > MAX_ATTACHMENT_BYTES) return { ok: false, error: TOO_LARGE };
    return attachments.save(sessionId, name, bytes);
  });
  return attachments;
}
