// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Remote access: the mobile companion app (remote-server.ts), off until the sidebar switch turns it
// on; the apps outside Axiboard that it serves too (app/external-apps-wiring.ts); Cloudflare and
// ngrok, the sleep the Mac is kept from, the check of the installation (app/installation-wiring.ts)
// and remote access's handlers (ipc/remote.ts). Moved from main.ts unchanged.

import { spawn } from 'child_process';
import { app, powerSaveBlocker, shell, systemPreferences } from 'electron';
import os from 'os';
import path from 'path';
import { createRemoteProtocol } from '../../../shared/src/remote-protocol';
import { register as registerRemote } from '../ipc/remote';
import type { RemoteDeps } from '../ipc/remote';
import { offerLocalClient } from '../local-client';
import { otherCliStartOf } from '../other-cli-start';
import type { LocalClientParts } from '../local-client';
import { createRemoteAccessRun } from '../remote-access-run';
import { createRemoteApi } from '../remote-api';
import { createRemoteServer, pairingLink, reachableAddresses } from '../remote-server';
import { registerBypassNotice } from '../bypass-notice';
import { registerOnboarding } from '../onboarding';
import { purgeDownloads } from '../remote-downloads';
import { createPowerSaveGuard } from '../window-lifecycle';
import { appSecrets } from './app-secrets';
import { createExternalApps } from './external-apps-wiring';
import type { ExternalAppsDeps } from './external-apps-wiring';
import { createInstallation } from './installation-wiring';
import type { InstallationWiringDeps } from './installation-wiring';
import type { createRemoteAuth } from '../remote-auth';
import type { ElectronMain, TunnelsModule } from '../main-types';

type ApiDeps = Parameters<typeof createRemoteApi>[0];
type Server = ReturnType<typeof createRemoteServer>;

export interface RemoteBootDeps {
  ipcMain: ElectronMain['ipcMain'];
  createRemoteTunnels: TunnelsModule['createRemoteTunnels'];
  nacl: Parameters<typeof createRemoteProtocol>[0];
  qrcode: RemoteDeps['qrcode'];
  remoteAuth: ReturnType<typeof createRemoteAuth>;
  database: ExternalAppsDeps['database'];
  sessionTools: ExternalAppsDeps['sessionTools'];
  getSetting: (key: string) => unknown;
  setSetting: (key: string, value: unknown) => void;
  emit: (channel: string, ...args: unknown[]) => void;
  addSink: (sink: (channel: string, args: unknown[]) => void) => unknown;
  log: ExternalAppsDeps['log'] & InstallationWiringDeps['log'] & Parameters<typeof createRemoteServer>[0]['log'];
  getHandler: ApiDeps['getHandler'];
  localMethods: NonNullable<ApiDeps['localMethods']>;
  isScreenOpenTo: (sessionId: string) => boolean;
  onClientClosed: NonNullable<Parameters<typeof createRemoteServer>[0]['onClientClosed']>;
  desktopName: string;
  /** For a client in this process (local-client.ts). */
  launcher: LocalClientParts['launcher'];
  /** A working session keeps the computer awake while remote access is on. */
  isWorking: () => boolean;
  installation: Pick<InstallationWiringDeps, 'wrappers' | 'isCliEnabled' | 'effectiveShellProfileId' | 'cleanPtyEnv' | 'dataDir' | 'terminalEngine' | 'configuredCbm' | 'speech'>;
}

// A dev or test instance (its own data dir) gets its own default port, so it
// can run next to the installed app.
function createSettings({ getSetting }: RemoteBootDeps) {
  const defaultPort = process.env.AXIBOARD_DATA_DIR ? 47210 : 47200;
  return function remoteAccessSettings() {
    const stored = (getSetting('remoteAccess') || {}) as { enabled?: unknown; port?: unknown };
    return { enabled: !!stored.enabled, port: typeof stored.port === 'number' && Number.isInteger(stored.port) ? stored.port : defaultPort };
  };
}
type Settings = ReturnType<typeof createSettings>;

