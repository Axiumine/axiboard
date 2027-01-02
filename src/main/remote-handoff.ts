// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// "Continue in…" for a paired phone: what the window shows before it starts (plan-continuation), and the start
// (continue-session). The computer chooses the folder, the project and the first part of the prompt from the old session,
// writes the copy of its conversation and names it as the one continued: a phone says which session, with what CLI and
// options, and the instructions. And which sessions continue another one (get-handoffs), for "Open previous session".

import { DEFAULT_INSTRUCTIONS, composeContinuationPrompt } from '../common/handoff-prompt';
import type { HandoffPlan, Handoffs } from '../common/ipc/handoff-answers';
import type { SessionOrigin } from '../../shared/src/session-origin';
import { originOfClient } from './local-client';
import { allow, allowEvent } from './remote-api';
import { isLaunchRuntime } from './remote-launch-checks';
import { fields, isPlainObject, isString, type Check } from './remote-checks';
import type { LaunchResult, LaunchSpec, TrustedLaunch } from './remote-launch';

export interface ContinuationDeps {
  plan(sessionId: string): Promise<HandoffPlan | { error: string }>;
  write(sessionId: string): Promise<{ path: string } | { error: string }>;
  launch(spec: LaunchSpec, trusted: TrustedLaunch): Promise<LaunchResult>;
  links(): Handoffs;
}

interface Continuation {
  runtime: string;
  options: Record<string, unknown>;
  instructions: string;
}

const isId = isString(200);
const isCli: Check = (value) => value !== 'terminal' && isLaunchRuntime(value);
const isContinuation = fields({ runtime: isCli, options: isPlainObject, instructions: isString(4000) }, ['runtime', 'options', 'instructions']);

async function start(deps: ContinuationDeps, sessionId: string, { runtime, options, instructions }: Continuation, origin: SessionOrigin): Promise<LaunchResult> {
  const plan = await deps.plan(sessionId);
  if ('error' in plan) return plan;
  const written = await deps.write(sessionId);
  if ('error' in written) return written;
  // In the old session's folder: a new worktree would not have its uncommitted changes. Said outright, as an agent's
  // start takes the folder's defaults under these options.
  const own = { ...options, worktree: false, worktreeName: '' };
  // The agent of the old session goes on with it, unless the phone named one.
  const withItsAgent = plan.agentProfileId ? { agentProfileId: plan.agentProfileId, ...own } : own;
  return deps.launch(
    {
      mode: 'new',
      runtime,
      options: withItsAgent,
      projectPath: plan.projectPath,
      ...(plan.projectId ? { projectId: plan.projectId } : {}),
      ...(plan.trackId ? { trackId: plan.trackId } : {}),
      initialPrompt: composeContinuationPrompt(plan.head, instructions),
    },
    { continueFrom: sessionId, origin },
  );
}

allowEvent('handoffs-changed');

export function offerContinuation(deps: ContinuationDeps): void {
  allow('get-handoffs', [], { run: () => Object.fromEntries(Object.entries(deps.links()).map(([id, { from, title }]) => [id, { from, title }])) });
  allow('plan-continuation', [isId], {
    run: async (_client: unknown, sessionId: string) => {
      const plan = await deps.plan(sessionId);
      return 'error' in plan ? plan : { ...plan, instructions: DEFAULT_INSTRUCTIONS };
    },
  });
  allow('continue-session', [isId, isContinuation], { run: (client: unknown, sessionId: string, spec: Continuation) => start(deps, sessionId, spec, originOfClient(client)) });
}
