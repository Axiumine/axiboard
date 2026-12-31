// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The questions that write a proposal for an agent, as the menus and the buttons open them. A leaf with no import, so
// that a session's menu and the Plan tab can call it: the dialog puts itself here when the window starts (install.tsx).

export type LearnRequest =
  /** Memories and skills, or one skill, from a session; what is left out is picked in the dialog. */
  { mode: 'session'; sessionId?: string; profileId?: string; what?: 'session' | 'skill' } | { mode: 'describe' } | { mode: 'project'; projectId?: string } | { mode: 'tidy'; profileId: string } | { mode: 'lessons'; projectId: string; phaseId: string; phaseTitle: string };

type Opener = (request: LearnRequest) => void;

let opener: Opener | null = null;

export function setLearnDialogOpener(open: Opener): void {
  opener = open;
}

/** Whether this window has the dialog: where it has not, no menu offers it. */
export const canLearn = (): boolean => opener !== null;

export function openLearnDialog(request: LearnRequest): void {
  opener?.(request);
}
