// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Running an action, from its list, the Overview, the palette and its shortcut: the Ask dialog, or a new session of its
// agent with the prompt filled.
import { fillAgentPrompt, type AgentAction } from '../../../../shared/src/agent-knowledge';
import type { AgentCli } from '../../../../shared/src/agent-profile';
import { textIn } from '../../../common/unknown-values';
import { currentPlace } from '../../app/nav/current-place';
import { projectOf } from '../../app/shortcuts/new-here';
import { app, openSessions } from '../../app/shell/state';
import { showContextMenu } from '../../ui/context-menu';
import { alertOnTarget } from '../../ui/overlay-target';
import type { PProject } from '../projects/types';
import { startAgentSession, startProjects, targetOf, whyNotStartable } from './agent-actions';
import { agentsData } from './agents-view-state';
import { openAskDialog } from './ask-dialog';

/** The text selected now: the terminal in front's, else the page's (the Chat, an editor). */
export function currentSelection(): string {
  const terminal = openSessions.get(app.activeSessionId ?? '')?.terminal;
  return terminal?.getSelection() || window.getSelection()?.toString() || '';
}

async function branchOf(projectPath: string): Promise<string> {
  try {
    return (await window.api.getFolderGitStatus(projectPath))?.branch ?? '';
  } catch {
    return '';
  }
}

interface SessionRun {
  action: AgentAction;
  cli: AgentCli;
  project: PProject;
  selection: string;
}

async function startWith({ action, cli, project, selection }: SessionRun): Promise<void> {
  const target = targetOf(project);
  const branch = action.prompt.includes('{{branch}}') ? await branchOf(target.projectPath) : '';
  const initialPrompt = fillAgentPrompt(action.prompt, { selection, project: project.name, branch });
  await startAgentSession({ id: action.profileId, cli }, target, { initialPrompt });
}

const startOrTell = (run: SessionRun): void => {
  startWith(run).catch((error: unknown) => alertOnTarget(textIn(error)));
};

/** In the project the user is in; from elsewhere the only one, or the one picked from a menu. */
function inProject(run: Omit<SessionRun, 'project'>, anchor: Element | null): void {
  const here = projectOf(currentPlace());
  const projects = here ? [here] : startProjects();
  const [only] = projects;
  if (!only) alertOnTarget('Add a project first: a session starts in a project.');
  else if (projects.length === 1) startOrTell({ ...run, project: only });
  else {
    const rows = projects.map((project) => ({ label: project.name, onClick: () => startOrTell({ ...run, project }) }));
    showContextMenu([{ head: `${run.action.name}: in` }, ...rows], anchor ? { anchor } : { x: window.innerWidth / 2 - 90, y: window.innerHeight / 4 });
  }
}

/** The Ask dialog, told the session and the project the user is in. */
function ask(action: AgentAction, selection: string): void {
  const place = currentPlace();
  const projectId = projectOf(place)?.id;
  const from = place?.kind === 'session' ? { fromSessionId: place.session.sessionId } : {};
  void openAskDialog({ profileId: action.profileId, actionId: action.id, selection, ...from, ...(projectId ? { projectId } : {}) });
}

/** `selection` is what was selected when the action was asked for; `anchor` is where a menu of projects opens. */
export function runAgentAction(action: AgentAction, { selection = currentSelection(), anchor = null }: { selection?: string; anchor?: Element | null } = {}): void {
  const agent = agentsData.get().rows.find((row) => row.id === action.profileId);
  if (!agent) return;
  const reason = whyNotStartable(agent);
  if (reason) alertOnTarget(reason);
  else if (action.opens === 'ask') ask(action, selection);
  else if (action.prompt.includes('{{selection}}') && !selection.trim()) alertOnTarget(`Select some text first: “${action.name}” works on a selection.`);
  else inProject({ action, cli: agent.cli, selection }, anchor);
}
