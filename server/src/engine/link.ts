// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The Link over the engine of this process: the remote API is called as a phone calls it, with no network and no
// encryption, and what it takes and gives is copied as the wire would copy it, so the interface can never change the
// engine's own objects.
import type { Params, RemoteMethod, Result } from '@axiboard/shared/remote/contract';
import type { DesktopEvent } from '@axiboard/shared/remote/events';
import type { ComputerMethod, ComputerParams, ComputerResult } from '../link/computer-methods';
import type { Link, LinkEvent } from '../link/link';
import type { Desktop, LocalClientParts } from './desktop.cjs';

/** computer-methods.ts, as a list that can be asked while the program runs: the compiler keeps the two in step. */
const COMPUTER: Record<ComputerMethod, true> = {
  'remote-access-status': true,
  'remote-access-set-enabled': true,
  'remote-access-set-port': true,
  'remote-access-start-pairing': true,
  'remote-access-cancel-pairing': true,
  'remote-access-list-devices': true,
  'remote-access-revoke-device': true,
  'remote-tunnel-setup': true,
  'remote-tunnel-remove': true,
  'external-apps-state': true,
  'external-apps-set-on': true,
  'external-apps-add': true,
  'external-apps-update': true,
  'external-apps-renew': true,
  'external-apps-remove': true,
  'save-installer': true,
  'export-installers': true,
  'import-installers': true,
  'license-documents-list': true,
  'license-documents-read': true,
};

/** Their handlers ask for a file in a dialog: the call's parameter answers it. */
const ASKS_FOR_A_FILE: ReadonlySet<string> = new Set<ComputerMethod>(['export-installers', 'import-installers']);

/** As for a phone: 'projects-changed' comes several times a minute for each running session. */
const PROJECTS_CHANGED_MS = 1000;

export interface LinkParts extends Pick<LocalClientParts, 'api' | 'onClientClosed' | 'desktopName'>, Pick<Desktop, 'addSink' | 'getHandler' | 'forPhones'> {
  log: { error(...data: unknown[]): void };
  /** Answers the next dialog for a file (electron/dialog.ts). */
  choosing: <T>(file: string, run: () => T) => T;
}

export interface LocalLink {
  link: Link;
  /** Lets go of the terminals and stops hearing the engine. */
  close: () => void;
}

/** As JSON over the wire: what JSON cannot say is gone. */
function copy<T>(value: T): T {
  return value === undefined ? value : (JSON.parse(JSON.stringify(value)) as T);
}

type Emit = (event: string, args: unknown[]) => void;

/** 'projects-changed' at most once a second, with the wider of the reasons that came meanwhile. */
function projectsChanged(emit: Emit): { push: (reason: unknown) => void; stop: () => void } {
  let sentAt = 0;
  let reason: string | null = null;
  let timer: ReturnType<typeof setTimeout> | undefined;
  const send = (): void => {
    timer = undefined;
    sentAt = Date.now();
    const sent = reason;
    reason = null;
    emit('projects-changed', [sent]);
  };
  return {
    push: (asked) => {
      reason = reason === 'project' || asked === 'project' ? 'project' : 'sessions';
      if (timer) return;
      const wait = PROJECTS_CHANGED_MS - (Date.now() - sentAt);
      if (wait <= 0) send();
      else timer = setTimeout(send, wait);
    },
    stop: () => {
      clearTimeout(timer);
    },
  };
}

function listeners(log: LinkParts['log']) {
  const all = new Set<(event: LinkEvent) => void>();
  const emit: Emit = (event, args) => {
    for (const listener of all) {
      try {
        listener({ event: event as DesktopEvent, args });
      } catch (err) {
        log.error(`[link] a listener of ${event} failed`, err);
      }
    }
  };
  const add = (listener: (event: LinkEvent) => void): (() => void) => {
    all.add(listener);
    return () => {
      all.delete(listener);
    };
  };
  return { emit, add };
}

/** The computer, as the engine sees one client of it: terminal output comes to `send`. */
function computerClient(name: string, emit: Emit) {
  return {
    device: { id: 'computer', name, publicKey: '', pairedAt: 0, lastSeenAt: null, takesSent: true },
    send: (message: { event: string; args: unknown[] }) => {
      emit(message.event, message.args);
    },
    bufferedAmount: () => 0,
  };
}

/** One of the computer's own handlers, as the window calls it: with the event of no window first. */
async function callHandler({ getHandler, choosing }: LinkParts, method: string, params: unknown[]): Promise<unknown> {
  const handler = Object.hasOwn(COMPUTER, method) ? getHandler(method) : null;
  if (!handler) throw new Error(`Not available on this computer: ${method}`);
  if (!ASKS_FOR_A_FILE.has(method)) return handler.fn({}, ...params);
  return choosing(String(params[0]), () => handler.fn({}));
}

function calls(parts: LinkParts, client: unknown): Pick<Link, 'request' | 'computer' | 'has'> {
  const { api } = parts;
  let methods: Set<string> | null = null;
  return {
    request: async <M extends RemoteMethod>(method: M, ...params: Params<M>): Promise<Result<M>> => {
      const answer = await api.call(method, copy(params), client);
      if ('error' in answer) throw new Error(answer.error);
      return copy(answer.result) as Result<M>;
    },
    computer: async <M extends ComputerMethod>(method: M, ...params: ComputerParams<M>): Promise<ComputerResult<M>> => {
      return copy(await callHandler(parts, method, copy(params as unknown[]))) as ComputerResult<M>;
    },
    has: (method) => (methods ??= new Set(api.capabilities())).has(method),
  };
}

export function createLink(parts: LinkParts): LocalLink {
  const { api, addSink, forPhones, onClientClosed, desktopName, log } = parts;
  const { emit, add } = listeners(log);
  const client = computerClient(desktopName, emit);
  const projects = projectsChanged(emit);
  const removeSink = addSink((channel, args) => {
    if (!api.forwardsEvent(channel)) return;
    if (channel === 'projects-changed') projects.push(args[0]);
    else emit(channel, copy(forPhones(channel, args)));
  });
  const close = (): void => {
    removeSink();
    projects.stop();
    onClientClosed(client);
  };
  return { link: { ...calls(parts, client), onEvent: add }, close };
}
