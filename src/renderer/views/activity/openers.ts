// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// How the tab reaches a session's conversation and the session a review started. They are the app's own (open-session.ts: the message
// viewer, the terminal manager, the list's picks), which import most of the app and so the project page back: the page hands them
// over when it installs (install.ts), and the tab calls them from here, a module that imports nothing but types.
import type { PProject } from '../projects/types';
import type { WantedCall } from '../transcript/wanted-call';

export interface Openers {
  conversation: (sessionId: string, title: string, call?: WantedCall) => void;
  started: (sessionId: string) => void;
  schedule: (project: PProject) => void;
}

let current: Openers | null = null;

export function setOpeners(next: Openers | null): void {
  current = next;
}

/** The transcript of a session in the message viewer, at one of its calls when it is named; `title` is for a session the app does not know. */
export function openConversation(sessionId: string, title: string, call?: WantedCall): void {
  current?.conversation(sessionId, title, call);
}

/** The session a review started, shown as a picked one is. */
export function openStartedSession(sessionId: string): void {
  current?.started(sessionId);
}

/** The dialog of a new scheduled task, filled in for a review of the project. */
export function scheduleReview(project: PProject): void {
  current?.schedule(project);
}
