// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Access from the phone, as the computer answers it (src/main/ipc/remote.ts) and as it reads on screen, in the words of
// the desktop's dialog.
import { relativeTime } from '@axiboard/shared/session-rows';
import type { RemoteDevice, RemoteStatus, RemoteTunnel } from '../../../../src/common/ipc/p3-answers';
import { fieldsOf, isList } from '../../../../src/common/unknown-values';
import { plainText } from '../../ui/plain-text';

export interface Pairing {
  readonly link: string;
  readonly expiresAt: number;
  readonly addresses: readonly string[];
  readonly port: number;
  readonly routes: readonly string[];
  /** The devices paired before this code, to tell the new one. */
  readonly knownIds: ReadonlySet<string>;
}

const textOr = (value: unknown, fallback = ''): string => (typeof value === 'string' ? value : fallback);
const numberOr = (value: unknown, fallback = 0): number => (typeof value === 'number' ? value : fallback);
const textsOf = (value: unknown): string[] => (isList(value) ? value.filter((one): one is string => typeof one === 'string') : []);
const listOf = (value: unknown): Record<string, unknown>[] => (isList(value) ? value.map(fieldsOf) : []);

/** The why of an answer that was refused, or null. */
export function refusal(answer: unknown): string | null {
  const { error } = fieldsOf(answer);
  return typeof error === 'string' && error ? error : null;
}

function tunnelOf(raw: unknown): RemoteTunnel {
  const { configured, error, url, running, hostname } = fieldsOf(raw);
  const tunnel: RemoteTunnel = { configured: configured === true, running: running === true };
  if (typeof error === 'string' && error) tunnel.error = error;
  if (typeof url === 'string' && url) tunnel.url = url;
  if (typeof hostname === 'string' && hostname) tunnel.hostname = hostname;
  return tunnel;
}

export function statusOf(raw: unknown): RemoteStatus & { paired: number } {
  const { enabled, running, port, error, clients, paired, tunnels } = fieldsOf(raw);
  return {
    enabled: enabled === true,
    running: running === true,
    port: typeof port === 'number' ? port : null,
    error: typeof error === 'string' && error ? error : null,
    clients: listOf(clients).map((client) => ({ id: textOr(client['id']) })),
    paired: numberOr(paired),
    tunnels: Object.fromEntries(Object.entries(fieldsOf(tunnels)).map(([name, tunnel]) => [name, tunnelOf(tunnel)])),
  };
}

/** A phone names itself: its name is taken as text here, for every screen and dialog that shows it. */
export function devicesOf(raw: unknown): RemoteDevice[] {
  return listOf(raw).map((device) => {
    const seen = device['lastSeenAt'];
    const known: RemoteDevice = { id: textOr(device['id']), name: plainText(textOr(device['name'])), pairedAt: numberOr(device['pairedAt']) };
    return typeof seen === 'number' ? { ...known, lastSeenAt: seen } : known;
  });
}

/** What start-pairing answered; null without a link: refusal() then says why. */
export function pairingOf(raw: unknown, knownIds: ReadonlySet<string>): Pairing | null {
  const { link, expiresAt, addresses, port, routes } = fieldsOf(raw);
  if (typeof link !== 'string' || !link) return null;
  return { link, expiresAt: numberOr(expiresAt), addresses: textsOf(addresses), port: numberOr(port), routes: Object.values(fieldsOf(routes)).map((url) => textOr(url).replace(/^wss:\/\//, '')), knownIds };
}

const devicesText = (count: number): string => `${count} device${count === 1 ? '' : 's'}`;

export const connectedIds = (status: RemoteStatus): ReadonlySet<string> => new Set(status.clients.map((client) => client.id));

/** What the access is doing, in words. */
export function describeAccess(status: RemoteStatus): string {
  if (status.enabled && status.running) {
    const connected = connectedIds(status).size;
    const counted = connected ? `, ${devicesText(connected)} connected` : '';
    return `On, port ${status.port}${counted}`;
  }
  if (!status.enabled || !status.error) return 'Off';
  return status.error.includes('already in use') ? `waiting: ${status.error}, trying again every few seconds` : `Could not start: ${status.error}`;
}

/** What one tunnel is doing. */
export function tunnelState(status: RemoteStatus, provider: string): { text: string; tone: 'muted' | 'danger' | 'ok' } {
  const tunnel = status.tunnels?.[provider];
  if (!tunnel?.configured) return { text: 'Not set up', tone: 'muted' };
  if (tunnel.error) return { text: tunnel.error, tone: 'danger' };
  if (tunnel.url) return { text: tunnel.url.replace(/^wss:\/\//, ''), tone: 'ok' };
  if (tunnel.running) return { text: 'Connecting…', tone: 'muted' };
  return { text: status.enabled ? 'Not running' : 'Runs while access is on', tone: 'muted' };
}

/** "paired 3d ago, now" or "paired 3d ago, last seen 5m ago". */
export function deviceDetail(device: RemoteDevice, connected: boolean, now = Date.now()): string {
  const ago = (time: number): string => relativeTime(new Date(time).toISOString(), now);
  const seen = device.lastSeenAt ? `last seen ${ago(device.lastSeenAt)}` : 'never connected';
  return `paired ${ago(device.pairedAt)}, ${connected ? 'now' : seen}`;
}

/** The time a code has left, as minutes and seconds. */
export function countdown(expiresAt: number, now = Date.now()): string {
  const seconds = Math.max(0, Math.ceil((expiresAt - now) / 1000));
  return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`;
}

/** The port typed, or why it cannot be one. */
export function portOf(typed: string): number | string {
  const port = Number(typed.trim());
  return Number.isInteger(port) && port >= 1024 && port <= 65535 ? port : 'Choose a port between 1024 and 65535';
}

export interface TunnelField {
  readonly key: string;
  readonly label: string;
  readonly secret?: boolean;
  readonly hint?: string;
}

export interface Tunnel {
  readonly id: string;
  readonly label: string;
  readonly setup: readonly TunnelField[];
  readonly remove: readonly TunnelField[];
}

export const TUNNELS: readonly Tunnel[] = [
  {
    id: 'cloudflare',
    label: 'Cloudflare',
    setup: [
      { key: 'apiToken', label: 'API token', secret: true, hint: 'It needs Cloudflare Tunnel › Edit and DNS › Edit. It is used now and not kept.' },
      { key: 'domain', label: 'Domain, such as example.com' },
      { key: 'name', label: 'Name, such as axiboard', hint: 'The address becomes name.domain.' },
    ],
    remove: [{ key: 'apiToken', label: 'API token', secret: true, hint: 'To delete the tunnel and its DNS record on Cloudflare too. Leave it empty to only stop using it here.' }],
  },
  {
    id: 'ngrok',
    label: 'ngrok',
    setup: [
      { key: 'authtoken', label: 'Authtoken', secret: true, hint: 'From dashboard.ngrok.com, Your Authtoken. It is kept in the keychain.' },
      { key: 'domain', label: 'Domain (optional): empty for your free ngrok domain' },
    ],
    remove: [],
  },
];
