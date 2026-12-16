// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { FileDrop } from '@/shell/FileDrop';
import { useCapability, useConnection } from '@/store/connection';
import { useAttachments } from './useAttachments';

/** On a computer: files dropped over a session, or pasted in it, go with the next message. */
export function AttachDrop({ sessionId }: { sessionId: string }) {
  const { addGiven } = useAttachments(sessionId);
  const canAttach = useCapability('save-session-attachment');
  const computer = useConnection((s) => s.desktop?.name) || 'the computer';
  return canAttach ? <FileDrop label={`Attach to the session on ${computer}`} onFiles={addGiven} paste /> : null;
}
