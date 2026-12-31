// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Ask an agent in this window: the dialog behind openAskDialog, the button of the session's header and, on the page of
// an agent, its Ask.
import { mountIsland } from '../../app/mount';
import { byIdInPage } from '../sidebar/page-lookups';
import { PICONS } from '../../ui/icons';
import { registerAgentAction } from './agent-actions';
import { openAskDialog, setAskDialogOpener } from './ask-dialog';
import { openAsk } from './ask-open';
import { AskHeader } from './AskHeader';

export function installAsk(): void {
  setAskDialogOpener(openAsk);
  registerAgentAction({ id: 'ask', label: 'Ask', icon: PICONS.messages(13), order: 10, run: (agent) => void openAskDialog({ profileId: agent.id }) });
  const header = byIdInPage('terminal-header-ask');
  if (header) mountIsland(header, <AskHeader />, { sync: true });
}
