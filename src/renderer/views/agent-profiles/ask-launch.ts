// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Starts the session of the agent that was asked: in the folder of the session it was asked from, beside it in a split
// or in its place, as Continue in… does; from elsewhere in the project's folder.
import { AGENT_CLIS, type AgentCli } from '../../../../shared/src/agent-profile';
import type { AgentAskReady } from '../../../common/ipc/agents-api';
import { launchNewSession } from '../../app/shell/open-session';
import { app } from '../../app/shell/state';
import { projectWindow, sessionWindow } from '../../app/shell/window-mode';
import { resolveDefaultSessionOptions } from '../dialogs/session-launch';
import { defaultSplitPlace, splitSourceSession, splitTargetFor } from '../split/session-split';
import { tileState } from '../tiles/tile-state';
import { claudeAccountIn, startWithChecks } from './start-checks';

export interface AskPlace {
  projectPath: string;
  projectId: string | null;
  trackId?: string | null;
}

/** Where the agent's session starts; null when there is no session and no project to start it in. */
export function askPlace(fromSessionId: string | null, projectId: string | null): AskPlace | null {
  const from = fromSessionId ? splitSourceSession(fromSessionId) : null;
  if (from) {
    const target = splitTargetFor(from);
    return { ...target, projectId: target.projectId ?? null };
  }
  const project = app.cachedProjectTree.projects.find((one) => one.id === projectId);
  return project ? { projectPath: project.defaultCwd || project.root, projectId: project.id } : null;
}

/** Only the main window has the splits, and only a session it knows can have one beside it. */
export const canAskInSplit = (fromSessionId: string | null): boolean => !projectWindow() && !sessionWindow() && !!fromSessionId && !!splitSourceSession(fromSessionId);

/** A question works where the session asked from works: a new worktree would not have its uncommitted changes. */
const WITHOUT = new Set(['worktree', 'worktreeName']);

export interface AskStart {
  profileId: string;
  ready: AgentAskReady;
  place: AskPlace;
  /** The session to open it beside; null to open it in place of the one on screen. */
  beside: string | null;
}

async function start({ ready, place, beside }: AskStart, defaults: Record<string, unknown>): Promise<void> {
  const name = nameOf(ready.options.initialPrompt);
  const options = { ...Object.fromEntries(Object.entries(defaults).filter(([key]) => !WITHOUT.has(key))), ...ready.options, ...(name && { sessionName: name }) };
  if (!beside) {
    await launchNewSession(place, options);
    return;
  }
  const newId = await launchNewSession(place, options, { focus: false });
  if (newId) defaultSplitPlace(beside, { direction: 'auto', scope: tileState.scope })(newId);
}

/** The longest name given to a session. */
const NAMED = 60;

/** The first line of the question, as main masked it in the first message: the name of the session. */
function nameOf(prompt: unknown): string {
  const line =
    typeof prompt === 'string'
      ? prompt
          .split('\n', 1)
          .join('')
          .replace(/^Question: /, '')
          .trim()
      : '';
  return line.length > NAMED ? `${line.slice(0, NAMED - 1).trimEnd()}…` : line;
}

/** Checked first, as every start of an agent is; whether it was started. */
export async function startAsk(asked: AskStart): Promise<boolean> {
  const { profileId, ready, place } = asked;
  const defaults = await resolveDefaultSessionOptions({ projectPath: place.projectPath });
  const cli: AgentCli = AGENT_CLIS.find((one) => one === ready.options.runtime) ?? 'claude';
  const request = { profileId, projectId: place.projectId, projectPath: place.projectPath, cli, ...claudeAccountIn(defaults), readOnly: ready.options.agentReadOnly === true };
  return startWithChecks(request, () => start(asked, defaults));
}
