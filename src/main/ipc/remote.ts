// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Remote access for the phone app: its status, switched on or off, its port,
// pairing (a QR code of the pairing link), the Cloudflare and ngrok tunnels set
// up or removed, and the paired devices listed or revoked. Moved from main.js
// unchanged; register() is called where main.js registered the handlers, and
// main.js's state is read through `get` when a page asks.

import type * as OsModule from 'os';
import type { Checked, IpcMainLike } from './handler-types';
import { messageIn, textOr } from '../../common/unknown-values';

interface ServerStatus {
  running: boolean;
  port: number | null;
}

interface QrCode {
  addData(data: string): void;
  make(): void;
  createSvgTag(options: { cellSize: number; margin: number }): string;
}

interface TunnelParams {
  [key: string]: unknown;
}

export interface RemoteDeps {
  remoteAccessStatus: () => unknown;
  setRemoteAccessEnabled(enabled: boolean): Promise<unknown>;
  remoteAccessSettings: () => object;
  setSetting: (key: string, value: object) => void;
  /** Stop the server and listen on another port, the tunnels following it (remote-access-run.ts). */
  moveRemoteAccess: (port: number) => Promise<{ running: boolean; error: string | null }>;
  remoteServer: {
    status(): ServerStatus;
    disconnectDevice(id: unknown): void;
  };
  remoteTunnels: {
    routes(): unknown;
    setupCloudflare(params: TunnelParams): Promise<unknown>;
    setupNgrok(params: TunnelParams): Promise<unknown>;
    removeCloudflare(params: TunnelParams): Promise<unknown>;
    removeNgrok(): unknown;
  };
  remoteAuth: {
    startPairing(options?: { asLink?: boolean }): { code: Uint8Array; expiresAt: number };
    identity(): { publicKey: Uint8Array };
    accessKey(): string;
    cancelPairing(): void;
    listDevices(): unknown;
    revokeDevice(id: string): boolean;
  };
  reachableAddresses: (interfaces: ReturnType<typeof OsModule.networkInterfaces>, hostname: string) => unknown;
  os: Pick<typeof OsModule, 'networkInterfaces' | 'hostname'>;
  pairingLink: Checked<(details: object) => string>;
  desktopName: string;
  qrcode: Checked<(typeNumber: number, errorCorrection: string) => QrCode>;
  emit: (channel: string, ...args: unknown[]) => void;
}

/** Ends what a paired device has here: its connections, and what others keep for it ('remote-device-removed'). */
function revokeDevice({ remoteAuth, remoteServer, emit, remoteAccessStatus }: RemoteDeps, id: unknown): unknown {
  if (remoteAuth.revokeDevice(textOr(id))) {
    remoteServer.disconnectDevice(id);
    emit('remote-device-removed', id);
  }
  // Removing a device that was not connected changes no connection, only the
  // paired count the window shows.
  emit('remote-access-status', remoteAccessStatus());
  return remoteAuth.listDevices();
}

// Set up or remove Cloudflare (API token, domain, name) or ngrok (authtoken, optional domain).
function registerTunnels(ipcMain: IpcMainLike, get: () => RemoteDeps): void {
  ipcMain.handle('remote-tunnel-setup', async (_event: unknown, provider: unknown, params: TunnelParams = {}) => {
    const { remoteTunnels } = get();
    try {
      if (provider === 'cloudflare') return { status: await remoteTunnels.setupCloudflare(params) };
      if (provider === 'ngrok') return { status: await remoteTunnels.setupNgrok(params) };
      return { error: 'Unknown tunnel' };
    } catch (err) {
      return { error: messageIn(err) };
    }
  });
  ipcMain.handle('remote-tunnel-remove', async (_event: unknown, provider: unknown, params: TunnelParams = {}) => {
    const { remoteTunnels } = get();
    try {
      if (provider === 'cloudflare') return { status: await remoteTunnels.removeCloudflare(params) };
      if (provider === 'ngrok') return { status: remoteTunnels.removeNgrok() };
      return { error: 'Unknown tunnel' };
    } catch (err) {
      return { error: messageIn(err) };
    }
  });
}

export function register(ipcMain: IpcMainLike, get: () => RemoteDeps): void {
  ipcMain.handle('remote-access-status', () => get().remoteAccessStatus());
  ipcMain.handle('remote-access-set-enabled', (_event: unknown, enabled: unknown) => get().setRemoteAccessEnabled(!!enabled));
  ipcMain.handle('remote-access-set-port', async (_event: unknown, port: number) => {
    const { setSetting, remoteAccessSettings, remoteServer, moveRemoteAccess, remoteAccessStatus } = get();
    if (!Number.isInteger(port) || port < 1024 || port > 65535) return { error: 'Choose a port between 1024 and 65535' };
    setSetting('remoteAccess', { ...remoteAccessSettings(), port });
    if (remoteServer.status().running) {
      const moved = await moveRemoteAccess(port);
      // The server says why when it does not run; it is tried again while access is on.
      if (!moved.running) return { error: moved.error };
    }
    return remoteAccessStatus();
  });
  ipcMain.handle('remote-access-start-pairing', (_event: unknown, asLink: unknown) => {
    const { remoteServer, remoteAuth, reachableAddresses, os, remoteTunnels, pairingLink, desktopName, qrcode } = get();
    const status = remoteServer.status();
    if (!status.running) return { error: 'Turn remote access on first' };
    const { code, expiresAt } = remoteAuth.startPairing({ asLink: asLink === true });
    const addresses = reachableAddresses(os.networkInterfaces(), os.hostname());
    const routes = remoteTunnels.routes();
    const link = pairingLink({ name: desktopName, addresses, port: status.port, publicKey: remoteAuth.identity().publicKey, code, expiresAt, accessKey: remoteAuth.accessKey(), routes });
    const qr = qrcode(0, 'M');
    qr.addData(link);
    qr.make();
    // The link too, as the code carries it: a computer (Axiboard Remote) pairs by pasting it.
    return { qrSvg: qr.createSvgTag({ cellSize: 4, margin: 4 }), link, expiresAt, addresses, port: status.port, routes };
  });
  registerTunnels(ipcMain, get);
  ipcMain.handle('remote-access-cancel-pairing', () => {
    get().remoteAuth.cancelPairing();
    return true;
  });
  ipcMain.handle('remote-access-list-devices', () => get().remoteAuth.listDevices());
  ipcMain.handle('remote-access-revoke-device', (_event: unknown, id: unknown) => revokeDevice(get(), id));
}
