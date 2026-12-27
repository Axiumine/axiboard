// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The text typed in each session's Chat and not sent yet, and the files attached to it, kept in memory while the window lives. It used to be the
// composer's own state, so it was lost whenever the Chat view went away (another tab of the project, a shell in front, the
// chat turned off) or another session was shown. It goes when the text is sent, moves with a session that gets its real id, and
// is dropped when the session is closed for good (app/shell/ipc.ts, running.ts).

/** A file attached to the message being written; with no `path` it is still being saved. */
export type ChatAttachment = { id: string; name: string; path?: string; preview?: string };
/** A session's attachments, and what went wrong with the last one. */
export type ChatFiles = { items: readonly ChatAttachment[]; error: string };

const NO_FILES: ChatFiles = { items: [], error: '' };

const drafts = new Map<string, string>();
const files = new Map<string, ChatFiles>();
const listeners = new Set<() => void>();

const changed = (): void => {
  for (const listener of [...listeners]) listener();
};

/** What is typed in the session's Chat; an empty text when nothing is. */
export function getChatDraft(sessionId: string): string {
  return drafts.get(sessionId) ?? '';
}

/** Keeps the text typed in the session's Chat; an empty text forgets it. */
export function setChatDraft(sessionId: string, text: string): void {
  if (text) drafts.set(sessionId, text);
  else drafts.delete(sessionId);
  changed();
}

export function getChatFiles(sessionId: string): ChatFiles {
  return files.get(sessionId) ?? NO_FILES;
}

/** Keeps a session's attachments; the pictures of the ones that left are let go. */
export function setChatFiles(sessionId: string, next: ChatFiles): void {
  const kept = new Set(next.items.map((item) => item.id));
  for (const { id, preview } of getChatFiles(sessionId).items) {
    if (preview && !kept.has(id)) URL.revokeObjectURL(preview);
  }
  if (next.items.length || next.error) files.set(sessionId, next);
  else files.delete(sessionId);
  changed();
}

/** A save ended: the attachment gets its path, or goes and leaves the reason. Nothing if it was removed meanwhile. */
export function settleChatAttachment(id: string, result: { path: string } | { error: string }): void {
  // Looked for in every session: the one it was attached to may have taken another id while it was saving.
  for (const [sessionId, { items, error }] of files) {
    const found = items.find((item) => item.id === id);
    if (!found) continue;
    if ('path' in result) setChatFiles(sessionId, { items: items.map((item) => (item === found ? { ...item, path: result.path } : item)), error });
    else setChatFiles(sessionId, { items: items.filter((item) => item !== found), error: `${found.name}: ${result.error}` });
    return;
  }
}

/** Moves a session's entry to its new id, unless the new id has one of its own. */
function move<T>(map: Map<string, T>, oldId: string, newId: string): boolean {
  const value = map.get(oldId);
  if (value === undefined || oldId === newId) return false;
  map.delete(oldId);
  if (!map.has(newId)) map.set(newId, value);
  return true;
}

/** A session got another id (its real one, or a fork's): its draft goes with it, unless the new id has one of its own. */
export function rekeyChatDraft(oldId: string, newId: string): void {
  const movedText = move(drafts, oldId, newId);
  const movedFiles = move(files, oldId, newId);
  if (movedText || movedFiles) changed();
}

/** The session is closed for good: its draft is not wanted any more. */
export function dropChatDraft(sessionId: string): void {
  if (files.has(sessionId)) setChatFiles(sessionId, NO_FILES);
  if (drafts.delete(sessionId)) changed();
}

/** Calls `listener` when any draft changes (for useSyncExternalStore); returns the function that stops it. */
export function subscribeChatDrafts(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}
