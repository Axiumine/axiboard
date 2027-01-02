// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// A session that has no conversation yet, started again from a paired device with what it was started with: one whose
// program ended before it wrote anything ('launch-session', mode resume: remote-launch.ts), and one that runs, which is
// stopped first. Its first prompt stays on this computer: a device is told where it ran, its CLI and its options.
import { fieldsFor } from '../../shared/src/session-config';
import type { SessionLaunchDto } from '../../shared/src/remote/dto-session-extras';
import type { LaunchAgain } from './app/session-launches';
import { originOfClient } from './local-client';
import { allow } from './remote-api';
import { isString } from './remote-checks';
import type { LaunchResult, LaunchSpec, TrustedLaunch } from './remote-launch';

export interface RestartDeps {
  launchKept: (sessionId: string) => LaunchAgain | null;
  isRunning: (sessionId: string) => boolean;
  /** The handler of stop-session. */
  stop: (sessionId: string) => Promise<{ ok?: boolean; error?: string } | null | undefined>;
  launch: (spec: LaunchSpec, trusted: TrustedLaunch) => Promise<LaunchResult>;
  wait?: (ms: number) => Promise<unknown>;
}

const isId = isString(200);
/** How long a stopped session is waited for before giving up: 20 times this. */
const STEP_MS = 500;
const STEPS = 20;
const pause = (ms: number): Promise<unknown> => new Promise((resolve) => setTimeout(resolve, ms));

/** The options its CLI reads, and no other: among the others are its first prompt and what it continues. */
function launchOf({ projectPath, options }: LaunchAgain): SessionLaunchDto {
  const runtime = typeof options?.['runtime'] === 'string' ? options['runtime'] : 'claude';
  const shown = fieldsFor(runtime).flatMap(({ key }): [string, unknown][] => (options && key in options ? [[key, options[key]]] : []));
  return { runtime, projectPath, options: Object.fromEntries<unknown>(shown) };
}

async function hasEnded({ isRunning, wait = pause }: RestartDeps, sessionId: string): Promise<boolean> {
  for (let tries = 0; tries < STEPS && isRunning(sessionId); tries++) await wait(STEP_MS);
  return !isRunning(sessionId);
}

async function restart(deps: RestartDeps, sessionId: string, origin: TrustedLaunch['origin']): Promise<LaunchResult> {
  // Read first: the end of a session that was stopped lets it go.
  const again = deps.launchKept(sessionId);
  if (!again) return { error: 'Axiboard no longer has what this session was started with. Start a new session.' };
  if (deps.isRunning(sessionId)) {
    const stopped = await deps.stop(sessionId);
    if (!stopped?.ok || !(await hasEnded(deps, sessionId))) return { error: stopped?.error ?? 'The session did not stop, so it was not started again.' };
  }
  return deps.launch({ mode: 'resume', sessionId }, { again, ...(origin && { origin }) });
}

export function offerRestart(deps: RestartDeps): void {
  allow('get-session-launch', [isId], {
    run: (_client: unknown, sessionId: string) => {
      const again = deps.launchKept(sessionId);
      return again && launchOf(again);
    },
  });
  allow('start-session-again', [isId], { run: (client: unknown, sessionId: string) => restart(deps, sessionId, originOfClient(client)) });
}
