// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Ask an agent, as the menus, the buttons and the commands open it. A leaf with no import, so that a terminal, the
// editor and the chat can call it: the dialog puts itself here when the window starts (ask-install.tsx).

export interface AskDialogRequest {
  profileId?: string;
  actionId?: string;
  /** The text that was selected; the dialog shows it with its secrets masked. */
  selection?: string;
  fromSessionId?: string;
  projectId?: string;
  /** The file the selection is of: its project is where the question is asked. */
  filePath?: string;
  /** The question the dialog starts with. */
  question?: string;
}

type Opener = (request: AskDialogRequest) => Promise<void>;

let opener: Opener | null = null;

export function setAskDialogOpener(open: Opener | null): void {
  opener = open;
}

/** Whether this window can ask an agent: where it cannot, no menu offers it. */
export const canAsk = (): boolean => opener !== null;

export function openAskDialog(request: AskDialogRequest = {}): Promise<void> {
  return opener ? opener(request) : Promise.resolve();
}
