// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Opens the Ask dialog: the agents are read, and what was not said of where the question comes from is taken from where
// the user is.
import { currentPlace } from '../../app/nav/current-place';
import { projectOf } from '../../app/shortcuts/new-here';
import { app } from '../../app/shell/state';
import { alertOnTarget } from '../../ui/overlay-target';
import { openInBody } from '../dialogs/open-in-body';
import { experiencedFirst, readExperience } from '../checks/experience';
import { whyNotStartable } from './agent-actions';
import { readStartableAgents } from './agent-start';
import { agentsData } from './agents-view-state';
import type { AskDialogRequest } from './ask-dialog';
import { AskDialog } from './AskDialog';

/** The dialog on screen: a second Ask takes its place. */
let closeOpen: (() => void) | null = null;
/** The requests so far: an older one whose agents are read late opens nothing. */
let asked = 0;

/** The project that holds a file, in its own folder or an attached one: the one of the longest path. */
function projectHolding(file: string): string | undefined {
  const folders = app.cachedProjectTree.projects.flatMap((project) => [project.root, ...(project.folders ?? []).map((folder) => folder.path)].map((path) => ({ id: project.id, path })));
  const holding = folders.filter(({ path }) => path && (file.startsWith(`${path}/`) || file.startsWith(`${path}\\`)));
  return holding.reduce<(typeof holding)[number] | undefined>((best, one) => (best && best.path.length >= one.path.length ? best : one), undefined)?.id;
}

/**
 * The session or the project the user is in, when the request names neither. A question about a file is of the project
 * that holds it: the session in front counts only when it is of that project.
 */
function placed(request: AskDialogRequest): AskDialogRequest {
  if (request.fromSessionId || request.projectId) return request;
  const place = currentPlace();
  const held = request.filePath ? projectHolding(request.filePath) : undefined;
  const here = projectOf(place)?.id;
  if (place?.kind === 'session' && isOfSession(held, here)) return { ...request, fromSessionId: place.session.sessionId };
  return inProject(request, held ?? here);
}

const isOfSession = (held: string | undefined, here: string | undefined): boolean => !held || held === here;
const inProject = (request: AskDialogRequest, projectId: string | undefined): AskDialogRequest => (projectId ? { ...request, projectId } : request);

export async function openAsk(request: AskDialogRequest): Promise<void> {
  const full = placed(request);
  asked += 1;
  const mine = asked;
  const [startable, experience] = await Promise.all([readStartableAgents(), readExperience(full.fromSessionId)]);
  const agents = experiencedFirst(startable, experience);
  if (mine !== asked) return;
  // The agent asked for is not swapped for another one without a word.
  const wanted = agentsData.get().rows.find((row) => row.id === full.profileId);
  const reason = wanted ? whyNotStartable(wanted) : '';
  if (reason) {
    alertOnTarget(reason);
    return;
  }
  if (!agents.length) {
    alertOnTarget('No agent can start a session yet. Create or approve one in the Agents tab.');
    return;
  }
  closeOpen?.();
  openInBody(
    (close) => {
      closeOpen = close;
      return <AskDialog agents={agents} experience={experience} request={full} onClose={close} />;
    },
    { holdsFocus: true },
  );
}
