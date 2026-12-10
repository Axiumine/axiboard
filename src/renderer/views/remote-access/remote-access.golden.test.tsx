// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The mobile app access (remote-access.js) against its React rewrite: the
// header button and the sidebar dot, and the dialog (the switch, pairing with
// its code and countdown, the paired devices, access from the Internet, the
// port). Made-up data only: documentation addresses (192.0.2.x) and example.com.
// Goldens: testing/golden/r6/__goldens__/remote-access-*.json, captured from the
// legacy view before it was deleted (git history has the capture).
// Run: npx vitest run src/renderer/views/remote-access/remote-access.golden.test.tsx
/// <reference types="node" />
import { test } from 'vitest';
import path from 'node:path';
import fs from 'node:fs';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const golden = require('../../../../testing/golden/index.js');
const GOLDENS = path.join(import.meta.dirname, '../../../../testing/golden/r6/__goldens__');
const skip = !!golden.missingDeps();
const TIMEOUT = 60_000;
const NOW = Date.UTC(2026, 0, 1, 15, 30);
const ok = (value: unknown) => () => Promise.resolve(value);

const OFF = { enabled: false, running: false, port: 8787, error: null, clients: [], paired: 0, tunnels: {} };
const ON = { ...OFF, enabled: true, running: true, paired: 1, tunnels: { cloudflare: { configured: true, hostname: 'phone.example.com', url: 'wss://phone.example.com' }, ngrok: { configured: true, running: true } } };
const TABLET = { id: 'd1', name: 'Demo <tablet>', pairedAt: NOW - 3 * 86400000, lastSeenAt: NOW - 2 * 3600000 };
const PHONE = { id: 'd2', name: 'Demo phone', pairedAt: NOW - 60000 };

export function scenarios() {
  let devices: { id: string; name: string; pairedAt: number; lastSeenAt?: number }[] = [TABLET];
  return {
    typical: {
      results: {
        remoteAccessStatus: ok(OFF),
        listRemoteDevices: () => Promise.resolve(devices),
        setRemoteAccessEnabled: (on: boolean) => Promise.resolve(on ? ON : OFF),
        startRemotePairing: ok({ qrSvg: '<svg class="qr"><rect width="1" height="1"/></svg>', expiresAt: NOW + 125000, addresses: ['192.0.2.10', '192.0.2.11'], port: 8787, routes: { cloudflare: 'wss://phone.example.com' } }),
        cancelRemotePairing: ok(undefined),
        revokeRemoteDevice: () => { devices = devices.filter(d => d.id !== 'd1'); return Promise.resolve(devices); },
        setRemoteAccessPort: (port: number) => Promise.resolve(port < 1024 ? { error: 'Port out of range.' } : { ...ON, port }),
        setupRemoteTunnel: (provider: string, values: Record<string, string>) => Promise.resolve(values.apiToken ? { status: { ...ON.tunnels, [provider]: { configured: true, url: 'wss://new.example.com' } } } : { error: 'A token is needed.' }),
        removeRemoteTunnel: ok({ status: { cloudflare: ON.tunnels.cloudflare } }),
      },
      pair: () => { devices = [TABLET, PHONE]; },
    },
    failing: {
      results: {
        remoteAccessStatus: ok({ ...OFF, enabled: true, running: false, error: 'port 8787 already in use' }),
        listRemoteDevices: ok([]),
        startRemotePairing: ok({ error: 'Not running.' }),
        setRemoteAccessEnabled: ok({ ...OFF, enabled: true, running: false, error: 'EACCES' }),
        cancelRemotePairing: ok(undefined),
      },
      pair: () => {},
    },
  };
}

export interface View {
  document: Document;
  dialogs: unknown[];
  fake: { take(): { method: string; args: unknown[] }[] };
  html(selector?: string): string;
  click(selector: string): Promise<unknown>;
  input(selector: string, value: string): Promise<unknown>;
  keydown(selector: string, key: string, init?: Record<string, unknown>): Promise<unknown>;
  emit(method: string, ...args: unknown[]): Promise<number>;
  tick(ms: number): Promise<void>;
}

function shot(view: View) {
  const doc = view.document;
  const overlay = doc.querySelector('body > .add-project-overlay');
  const active = doc.activeElement as HTMLElement | null;
  return {
    buttonsHtml: view.html('#remote-access-devices-btn') + '\n' + view.html('#sidebar-expand-btn .remote-access-dot'),
    html: overlay ? golden.normalizeHtml(overlay) : '',
    focus: active && active !== doc.body ? `${active.tagName.toLowerCase()}.${active.className}` : null,
    dialogs: view.dialogs.splice(0),
    calls: view.fake.take(),
  };
}

export async function scenario(view: View, name: string, s: { pair(): void }) {
  const out: Record<string, unknown> = { loaded: shot(view) };
  await view.click('#remote-access-devices-btn');
  out.opened = shot(view);
  if (name === 'failing') {
    await view.click('.remote-pair-btn');
    out.pairFailed = shot(view);
    await view.click('.remote-dialog-switch');
    out.switched = shot(view);
    await view.keydown('body', 'Escape');
    out.closed = shot(view);
    return out;
  }
  await view.click('.remote-dialog-switch');
  out.on = shot(view);
  await view.click('.remote-pair-btn');
  out.pairing = shot(view);
  await view.tick(2000);
  out.countdown = shot(view);
  s.pair();
  await view.emit('onRemoteAccessStatus', { ...ON, paired: 2, clients: [{ id: 'd2' }, { id: 'd2' }] });
  out.paired = shot(view);
  await view.click('.remote-device[data-id="d1"] .remote-revoke-btn');
  out.revoked = shot(view);
  await view.click('.remote-tunnel[data-provider="cloudflare"] .remote-tunnel-open[data-action="setup"]');
  out.tunnelForm = shot(view);
  await view.input('.remote-tunnel-form input[data-key="domain"]', 'example.org');
  await view.click('.remote-tunnel-submit');
  out.tunnelError = shot(view);
  await view.input('.remote-tunnel-form input[data-key="apiToken"]', 'token-demo');
  await view.keydown('.remote-tunnel-form input[data-key="apiToken"]', 'Enter');
  out.tunnelDone = shot(view);
  await view.click('.remote-tunnel[data-provider="ngrok"] .remote-tunnel-open[data-action="remove"]');
  out.ngrokRemoved = shot(view);
  await view.input('.remote-port-input', '80');
  await view.click('.remote-port-btn');
  out.portRefused = shot(view);
  await view.input('.remote-port-input', '9090');
  await view.click('.remote-port-btn');
  out.portSet = shot(view);
  await view.click('.add-project-actions .add-project-cancel-btn');
  out.closed = shot(view);
  await view.tick(130000);
  out.later = shot(view);
  return out;
}

const PAGE = { page: 'index', scripts: ['icons.js', 'session-config.js', 'utils.js'], time: NOW };
const reactEntry = path.join(import.meta.dirname, 'RemoteAccess.tsx');
for (const name of ['typical', 'failing'] as const) {
  test(`remote access React equals legacy: ${name}`, { skip: skip || !fs.existsSync(reactEntry), timeout: TIMEOUT }, async () => {
    const s = scenarios()[name];
    const { renderRemoteAccess } = await import('./RemoteAccess');
    const react: View & { unmount(): Promise<void> } = await renderRemoteAccess(golden, { ...PAGE, results: s.results });
    const out = await scenario(react, name, s);
    await react.unmount();
    golden.matchGolden(`remote-access-${name}`, out, { dir: GOLDENS });
  });
}
