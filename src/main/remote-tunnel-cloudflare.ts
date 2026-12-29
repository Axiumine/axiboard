// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The calls to Cloudflare's API that set a tunnel up and remove it (remote-tunnels.ts). The API token is not kept.

import { narrowed } from '../common/narrow';
import { fieldsOf, isList, messageOf, present } from '../common/unknown-values';

const CF_API = 'https://api.cloudflare.com/client/v4';
const TUNNEL_EDIT = 'Account › Cloudflare Tunnel › Edit';
const DNS_EDIT = 'Zone › DNS › Edit';

export type Fetch = (url: string, init: { method: string; headers: Record<string, string>; body: string | undefined }) => Promise<{ status: number; json(): Promise<unknown> }>;

export interface CloudflareWhy {
  step: string;
  need: string;
}
/** What Cloudflare answers with, as far as it is read here: a zone, and anything with an id (a tunnel, a DNS record). */
interface Entry {
  id: string;
  token?: unknown;
}
interface Zone extends Entry {
  account: Entry;
}
export const isText = (value: unknown): value is string => typeof value === 'string';
const isEntry = (value: unknown): value is Entry => isText(fieldsOf(value).id);
const isEntries = (value: unknown): value is Entry[] => isList(value) && value.every(isEntry);
const isZone = (value: unknown): value is Zone => isEntry(value) && isEntry(fieldsOf(value).account);
const isZones = (value: unknown): value is Zone[] => isList(value) && value.every(isZone);

/** Cloudflare's answer to a failed call (`step`, which needs `need`), in words the user can act on. */
function cloudflareError(status: number, errors: unknown, { step, need }: CloudflareWhy): string {
  const { code, message, error_chain: chain } = fieldsOf(isList(errors) ? errors[0] : undefined);
  const codes = [code, ...(isList(chain) ? chain : []).map((e) => fieldsOf(e).code)];
  if (codes.some((each) => each === 6003 || each === 6111 || each === 9106)) {
    return 'The Cloudflare token is not valid: copy it again from the Cloudflare dashboard (My Profile, API Tokens).';
  }
  if (status === 401 || status === 403 || code === 10000 || code === 9109) {
    return `Cloudflare refused ${step}: the token needs the permission ${need}.`;
  }
  const answered = message || `HTTP ${status}`;
  return `Cloudflare: ${messageOf(answered)}`;
}

export interface ApiCall {
  method: string;
  path: string;
  body?: unknown;
  why?: CloudflareWhy;
}

export type Ask = (call: ApiCall) => Promise<unknown>;

