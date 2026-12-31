// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Insert of the Commands palette in Chat mode: the pick goes into the box the
// user sees, not into the session's terminal, which is hidden behind the chat.
// Its draft is the main window's: the palette in a window of its own asks
// through the main process (app/chat-insert-relay.ts).
import { applyToDraft } from '../../../../shared/src/command-catalog-model';
import { getChatDraft, setChatDraft } from './chat-drafts';
import { wantChatFocus } from './chat-focus';

/** A command takes the place of one already leading the draft; any other text goes after it, on a line of its own; what is dictated, on the same line. */
export type ChatInsertKind = 'command' | 'text' | 'said';

/**
 * Whether a session not on screen is shown as a Chat, and how to show it. islands/index.tsx
 * fills them in; a window without the Chat never is.
 */
export const chatModeSource: { holds: (sessionId: string) => boolean; show: (sessionId: string) => void } = { holds: () => false, show: () => {} };

/** Not behind the project's Cards (sessions-cards), the Overview or a viewer (the area is hidden). */
function chatFieldOnScreen(sessionId: string): HTMLTextAreaElement | null {
  const panel = [...document.querySelectorAll<HTMLElement>('.chat-panel')].find((el) => el.dataset.sessionId === sessionId);
  const area = panel?.closest<HTMLElement>('#terminal-area.sessions-chat:not(.sessions-cards)');
  return panel && area && area.style.display !== 'none' ? panel.querySelector<HTMLTextAreaElement>('.chat-field') : null;
}

const appended = (draft: string, text: string, between: string): string => (draft.trim() ? `${draft.trimEnd()}${between}${text}` : text);

function write(sessionId: string, text: string, kind: ChatInsertKind): void {
  const draft = getChatDraft(sessionId);
  const between = kind === 'said' ? ' ' : '\n';
  setChatDraft(sessionId, kind === 'command' ? applyToDraft(draft, text) : appended(draft, text, between));
}

/** Whether this window shows the session as a Chat, on screen or not. */
export const holdsChat = (sessionId: string): boolean => !!chatFieldOnScreen(sessionId) || chatModeSource.holds(sessionId);

/** The focus in the session's Chat, now or when its box is first drawn. */
export function focusChatField(sessionId: string): void {
  const field = chatFieldOnScreen(sessionId);
  if (field) field.focus();
  else wantChatFocus(sessionId);
}

/** Puts `text` in the session's Chat and the focus there; false when that Chat is not on screen. */
export function insertIntoChat(sessionId: string, text: string, kind: ChatInsertKind): boolean {
  const field = chatFieldOnScreen(sessionId);
  if (!field) return false;
  write(sessionId, text, kind);
  field.focus();
  return true;
}

/** What is dictated goes on after the draft: the user may be somewhere else by now, and stays there. */
function follow(sessionId: string, text: string): boolean {
  if (!chatFieldOnScreen(sessionId) && !chatModeSource.holds(sessionId)) return false;
  write(sessionId, text, 'said');
  return true;
}

/** The same asked from a window of its own: a session shown as a Chat is brought on screen first. */
export function insertFromElsewhere(sessionId: string, text: string, kind: ChatInsertKind): boolean {
  if (kind === 'said') return follow(sessionId, text);
  if (insertIntoChat(sessionId, text, kind)) return true;
  if (!chatModeSource.holds(sessionId)) return false;
  chatModeSource.show(sessionId);
  if (insertIntoChat(sessionId, text, kind)) return true;
  write(sessionId, text, kind);
  wantChatFocus(sessionId);
  return true;
}
