// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Insert of the Commands palette in Chat mode: the pick goes into the box the
// user sees, not into the session's terminal, which is hidden behind the chat.
// Its draft is the main window's: the palette in a window of its own asks
// through the main process (app/chat-insert-relay.ts).
import { applyToDraft } from '../../../../shared/src/command-catalog-model';
import { getChatDraft, setChatDraft } from './chat-drafts';

/** A command takes the place of one already leading the draft; any other text goes after it. */
export type ChatInsertKind = 'command' | 'text';

/** Whether a session is in Chat mode here. islands/index.tsx says how to tell; a window without the Chat never is. */
export const chatModeSource: { holds: (sessionId: string) => boolean } = { holds: () => false };

function focusChatField(sessionId: string): void {
  const panel = [...document.querySelectorAll<HTMLElement>('.chat-panel')].find((el) => el.dataset.sessionId === sessionId);
  panel?.querySelector<HTMLTextAreaElement>('.chat-field')?.focus();
}

const appended = (draft: string, text: string): string => (draft.trim() ? `${draft.trimEnd()}\n${text}` : text);

/** Puts `text` in the session's Chat and the focus there; false when the session is not in Chat mode. */
export function insertIntoChat(sessionId: string, text: string, kind: ChatInsertKind): boolean {
  if (!chatModeSource.holds(sessionId)) return false;
  const draft = getChatDraft(sessionId);
  setChatDraft(sessionId, kind === 'command' ? applyToDraft(draft, text) : appended(draft, text));
  focusChatField(sessionId);
  return true;
}
