// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The Link over the engine of this process: the remote API is called as a phone calls it, with no network and no
// encryption, and what it takes and gives is copied as the wire would copy it, so the interface can never change the
// engine's own objects.
import type { Params, RemoteMethod, Result } from '@axiboard/shared/remote/contract';
import { DESKTOP } from '@axiboard/shared/send-model';
import { BrowserWindow } from '../electron/window';
import { COMPUTER, type ComputerMethod, type ComputerParams, type ComputerResult } from '../link/computer-methods';
import type { ComputerEvent, GitRunning, Link, LinkEvent } from '../link/link';
import { STOP_UPDATE } from '../link/window-wire';
import type { ComputerVoice, Desktop, LocalClientParts } from './desktop.cjs';
import type { GitRuns } from './git-running';
import { createLastOutput } from './last-output';
import { lspDoors } from './lsp-doors';
import { VOICE_DOORS } from './voice-doors';

/** Their handlers ask for a file in a dialog: the call's parameter answers it. */
const ASKS_FOR_A_FILE: ReadonlySet<string> = new Set<ComputerMethod>(['export-installers', 'import-installers', 'knowledge-import-traces-file']);

/** How long terminal output is gathered for the interface: no network is between them, so a key is seen at once. */
const BATCH_MS = 5;

/**
 * The events only the computer hears that the interface shows: what the app says it is doing; a file an agent's IDE tool
 * or open_in_axiboard opened, shown beside the session's terminal; a session or a project's tab open_in_axiboard asks for;
 * a file on screen that was written to; a session that continues another one; a session that still writes a plan's old
 * files; a project's note that was written to; the access of the phones as it changes; where an update of the program
 * is; a Claude account that came or went; an app outside Axiboard that changed; what a language server says; a change
 * of the opened files; what the voice was told, its plan, who may think for it and its local model.
 */
const COMPUTER_EVENTS: ReadonlySet<string> = new Set<ComputerEvent>([
  'status-update',
  'mcp-open-file',
  'open-in-app',
  'file-changed',
  'handoffs-changed',
  'project-plan-straggler',
  'project-note-changed',
  'project-tasks-changed',
  'claude-accounts-changed',
  'remote-access-status',
  'updater-event',
  'external-apps-changed',
  'lsp-message',
  'lsp-state',
  'opened-files-changed',
  'other-clis-changed',
  'voice-turns-changed',
  'voice-board-changed',
  'voice-thinkers-changed',
  'local-model-changed',
]);

/**
 * What a second window does not hear: open_in_axiboard and a command of the app that was asked for move the first window
 * alone, as they move the desktop's main one.
 */
const FIRST_WINDOW_ONLY: ReadonlySet<string> = new Set<ComputerEvent>(['open-in-app', 'place-folder-asked', 'app-command-asked']);

/**
 * Those main.ts sends to the page of its window alone: read_axiboard asks what the user has in front, the keyboard
 * shortcuts say when they change, and the voice asks for a command of the app.
 */
const PAGE_EVENTS: ReadonlySet<string> = new Set<ComputerEvent>(['place-folder-asked', 'language-servers-changed', 'draft-changed', 'shortcuts-changed', 'app-command-asked']);

/** As for a phone: 'projects-changed' comes several times a minute for each running session. */
const PROJECTS_CHANGED_MS = 1000;

export interface LinkParts extends Pick<LocalClientParts, 'api' | 'onClientClosed' | 'desktopName' | 'startOtherCli'>, Pick<Desktop, 'addSink' | 'getHandler' | 'forPhones' | 'firstSteps' | 'bypassNotice'> {
  log: { error: (...data: unknown[]) => void };
  /** Answers the next dialog for a file (electron/dialog.ts). */
  choosing: <T>(file: string, run: () => T) => T;
  /** Of a second window (engine/window-server.ts): the bytes that wait to be read by it. */
  buffered?: () => number;
  /** What the windows run on repositories, one for all of them (git-running.ts). */
  runs?: GitRuns;
  /** Gives up the download of a new version (electron/updater.ts). */
  stopUpdate?: (() => void) | undefined;
  /** The engine's door to the voice (voice-doors.ts). */
  voice?: ComputerVoice | undefined;
}

/** The same calls by name, as they come over a socket: what they take and give is the caller's to say. */
export interface RawCalls {
  request: (method: string, params: unknown[]) => Promise<unknown>;
  computer: (method: string, params: unknown[]) => Promise<unknown>;
  methods: () => string[];
}

