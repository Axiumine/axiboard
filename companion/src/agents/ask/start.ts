// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Starts the session of the agent that was asked, as the desktop's ask-launch.ts and start-checks.ts do: the computer
// composes the first message, the start is checked, and the session is launched with what was composed, unchanged.

import { confirmStart } from '@/agents/actions/start-check';
import { askAgents } from '@/agents/api';
import { request } from '@/store/connection';
import { AGENT_CLIS, type AgentCli } from '@axiboard/shared/agent-profile';
import { askSessionName } from '@axiboard/shared/agents-ask-model';
import type { AgentAskReady, AgentAskRequest } from '@axiboard/shared/remote/dto-agents-ask';
import type { AskPlace } from './reads';

/** The computer copies the conversation, checks the CLI and starts it: longer than a read takes. */
const LAUNCH_TIMEOUT_MS = 120_000;

/** Whether the session may start, told as every start of an agent is (agents/actions/start-check). */
async function mayStart(ready: AgentAskReady, profileId: string, place: AskPlace): Promise<boolean> {
  const defaults = await request<Record<string, unknown> | null>('get-effective-settings', [place.projectPath]);
  const account = defaults?.claudeConfigDir;
  const cli: AgentCli = AGENT_CLIS.find((one) => one === ready.options.runtime) ?? 'claude';
  const asked = { profileId, projectId: place.projectId, projectPath: place.projectPath, cli, readOnly: ready.options.agentReadOnly === true, ...(typeof account === 'string' && account ? { claudeConfigDir: account } : {}) };
  return confirmStart(await request('check-agent-start', [asked], { timeoutMs: LAUNCH_TIMEOUT_MS }), profileId);
}

/** The new session's id; null when the user did not go on. */
export async function startAsk(ask: AgentAskRequest, place: AskPlace): Promise<string | null> {
  const ready = await askAgents('prepare-agent-ask', [ask], { timeoutMs: LAUNCH_TIMEOUT_MS });
  if (!(await mayStart(ready, ask.profileId, place))) return null;
  const name = askSessionName(ready.options.initialPrompt);
  // A question works where the session asked from works: a new worktree would not have its uncommitted changes.
  const options = { ...ready.options, worktree: false, ...(name ? { sessionName: name } : {}) };
  const target = { projectPath: place.projectPath, ...(place.projectId ? { projectId: place.projectId } : {}), ...(place.trackId ? { trackId: place.trackId } : {}) };
  const result = await request<{ sessionId?: string; error?: string }>('launch-session', [{ mode: 'new', ...target, options }], { timeoutMs: LAUNCH_TIMEOUT_MS });
  if (result.error || !result.sessionId) throw new Error(result.error || 'Could not start the session');
  return result.sessionId;
}
