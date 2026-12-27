// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The Sessions tab's chat view: on or off, following the session in focus, and the chat host it loads.
import { el } from '../../app/shell/state';

/** What the chat view hosts (views/chat/chat-host.tsx). */
export interface ChatHostHandle {
  setSession: (sessionId: string | null) => void;
  dispose: () => void;
}

/**
 * Where the chat host comes from: islands/index.tsx sets `load` to a dynamic import of
 * views/chat/chat-host, so the chat's code is its own chunk, loaded the first time Chat
 * shows, and this module (which the golden harness bundles) does not reach it.
 */
export const chatHostSource: { load: (() => Promise<{ mountChatHost: (el: HTMLElement) => ChatHostHandle }>) | null } = { load: null };
let chatHost: ChatHostHandle | null = null;
let chatHostLoading = false;
let chatSessionId: string | null = null;

/** #terminal-area: a page may have none. */
const terminalArea = (): HTMLElement | null => el('terminalArea');

/** The terminal area shows the chat now. */
export const chatShown = (): boolean => !!terminalArea()?.classList.contains('sessions-chat');

/** Loads the chat's chunk into #chat-view, when the page has one. */
function loadChatHost(load: NonNullable<typeof chatHostSource.load>): void {
  const container = document.getElementById('chat-view');
  if (!container) return;
  chatHostLoading = true;
  void load()
    .then(({ mountChatHost }) => {
      chatHost = mountChatHost(container);
      chatHost.setSession(chatSessionId);
    })
    .catch((error: unknown) => {
      console.error('The chat view did not load', error);
    })
    .finally(() => {
      chatHostLoading = false;
    });
}

/**
 * The chat on or off, following the session in focus. On: #terminal-area gets
 * `sessions-chat` (the terminals and the grid hide, #chat-view shows) and the
 * host shows that session's chat; off: the terminals show again (refitted) and
 * the host is left without a session, so it reads nothing.
 */
export function syncChatView(active: boolean, sessionId: string | null): void {
  const area = terminalArea();
  const wasActive = chatShown();
  if (area) area.classList.toggle('sessions-chat', active);
  chatSessionId = active ? sessionId : null;
  if (chatHost) chatHost.setSession(chatSessionId);
  else if (active && !chatHostLoading && chatHostSource.load) loadChatHost(chatHostSource.load);
  // The terminals were hidden: they are measured again once they are back.
  if (wasActive && !active) requestAnimationFrame(() => window.dispatchEvent(new Event('resize')));
}
