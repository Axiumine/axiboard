// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The apps outside Axiboard (external/), for a paired device: the switch, the apps with what each may do, and their tokens,
// by the handlers of the computer's own Settings (ipc/external-apps.ts), with their checks.
//
// A token is told once, to the device that made it, in the answer to its call: the event that tells the others of a change
// says nothing of it, no list has it, and the computer keeps only its hash. The way in from the Internet, the tunnel of Mobile
// access, is set up and turned on at the computer alone.
import type { ExternalAppsState, NewClient } from '../common/external-apps';
import { present } from '../common/present';
import type { ExternalAppMade } from '../../shared/src/remote/dto-computer';
import { getHandler } from './ipc-registry';
import { allow, allowEvent } from './remote-api';
import { arrayOf, fields, isBool, isString, isText } from './remote-checks';

const isId = isString(200);
const isSpec = fields({ name: isText(500), level: isString(20), readsContent: isBool, everyProject: isBool, projectIds: arrayOf(isId, 1000) }, ['name', 'level', 'readsContent', 'everyProject', 'projectIds']);

/** What the computer's own handlers answer (ipc/external-apps.ts), where it is read here. */
function ask(channel: 'external-apps-state' | 'external-apps-set-on', ...params: unknown[]): ExternalAppsState;
function ask(channel: 'external-apps-add' | 'external-apps-renew', ...params: unknown[]): NewClient | { error: string };
function ask(channel: string, ...params: unknown[]): unknown;
function ask(channel: string, ...params: unknown[]): unknown {
  return present(getHandler(channel), `handler of ${channel}`).fn(null, ...params);
}

const stateOf = ({ isOn, hasRemoteAccess, addresses, clients, projects }: ExternalAppsState): ExternalAppsState => ({
  isOn,
  hasRemoteAccess,
  addresses: addresses.map(({ tunnel, url, isUp }) => ({ tunnel, url, isUp })),
  clients: clients.map(({ id, name, level, readsContent, everyProject, projectIds, createdAt, lastUsedAt }) => ({ id, name, level, readsContent, everyProject, projectIds, createdAt, lastUsedAt })),
  projects: projects.map(({ id, name }) => ({ id, name })),
});

/** The name and the token, for the device that asked, or why there is none. */
const madeOf = (answer: NewClient | { error: string }): ExternalAppMade => ('error' in answer ? { error: answer.error } : { name: answer.client.name, token: answer.token });

allow('get-external-apps', [], { run: () => stateOf(ask('external-apps-state')) });
allow('set-external-apps-on', [isBool], { run: (_device: unknown, isOn: boolean) => stateOf(ask('external-apps-set-on', isOn)) });
allow('add-external-app', [isSpec], { run: (_device: unknown, spec: unknown) => madeOf(ask('external-apps-add', spec)) });
allow('update-external-app', [isId, isSpec], { run: (_device: unknown, id: string, spec: unknown) => ask('external-apps-update', id, spec) });
allow('renew-external-app', [isId], { run: (_device: unknown, id: string) => madeOf(ask('external-apps-renew', id)) });
allow('remove-external-app', [isId], { run: (_device: unknown, id: string) => ask('external-apps-remove', id) });

// The switch, an app or its last use changed. It carries nothing: read them again.
allowEvent('external-apps-changed');
