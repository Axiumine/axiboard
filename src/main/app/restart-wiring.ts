// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What a session with no conversation yet is started again with, from a paired device (remote-restart.ts), put together with
// the launcher (app/session-boot.ts) and the launches the app keeps (app/session-launches.ts).
import { fieldsOf, present } from '../../common/unknown-values';
import { isRunning } from '../remote-launch';
import { offerRestart } from '../remote-restart';
import type { RestartDeps } from '../remote-restart';
import type { SessionHost } from './session-boot-types';
import { sessionLaunches } from './session-launches';

/** What the app kept of the start of a session, while it has no transcript (`cached` finds its row). */
export const launchKeptWith =
  (cached: (sessionId: string) => unknown): RestartDeps['launchKept'] =>
  (sessionId) =>
    sessionLaunches.again(sessionId, cached);

export function wireRestart({ getHandler, activeSessions, getCachedSession }: Pick<SessionHost, 'getHandler' | 'activeSessions' | 'getCachedSession'>, { launch }: Pick<RestartDeps, 'launch'>): void {
  offerRestart({
    launchKept: launchKeptWith(getCachedSession),
    isRunning: (id) => isRunning(activeSessions, id),
    stop: async (id) => fieldsOf(await present(getHandler('stop-session'), 'handler of stop-session').fn(null, id)),
    launch,
  });
}
