// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// How the tab reaches a session's conversation and the session a review started. They are the app's own (open-session.ts: the message
// viewer, the terminal manager, the list's picks), which import most of the app and so the project page back: the page hands them
// over when it installs (install.ts), and the tab calls them from here, a module that imports nothing.
export interface Openers {
  conversation: (sessionId: string, title: string) => void;
  started: (sessionId: string) => void;
}

let current: Openers | null = null;

export function setOpeners(next: Openers | null): void {
  current = next;
}

/** The transcript of a session in the message viewer; `title` names it when the app does not know the session. */
export function openConversation(sessionId: string, title: string): void {
  current?.conversation(sessionId, title);
}

/** The session a review started, shown as a picked one is. */
export function openStartedSession(sessionId: string): void {
  current?.started(sessionId);
}
