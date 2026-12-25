// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What runs the tools of the apps outside Axiboard (tool-list.ts). Who calls is
// known by its token (entry.ts); what it may do is read again at every call, so
// that a change in Settings holds from the next one.

import type { ExternalClient } from '../../common/external-apps';
import type { CallOutcome } from '../session-control';
import { FAILED, Refusal, refuse } from '../session-control-messages';
import type { Asker } from '../merge-queue/session-bridge';
import { readArguments } from '../session-control-tools';
import type { Tool } from '../tool-schema';
import { sendToDevices, type SendArgs } from '../manage/device-tools';
import { filesToSend } from './client-files';
import { ClientRequests } from './client-requests';
import { createClientReads, QuotaReads } from './client-reads';
import { ClientSessions, type StartArgs } from './client-sessions';
import type { ExternalClients } from './client-store';
import { viewFor, type ClientView, type ExternalSources } from './client-view';
import { instructionsFor, toolsFor } from './tool-list';

export interface ExternalControlDeps extends ExternalSources {
  clients: Pick<ExternalClients, 'get'>;
  log: { info(...args: unknown[]): void; error(...args: unknown[]): void };
}

type Run = { run(args: object, signal?: AbortSignal): unknown }['run'];

const GONE = 'This app may not use Axiboard any more.';

export class ExternalControl {
  readonly requests: ClientRequests;
  private readonly deps: ExternalControlDeps;
  private readonly sessions: ClientSessions;
  private readonly quotas = new QuotaReads();

  constructor(deps: ExternalControlDeps) {
    this.deps = deps;
    this.requests = new ClientRequests({ confirmations: () => deps.host.app.confirmations(), log: deps.log });
    this.sessions = new ClientSessions(deps, this.requests);
  }

  readonly tools = (): Tool[] => [];

  readonly toolsFor = (asker: Asker): Promise<Tool[]> => {
    const client = this.clientOf(asker.callerId);
    return Promise.resolve(client ? toolsFor(client) : []);
  };

  readonly instructions = ({ callerId }: Asker): string => {
    const client = this.clientOf(callerId);
    return client ? instructionsFor(client) : '';
  };

  /** One call of the app with this id. Never throws. */
  readonly call = async (clientId: string, name: string, args: unknown, { signal }: { signal?: AbortSignal } = {}): Promise<CallOutcome> => {
    const client = this.clientOf(clientId);
    if (!client) return { ok: false, error: GONE };
    const outcome = await this.outcomeOf(client, { name, args }, signal);
    // Never what was asked, or answered.
    this.deps.log.info(`[external] ${JSON.stringify(client.name)} called ${toolsFor(client).some(tool => tool.name === name) ? name : 'an unknown tool'}: ${outcome.ok ? 'done' : 'refused'}`);
    return outcome;
  };

  private async outcomeOf(client: ExternalClient, { name, args }: { name: string; args: unknown }, signal: AbortSignal | undefined): Promise<CallOutcome> {
    const tool = toolsFor(client).find(candidate => candidate.name === name);
    const run = tool && this.runs(viewFor(this.deps, client)).get(name);
    if (!run) return { ok: false, error: `Unknown tool: ${name}.` };
    const checked = readArguments(tool, args);
    if ('error' in checked) return { ok: false, error: checked.error };
    try {
      return { ok: true, value: await run(checked.values, signal) };
    } catch (err) {
      if (err instanceof Refusal) return { ok: false, error: err.message };
      this.deps.log.error('[external] call failed:', name, err);
      return { ok: false, error: FAILED };
    }
  }

  private clientOf(id: string | null): ExternalClient | null {
    return id === null ? null : this.deps.clients.get(id);
  }

  /** The view of an app whose question was answered: it must still be able to start sessions. */
  private viewToStart(id: string): ClientView {
    const client = this.clientOf(id);
    return client?.level === 'start' ? viewFor(this.deps, client) : refuse(GONE);
  }

  // Each tool's arguments are what readArguments checked against its schema.
  private runs(view: ClientView): Map<string, Run> {
    const { client, caller } = view;
    const runs: Record<string, Run> = {
      ...createClientReads(this.deps, view, this.quotas),
      start_session: (args: StartArgs, signal) => this.sessions.start(view, args, () => this.viewToStart(client.id), signal),
      check_request: ({ requestId, waitSeconds }: { requestId: string; waitSeconds: number }, signal) => this.requests.stateOf(client.id, requestId, { seconds: waitSeconds, signal }),
      wait_for_sessions: (args: Parameters<ClientSessions['wait']>[1], signal) => this.sessions.wait(view, args, signal),
      stop_session: (args: { sessionId: string }) => this.sessions.stop(view, args),
      notify_user: (args: { title: string; message?: string }) => this.notify(caller.id, args),
      list_devices: () => this.deps.host.app.devices.targets(),
      send_to_devices: (args: SendArgs) => this.send(view, args),
    };
    return new Map(Object.entries(runs));
  }

  private async send({ caller, projects }: ClientView, args: SendArgs) {
    const { app, projects: all } = this.deps.host;
    return sendToDevices(app.devices, caller.id, args, await filesToSend(all, projects, args.files ?? []));
  }

  private notify(callerId: string, { title: given, message = '' }: { title: string; message?: string }): { notified: true } {
    const title = given.replace(/\s+/g, ' ').trim();
    if (!title) refuse('"title" must not be blank.');
    const told = this.deps.host.notify(callerId, { kind: 'agent', title, body: message.trim() });
    return 'error' in told ? refuse(told.error) : { notified: true };
  }
}
