// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// A client of the remote API in this same process: the terminal interface of Axiboard Server (server/src/engine), which asks
// for it before main.ts is loaded. The desktop app has none.
import type { createRemoteApi } from './remote-api';
import type { LaunchResult, TrustedLaunch } from './remote-launch';
import type { ClientHandle } from './remote-server-client';

export interface LocalClientParts {
  api: Pick<ReturnType<typeof createRemoteApi>, 'call' | 'capabilities' | 'forwardsEvent'>;
  /** Starts a scheduled task's session: on a server no page hears that one is due. */
  launcher: { runSchedule(scheduleId: string, trusted?: TrustedLaunch): Promise<LaunchResult> };
  onClientClosed: (client: ClientHandle) => void;
  desktopName: string;
}

let receiver: ((parts: LocalClientParts) => void) | null = null;

/**
 * Ask for the remote API of the engine that is about to be loaded.
 * @public Axiboard Server asks (server/src/engine/desktop.cjs), by a path knip does not follow.
 */
export function onLocalClient(receive: ((parts: LocalClientParts) => void) | null): void {
  receiver = receive;
}

/** The engine's remote API is made (app/remote-boot.ts). */
export function offerLocalClient(parts: LocalClientParts): void {
  receiver?.(parts);
}
