// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The apps outside Axiboard (external/), put together from what main.ts has:
// the tools over the core of the sessions' ones, the way in through the remote
// access's port, and Settings. It is off until the user turns it on.

import type http from 'node:http';
import type Database from 'better-sqlite3';
import type { ExternalAddress, ExternalAppsState } from '../../common/external-apps';
import { fieldsOf } from '../../common/unknown-values';
import { readClientNames } from '../external/client-id';
import { ExternalClients } from '../external/client-store';
import { ExternalEntry } from '../external/entry';
import { ExternalControl } from '../external/external-control';
import { registerExternalApps } from '../ipc/external-apps';
import type { IpcMainLike } from '../ipc/handler-types';
import '../remote-external-apps';
import type { createRemoteTunnels } from '../remote-tunnels';
import type { SessionControlWiring } from './session-control-wiring';

const SETTING = 'externalApps';

export interface ExternalAppsDeps {
  ipcMain: Pick<IpcMainLike, 'handle'>;
  database: Database.Database;
  sessionTools: Pick<SessionControlWiring, 'control' | 'host'>;
  tunnels: () => Pick<ReturnType<typeof createRemoteTunnels>, 'status' | 'routes'>;
  remoteAccess: () => { enabled: boolean };
  getSetting: (key: string) => unknown;
  setSetting: (key: string, value: unknown) => void;
  emit: (channel: string, ...args: unknown[]) => void;
  log: { info(...args: unknown[]): void; error(...args: unknown[]): void };
  appVersion: string;
}

/** The names the running tunnels publish: a request that came through one carries it. */
const hostsOf = (routes: Record<string, string>): string[] => Object.values(routes).map((url) => new URL(url).host);

/** The addresses to give an app: those of the tunnels that are set up, running or not. ngrok's may be known only while it runs. */
function addressesOf(tunnels: Pick<ReturnType<typeof createRemoteTunnels>, 'status' | 'routes'>): ExternalAddress[] {
  const routes = tunnels.routes();
  const { cloudflare, ngrok } = tunnels.status();
  const known = { cloudflare: cloudflare.hostname, ngrok: ngrok.domain };
  return (['cloudflare', 'ngrok'] as const).flatMap((tunnel) => {
    const host = hostsOf(routes[tunnel] ? { [tunnel]: routes[tunnel] } : {})[0] ?? known[tunnel];
    return typeof host === 'string' ? [{ tunnel, url: `https://${host}/mcp`, isUp: !!routes[tunnel] }] : [];
  });
}

export function createExternalApps(deps: ExternalAppsDeps): { serve: (req: http.IncomingMessage, res: http.ServerResponse) => boolean } {
  const { ipcMain, database, sessionTools, tunnels, remoteAccess, getSetting, setSetting, emit, log, appVersion } = deps;
  const changed = (): void => {
    emit('external-apps-changed');
  };
  const clients = new ExternalClients(database, { changed });
  readClientNames((id) => clients.get(id)?.name ?? null);
  const isOn = (): boolean => fieldsOf(getSetting(SETTING)).isOn === true;
  const control = new ExternalControl({ host: sessionTools.host, core: sessionTools.control.shared, clients, log });
  const entry = new ExternalEntry({ isOn, hosts: () => hostsOf(tunnels().routes()), clients, control, log, appVersion });
  const end = (id: string): void => {
    entry.abort(id);
    control.requests.forget(id);
  };
  const projects = () => sessionTools.host.projects.listProjects().map(({ id, name }) => ({ id, name }));
  const state = (): ExternalAppsState => ({ isOn: isOn(), hasRemoteAccess: remoteAccess().enabled, addresses: addressesOf(tunnels()), clients: clients.list(), projects: projects() });
  registerExternalApps(ipcMain, {
    state,
    clients,
    end,
    projectIds: () => projects().map(({ id }) => id),
    setOn(on) {
      setSetting(SETTING, { isOn: on });
      if (!on) for (const { id } of clients.list()) end(id);
      changed();
    },
  });
  return { serve: entry.serve };
}
