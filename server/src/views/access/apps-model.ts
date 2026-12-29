// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The apps outside Axiboard, as the computer answers them (src/main/ipc/external-apps.ts) and as Settings words them.
import { relativeTime } from '@axiboard/shared/session-rows';
import { CLIENT_LEVELS, isClientLevel, type ExternalAddress, type ExternalAppsState, type ExternalClient, type NewClient } from '../../../../src/common/external-apps';
import { fieldsOf, isList } from '../../../../src/common/unknown-values';

const textOf = (value: unknown): string => (typeof value === 'string' ? value : '');
const listOf = (value: unknown): Record<string, unknown>[] => (isList(value) ? value.map(fieldsOf) : []);

function clientOf(raw: unknown): ExternalClient {
  const { id, name, level, readsContent, everyProject, projectIds, createdAt, lastUsedAt } = fieldsOf(raw);
  return {
    id: textOf(id),
    name: textOf(name),
    level: isClientLevel(level) ? level : 'read',
    readsContent: readsContent === true,
    everyProject: everyProject === true,
    projectIds: isList(projectIds) ? projectIds.map(textOf) : [],
    createdAt: typeof createdAt === 'number' ? createdAt : 0,
    lastUsedAt: typeof lastUsedAt === 'number' ? lastUsedAt : null,
  };
}

const addressOf = (raw: Record<string, unknown>): ExternalAddress => ({ tunnel: raw['tunnel'] === 'ngrok' ? 'ngrok' : 'cloudflare', url: textOf(raw['url']), isUp: raw['isUp'] === true });

export function appsOf(raw: unknown): ExternalAppsState {
  const { isOn, hasRemoteAccess, addresses, clients, projects } = fieldsOf(raw);
  return {
    isOn: isOn === true,
    hasRemoteAccess: hasRemoteAccess === true,
    addresses: listOf(addresses).map(addressOf),
    clients: listOf(clients).map(clientOf),
    projects: listOf(projects).map((project) => ({ id: textOf(project['id']), name: textOf(project['name']) })),
  };
}

/** The app and its token, when the answer has one. */
export function newClientOf(raw: unknown): NewClient | null {
  const { client, token } = fieldsOf(raw);
  return typeof token === 'string' && token ? { client: clientOf(client), token } : null;
}

export const levelLabel = (level: string): string => CLIENT_LEVELS.find(({ value }) => value === level)?.label ?? level;

/** "Read and plan · reads what was said · 2 projects · last used 3m ago" */
export function describeClient({ level, readsContent, everyProject, projectIds, lastUsedAt }: ExternalClient, now = Date.now()): string {
  const chosen = `${projectIds.length} project${projectIds.length === 1 ? '' : 's'}`;
  const used = lastUsedAt === null ? 'never used' : `last used ${relativeTime(new Date(lastUsedAt).toISOString(), now)}`;
  return [levelLabel(level), ...(readsContent ? ['reads what was said'] : []), everyProject ? 'every project' : chosen, used].join(' · ');
}

export const TUNNEL_NAMES: Readonly<Record<ExternalAddress['tunnel'], string>> = { cloudflare: 'Cloudflare', ngrok: 'ngrok' };

/** What is missing before an app has an address that answers, or nothing. */
export function missingAddress({ addresses, hasRemoteAccess }: ExternalAppsState): string {
  if (!addresses.length) return 'An app needs an address on the Internet: set up Cloudflare or ngrok in Phone access.';
  return hasRemoteAccess ? '' : 'Phone access is off, and the tunnels with it: turn it on for the address to answer.';
}

/** How an app connects, with its new token. The token is told only here and is never logged. */
export function connectLines({ client, token }: NewClient, addresses: readonly ExternalAddress[]): string[] {
  const address = (addresses.find(({ isUp }) => isUp) ?? addresses.at(0))?.url;
  const value = `Bearer ${token}`;
  const lines = [`Connect ${client.name}`, 'Copy the token now: Axiboard does not keep it and cannot show it again. Whoever has it can do what you allowed this app.'];
  if (address === undefined) lines.push('There is no address yet: set up Cloudflare or ngrok in Phone access.');
  else lines.push('Address:', address);
  lines.push('Value of the Authorization header:', value);
  if (address !== undefined) lines.push('In Claude Code, on another computer:', `claude mcp add --transport http my-axiboard ${address} --header "Authorization: ${value}"`);
  return lines;
}
