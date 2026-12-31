// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Opens the Ask dialog: the agents are read, and what was not said of where the question comes from is taken from where
// the user is.
import { currentPlace } from '../../app/nav/current-place';
import { projectOf } from '../../app/shortcuts/new-here';
import { alertOnTarget } from '../../ui/overlay-target';
import { openInBody } from '../dialogs/open-in-body';
import { experiencedFirst, readExperience } from '../checks/experience';
import { readStartableAgents } from './agent-start';
import type { AskDialogRequest } from './ask-dialog';
import { AskDialog } from './AskDialog';

/** The dialog on screen: a second Ask takes its place. */
let closeOpen: (() => void) | null = null;
/** The requests so far: an older one whose agents are read late opens nothing. */
let asked = 0;

/** The session or the project the user is in, when the request names neither. */
function placed(request: AskDialogRequest): AskDialogRequest {
  if (request.fromSessionId || request.projectId) return request;
  const place = currentPlace();
  if (place?.kind === 'session') return { ...request, fromSessionId: place.session.sessionId };
  const projectId = projectOf(place)?.id;
  return projectId ? { ...request, projectId } : request;
}

export async function openAsk(request: AskDialogRequest): Promise<void> {
  const full = placed(request);
  asked += 1;
  const mine = asked;
  const [startable, experience] = await Promise.all([readStartableAgents(), readExperience(full.fromSessionId)]);
  const agents = experiencedFirst(startable, experience);
  if (mine !== asked) return;
  if (!agents.length) {
    alertOnTarget('No agent can start a session yet. Create or approve one in the Agents tab.');
    return;
  }
  closeOpen?.();
  openInBody((close) => {
    closeOpen = close;
    return <AskDialog agents={agents} experience={experience} request={full} onClose={close} />;
  });
}