/** The server, and Cloudflare and ngrok, for the Fork: they run while remote access is on. */
function createServerAndTunnels(deps: RemoteBootDeps, remoteAccessSettings: Settings) {
  const { ipcMain, createRemoteTunnels, nacl, remoteAuth, database, sessionTools, getSetting, setSetting, emit, log, getHandler, localMethods, isScreenOpenTo, onClientClosed, desktopName, addSink, launcher } = deps;
  const api = createRemoteApi({ getHandler, localMethods, isScreenOpenTo });
  offerLocalClient({ api, launcher, onClientClosed, desktopName, startOtherCli: otherCliStartOf(deps) });
  const externalApps = createExternalApps({ ipcMain, database, sessionTools, tunnels: () => remoteTunnels, remoteAccess: () => remoteAccessSettings(), getSetting, setSetting, emit, log, appVersion: app.getVersion() });
  const remoteServer: Server = createRemoteServer({
    protocol: createRemoteProtocol(nacl),
    auth: remoteAuth,
    api,
    log,
    appVersion: app.getVersion(),
    desktopName,
    // From the Internet a phone comes through a tunnel, with the access key.
    accessKey: () => remoteAuth.accessKey(),
    routes: () => remoteTunnels.routes(),
    onStatus: (status) => emit('remote-access-status', createStatus(deps, remoteAccessSettings, remoteServer, remoteTunnels)(status)),
    onClientClosed,
    web: externalApps.serve,
  });
  addSink(remoteServer.eventSink);
  purgeDownloads();
  const remoteTunnels: ReturnType<TunnelsModule['createRemoteTunnels']> = createRemoteTunnels({
    getSetting,
    setSetting,
    secrets: appSecrets,
    spawn,
    // A request with no body names none, as fetch has it.
    fetch: (url, { body, ...init }) => fetch(url, body === undefined ? init : { ...init, body }),
    log,
    port: () => remoteAccessSettings().port,
    configDir: path.join(app.getPath('userData'), 'tunnels'),
    onChange: () => emit('remote-access-status', createStatus(deps, remoteAccessSettings, remoteServer, remoteTunnels)()),
  });
  return { remoteServer, remoteTunnels };
}

type Status = ReturnType<Server['status']>;

function createStatus({ remoteAuth }: RemoteBootDeps, remoteAccessSettings: Settings, remoteServer: Server, remoteTunnels: ReturnType<TunnelsModule['createRemoteTunnels']>) {
  // A status the server tells of may name no clients.
  return function remoteAccessStatus(status: Omit<Status, 'clients'> & { clients?: Status['clients'] } = remoteServer.status()) {
    const { enabled, port } = remoteAccessSettings();
    return { enabled, port, paired: remoteAuth.listDevices().length, running: status.running, error: status.error, clients: status.clients || [], tunnels: remoteTunnels.status() };
  };
}

// While remote access is on, a working session keeps the Mac from idle sleep.
function keepAwake({ addSink, isWorking }: RemoteBootDeps, remoteServer: Server): void {
  const powerSaveGuard = createPowerSaveGuard({
    powerSaveBlocker,
    wanted: () => remoteServer.status().running && isWorking(),
  });
  addSink((channel) => {
    if (channel === 'cli-busy-state' || channel === 'process-exited' || channel === 'remote-access-status') powerSaveGuard.update();
  });
}

function registerHandlers(deps: RemoteBootDeps, remote: ReturnType<typeof createServerAndTunnels> & { remoteAccessSettings: Settings; remoteRun: ReturnType<typeof createRemoteAccessRun> }) {
  const { ipcMain, qrcode, remoteAuth, setSetting, emit, desktopName } = deps;
  const { remoteServer, remoteTunnels, remoteAccessSettings, remoteRun } = remote;
  const remoteAccessStatus = createStatus(deps, remoteAccessSettings, remoteServer, remoteTunnels);
  async function setRemoteAccessEnabled(enabled: boolean) {
    setSetting('remoteAccess', { ...remoteAccessSettings(), enabled });
    if (enabled) {
      await remoteRun.start();
    } else {
      remoteRun.cancel();
      remoteAuth.cancelPairing();
      remoteTunnels.stop();
      await remoteServer.stop();
    }
    return remoteAccessStatus();
  }
  registerRemote(ipcMain, () => ({
    remoteAccessStatus,
    setRemoteAccessEnabled,
    remoteAccessSettings,
    setSetting,
    remoteServer,
    remoteTunnels,
    remoteAuth,
    moveRemoteAccess: remoteRun.moveTo,
    reachableAddresses,
    os,
    pairingLink,
    desktopName,
    qrcode,
    emit,
  }));
  return remoteAccessStatus;
}

export function createRemoteBoot(deps: RemoteBootDeps) {
  const { ipcMain, log, getSetting, setSetting, installation } = deps;
  const remoteAccessSettings = createSettings(deps);
  const { remoteServer, remoteTunnels } = createServerAndTunnels(deps, remoteAccessSettings);
  keepAwake(deps, remoteServer);
  // The server and the tunnels together, with the retry while the port is held
  // by another program (remote-access-run.ts).
  const remoteRun = createRemoteAccessRun({ server: remoteServer, tunnels: remoteTunnels, settings: remoteAccessSettings });
  const remoteAccessStatus = registerHandlers(deps, { remoteServer, remoteTunnels, remoteAccessSettings, remoteRun });
  registerOnboarding(ipcMain, installation.wrappers, { getSetting, setSetting });
  registerBypassNotice(ipcMain, installation.wrappers, { getSetting, setSetting });
  createInstallation(ipcMain, { ...installation, shell, log, getSetting, userDataDir: app.getPath('userData'), phoneAccess: remoteAccessStatus, systemPreferences });
  return { remoteServer, remoteTunnels, remoteAccessSettings, startRemoteAccess: remoteRun.start };
}
