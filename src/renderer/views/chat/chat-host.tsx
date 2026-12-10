// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The chat of the session in focus, hosted in #chat-view (Containers.tsx) while a project's
// Sessions tab is in Chat mode (views/sessions-tab/sessions-tab.ts). sessions-tab.ts loads this
// module the first time Chat shows, mounts it on #chat-view and calls setSession whenever the
// session in focus changes (with null while the chat is not on screen, so ChatPanel reads nothing).
import { mountIsland, unmountIsland } from '../../app/mount';
import { sessionsBarProject, showProjectTerminal } from '../sessions-tab/sessions-tab';
import { ChatPanel } from './ChatPanel';

export interface ChatHost {
  /** The session whose chat shows (null: none, the chat is not on screen). */
  setSession(sessionId: string | null): void;
  /** Take the chat down from `el`. */
  dispose(): void;
}

export function mountChatHost(el: HTMLElement): ChatHost {
  let current: string | null = null;
  let disposed = false;

  // "Open terminal": the project's tab goes to Terminal, on the session the chat shows.
  const openTerminal = (): void => {
    const project = sessionsBarProject();
    if (project) showProjectTerminal(project, current);
  };

  const render = (): void => {
    if (disposed) return;
    mountIsland(el, <ChatPanel sessionId={current} onOpenTerminal={openTerminal} />);
  };

  render();
  return {
    setSession(sessionId) {
      if (sessionId === current) return;
      current = sessionId;
      render();
    },
    dispose() {
      disposed = true;
      unmountIsland(el);
    },
  };
}
