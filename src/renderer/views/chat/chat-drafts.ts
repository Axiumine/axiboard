// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The text typed in each session's Chat and not sent yet, kept in memory while the window lives. It used to be the
// composer's own state, so it was lost whenever the Chat view went away (another tab of the project, a shell in front, the
// chat turned off) or another session was shown. It goes when the text is sent, moves with a session that gets its real id, and
// is dropped when the session is closed for good (app/shell/ipc.ts, running.ts).

const drafts = new Map<string, string>();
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

/** A session got another id (its real one, or a fork's): its draft goes with it, unless the new id has one of its own. */
export function rekeyChatDraft(oldId: string, newId: string): void {
  const text = drafts.get(oldId);
  if (text === undefined || oldId === newId) return;
  drafts.delete(oldId);
  if (!drafts.has(newId)) drafts.set(newId, text);
  changed();
}

/** The session is closed for good: its draft is not wanted any more. */
export function dropChatDraft(sessionId: string): void {
  if (drafts.delete(sessionId)) changed();
}

/** Calls `listener` when any draft changes (for useSyncExternalStore); returns the function that stops it. */
export function subscribeChatDrafts(listener: () => void): () => void {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
}