/** Calls Cloudflare's API with a token; the result, or an error in words the user can act on. */
export function cloudflareApi(fetch: Fetch, token: string): Ask {
  return async ({ method, path, body, why = { step: 'this', need: `${TUNNEL_EDIT} and ${DNS_EDIT}` } }) => {
    const res = await fetch(CF_API + path, {
      method,
      headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    const data = fieldsOf(await res.json().catch(() => null));
    if (!data.success) throw new Error(cloudflareError(res.status, data.errors, why));
    return data.result;
  };
}

interface Wanted {
  zoneName: string;
  hostname: string;
  port: () => number;
}

interface Found {
  id: string;
  token: unknown;
}

const contentOf = (tunnelId: string): string => `${tunnelId}.cfargotunnel.com`;

async function zoneOf(ask: Ask, zoneName: string): Promise<Zone> {
  const zones = narrowed(await ask({ method: 'GET', path: `/zones?name=${encodeURIComponent(zoneName)}`, why: { step: 'reading the domain', need: DNS_EDIT } }), isZones, 'a list of Cloudflare zones');
  if (!zones.length) throw new Error(`The token cannot see ${zoneName}: is the domain on this Cloudflare account, and the token allowed on it?`);
  return present(zones[0], 'a Cloudflare zone');
}

function tunnelToken(ask: Ask, accountId: string, tunnelId: string): Promise<unknown> {
  return ask({ method: 'GET', path: `/accounts/${accountId}/cfd_tunnel/${tunnelId}/token`, why: { step: 'reading the tunnel token', need: TUNNEL_EDIT } });
}

/** The tunnel of that name, when there is one. */
async function existingTunnel(ask: Ask, accountId: string, name: string): Promise<Found | null> {
  const existing = narrowed(await ask({ method: 'GET', path: `/accounts/${accountId}/cfd_tunnel?name=${encodeURIComponent(name)}&is_deleted=false`, why: { step: 'reading the tunnels', need: TUNNEL_EDIT } }), isEntries, 'a list of tunnels');
  if (!existing.length) return null;
  const { id } = present(existing[0], 'a tunnel');
  return { id, token: await tunnelToken(ask, accountId, id) };
}

async function createTunnel(ask: Ask, accountId: string, name: string): Promise<Found> {
  const created = narrowed(await ask({ method: 'POST', path: `/accounts/${accountId}/cfd_tunnel`, body: { name, config_src: 'cloudflare' }, why: { step: 'creating the tunnel', need: TUNNEL_EDIT } }), isEntry, 'a Cloudflare tunnel');
  return { id: created.id, token: created.token || (await tunnelToken(ask, accountId, created.id)) };
}

/** The tunnel that serves a host name: the one there is, when the name's records are its own, else a new one. */
async function tunnelFor(ask: Ask, accountId: string, hostname: string, records: unknown[]): Promise<Found> {
  const tunnelName = `axiboard-${hostname}`;
  const existing = await existingTunnel(ask, accountId, tunnelName);
  const ours = (record: unknown) => fieldsOf(record).type === 'CNAME' && existing && fieldsOf(record).content === contentOf(existing.id);
  if (records.length && !records.every(ours)) {
    throw new Error(`${hostname} already has a DNS record: choose another name.`);
  }
  return existing ?? (await createTunnel(ask, accountId, tunnelName));
}

/** Make (or reuse) a tunnel named for the host name, point it at this server's port and give it a DNS record. */
export async function provisionTunnel(ask: Ask, { zoneName, hostname, port }: Wanted) {
  const zone = await zoneOf(ask, zoneName);
  const accountId = zone.account.id;
  const records = narrowed(await ask({ method: 'GET', path: `/zones/${zone.id}/dns_records?name=${encodeURIComponent(hostname)}`, why: { step: 'reading the DNS records', need: DNS_EDIT } }), isList, 'a list of DNS records');
  const tunnel = await tunnelFor(ask, accountId, hostname, records);
  await ask({
    method: 'PUT',
    path: `/accounts/${accountId}/cfd_tunnel/${tunnel.id}/configurations`,
    body: { config: { ingress: [{ hostname, service: `http://localhost:${port()}`, originRequest: {} }, { service: 'http_status:404' }] } },
    why: { step: 'configuring the tunnel', need: TUNNEL_EDIT },
  });
  const record = narrowed(records.length ? records[0] : await ask({ method: 'POST', path: `/zones/${zone.id}/dns_records`, body: { type: 'CNAME', name: hostname, content: contentOf(tunnel.id), proxied: true }, why: { step: 'creating the DNS record', need: DNS_EDIT } }), isEntry, 'a DNS record');
  return { accountId, zoneId: zone.id, tunnelId: tunnel.id, recordId: record.id, token: tunnel.token };
}

/** Delete a stored Cloudflare tunnel and its DNS record. */
export async function deleteTunnel(ask: Ask, stored: unknown): Promise<void> {
  const { accountId, tunnelId, zoneId, recordId } = fieldsOf(stored);
  const tunnel = `/accounts/${String(accountId)}/cfd_tunnel/${String(tunnelId)}`;
  // A tunnel with connections cannot be deleted: drop them first.
  await ask({ method: 'DELETE', path: `${tunnel}/connections` }).catch(() => {});
  await ask({ method: 'DELETE', path: tunnel });
  const record = `/zones/${String(zoneId)}/dns_records/${String(recordId)}`;
  if (recordId) await ask({ method: 'DELETE', path: record });
}
