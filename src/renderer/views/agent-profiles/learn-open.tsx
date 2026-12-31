// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Opens the learn dialog: the agents are read first. One dialog at a time.
import { textIn } from '../../../common/unknown-values';
import { alertOnTarget } from '../../ui/overlay-target';
import { openInBody } from '../dialogs/open-in-body';
import { setLearnDialogOpener, type LearnRequest } from './learn-dialog';
import { LearnDialog } from './LearnDialog';

let closeOpen: (() => void) | null = null;

async function open(request: LearnRequest, openPage: ((id: string, tab: string) => void) | null): Promise<void> {
  const agents = (await window.api.getAgentProfiles()).filter((agent) => agent.status === 'active');
  closeOpen?.();
  openInBody(
    (close) => {
      closeOpen = close;
      return <LearnDialog request={request} agents={agents} openPage={openPage} onClose={close} />;
    },
    { holdsFocus: true },
  );
}

/** `openPage` is how this window shows an agent's page; a window with no Agents tab gives none. */
export function installLearn(openPage: ((id: string, tab: string) => void) | null): void {
  setLearnDialogOpener((request) => {
    open(request, openPage).catch((error: unknown) => alertOnTarget(textIn(error)));
  });
}