export interface LocalLink {
  link: Link;
  raw: RawCalls;
  /** Lets go of the terminals and stops hearing the engine. */
  close: () => void;
}

/** As JSON over the wire: what JSON cannot say is gone. The type is the caller's word for it, as the contract's is. */
// eslint-disable-next-line @typescript-eslint/no-unnecessary-type-parameters -- the shape is the contract's: JSON.parse cannot say it
function overTheWire<T>(value: unknown): T {
  // eslint-disable-next-line @typescript-eslint/no-unsafe-assignment -- as above
  const wire: { value: T } = JSON.parse(JSON.stringify({ value }));
  return wire.value;
}

/** Whatever main.ts forwards is one of the events of the contract, or one of the computer's. */
const isEvent = (name: string): name is LinkEvent['event'] => name !== '';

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
    if (!isEvent(event)) return;
    for (const listener of all) {
      try {
        listener({ event, args });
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
function computerClient(name: string, emit: Emit, bufferedAmount: () => number) {
  return {
    device: { id: DESKTOP, name, publicKey: '', pairedAt: 0, lastSeenAt: null, takesSent: true },
    batchMs: BATCH_MS,
    send: (message: { event: string; args: unknown[] }) => {
      emit(message.event, message.args);
    },
    // What is far behind is dropped and read anew (terminal-fanout.ts); the first window has nothing between.
    bufferedAmount,
  };
}

type Handler = NonNullable<ReturnType<LinkParts['getHandler']>>;

function voiceOf({ voice }: LinkParts, channel: string): ComputerVoice {
  if (!voice) throw new Error(`Not available on this computer: ${channel}`);
  return voice;
}

/** Their handlers take only a page of the window, which the terminal is not: what is behind them is asked. */
const BEHIND: ReadonlyMap<string, (parts: LinkParts, params: unknown[]) => unknown> = new Map<ComputerMethod, (parts: LinkParts, params: unknown[]) => unknown>([
  // The window's open-terminal takes a CLI the user added from a window alone: the engine's own start for this interface.
  ['start-other-cli', ({ startOtherCli }, [id, place]) => startOtherCli(id, place)],
  ['get-first-steps', ({ firstSteps }) => firstSteps().show()],
  ['end-first-steps', ({ firstSteps }) => firstSteps().end()],
  ['get-bypass-notice', ({ bypassNotice }) => bypassNotice().isDue()],
  ['end-bypass-notice', ({ bypassNotice }) => bypassNotice().keep()],
  ...VOICE_DOORS.map(([channel, door]) => [channel, (parts: LinkParts, params: unknown[]) => door(voiceOf(parts, channel), params)] as const),
]);

/**
 * What a handler answers, called with the event of no window: one that asks which page calls it (isAppPage) refuses, as
 * it must. A synchronous channel of the window (ipcMain.on, sendSync) answers through that event.
 */
function answerOf({ kind, fn }: Handler, params: unknown[]): unknown {
  const event: { returnValue?: unknown } = {};
  const answer = fn(event, ...params);
  return kind === 'on' ? event.returnValue : answer;
}

/** One of the computer's own handlers, by its channel. */
function callHandler(parts: LinkParts, method: string, params: unknown[]): unknown {
  const behind = BEHIND.get(method);
  if (behind) return behind(parts, params);
  const { getHandler, choosing } = parts;
  const handler = Object.hasOwn(COMPUTER, method) ? getHandler(method) : null;
  if (!handler) throw new Error(`Not available on this computer: ${method}`);
  if (!ASKS_FOR_A_FILE.has(method)) return answerOf(handler, params);
  const [file, ...rest] = params;
  if (typeof file !== 'string' || file === '') throw new Error(`${method} needs a file`);
  return choosing(file, () => handler.fn({}, ...rest));
}

function rawCalls(parts: LinkParts, client: unknown): RawCalls {
  const { api } = parts;
  return {
    request: async (method, params) => {
      const answer = await api.call(method, params, client);
      if ('error' in answer) throw new Error(answer.error);
      return answer.result;
    },
    computer: async (method, params) => await callHandler(parts, method, params),
    methods: () => api.capabilities(),
  };
}

function calls(raw: RawCalls): Pick<Link, 'request' | 'computer' | 'has'> {
  let methods: Set<string> | null = null;
  return {
    request: async <M extends RemoteMethod>(method: M, ...params: Params<M>): Promise<Result<M>> => {
      return overTheWire<Result<M>>(await raw.request(method, overTheWire<unknown[]>(params)));
    },
    computer: async <M extends ComputerMethod>(method: M, ...params: ComputerParams<M>): Promise<ComputerResult<M>> => {
      return overTheWire<ComputerResult<M>>(await raw.computer(method, overTheWire<unknown[]>(params)));
    },
    has: (method) => {
      methods ??= new Set(raw.methods());
      return methods.has(method);
    },
  };
}

/** Hears what main.ts sends to its window's page, which here is the stand-in's (electron/window.ts). */
function hearPages(emit: Emit, isHeard: (channel: string) => boolean): () => void {
  const pages = BrowserWindow.getAllWindows().map((window) => window.webContents);
  const heard = (channel: string, args: unknown[]): void => {
    if (PAGE_EVENTS.has(channel) && isHeard(channel)) emit(channel, overTheWire<unknown[]>(args));
  };
  for (const page of pages) page.on('sent', heard);
  return () => {
    for (const page of pages) page.off('sent', heard);
  };
}

/** The calls of a window, what they run on repositories noted where that is kept. */
function noting(runs: GitRuns | undefined, raw: RawCalls, emit: Emit) {
  if (!runs) return { raw, leave: (): void => undefined, doors: {} };
  const own = runs.window(raw, emit);
  return { raw: own.raw, leave: own.leave, doors: { gitRunning: () => Promise.resolve(overTheWire<GitRunning[]>(runs.list())) } };
}

/** The stop of a download is the program's own call, as what runs on repositories is: a second window sends it by name. */
function stoppable(stop: LinkParts['stopUpdate'], raw: RawCalls): { raw: RawCalls; doors: Pick<Link, 'stopUpdate'> } {
  if (!stop) return { raw, doors: {} };
  const stopUpdate = (): Promise<void> => {
    stop();
    return Promise.resolve();
  };
  const computer: RawCalls['computer'] = (method, params) => (method === STOP_UPDATE ? stopUpdate() : raw.computer(method, params));
  return { raw: { ...raw, computer }, doors: { stopUpdate } };
}

/** The view of the voice is on screen, or left it: the first window's alone, which has that view. */
function voiceShownOf({ voice, buffered }: LinkParts): Pick<Link, 'voiceShown'> {
  if (!voice || buffered) return {};
  return { voiceShown: (isShown) => (isShown ? voice.opened() : voice.closed()) };
}

export function createLink(parts: LinkParts): LocalLink {
  const { api, addSink, forPhones, onClientClosed, desktopName, log, buffered, runs } = parts;
  const { emit, add } = listeners(log);
  const client = computerClient(desktopName, emit, buffered ?? (() => 0));
  const projects = projectsChanged(emit);
  const isHeard = (channel: string): boolean => !buffered || !FIRST_WINDOW_ONLY.has(channel);
  const lastOutput = createLastOutput((sessionId, output) => emit('session-last-output', [sessionId, output]));
  const removeSink = addSink((channel, args) => {
    // Every window has a sink: the first one's alone hears for all of them.
    if (!buffered) runs?.hear(channel, args);
    lastOutput(channel, args);
    if (COMPUTER_EVENTS.has(channel)) {
      if (isHeard(channel)) emit(channel, overTheWire<unknown[]>(args));
      return;
    }
    if (!api.forwardsEvent(channel)) return;
    if (channel === 'projects-changed') projects.push(args[0]);
    else emit(channel, overTheWire<unknown[]>(forPhones(channel, args)));
  });
  const stopPages = hearPages(emit, isHeard);
  // A window's language servers end with it.
  const lsp = lspDoors(parts.getHandler);
  const noted = noting(runs, rawCalls({ ...parts, getHandler: lsp.getHandler }, client), emit);
  const { raw, doors } = stoppable(parts.stopUpdate, noted.raw);
  const close = (): void => {
    noted.leave();
    lsp.close();
    removeSink();
    stopPages();
    projects.stop();
    onClientClosed(client);
  };
  return { link: { ...calls(raw), ...noted.doors, ...doors, ...voiceShownOf(parts), onEvent: add }, raw, close };
}
