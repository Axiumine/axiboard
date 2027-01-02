// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What stands between the channels of GitHub and GitLab (ipc/github.ts, ipc/gitlab.ts) and who asks them, a window, a phone
// or the Overview, so that all of them are answered from the same place:
//
// - a call that names no remote gets the one the user chose for that repository (overview/remotes.ts);
// - the lists that a tab of the Git view and the Overview both show are kept a minute. Who can do with an answer that old
//   says so, with `maxAge` in milliseconds among its options: the Overview, and a tab when it opens. Any other call asks
//   the service again, and what it hears is kept for the others. An answer that failed is not kept;
// - a change made through the app forgets them all, and is told to the Overview, whose readers list these channels among their
//   events. One that no list shows, such as a file marked as viewed, does neither.
import type { ForgeName } from '../../shared/src/remote/dto-overview';
import { normalizeFilter } from '../../shared/src/gitlab-issue-filter';
import { fieldsOf, isRecord } from '../common/unknown-values';
import type { Handler } from './ipc-registry';
import type { IpcMainLike } from './ipc/handler-types';

const KEPT_MS = 60_000;
const KEPT_CHANNELS = new Set(['get-pull-requests', 'get-issues', 'get-actions-runs', 'get-actions-deployments', 'get-gitlab-merge-requests', 'get-gitlab-issues']);
/** What a call may say or leave out alike. */
const DEFAULTS: Readonly<Record<string, unknown>> = { page: 1, perPage: 25 };

export interface ForgeAnswersDeps {
  chosenRemote: (projectId: string, service: ForgeName, folder: string) => string | null;
  /** Something of the project was changed on the service, through this channel. */
  edited: (channel: string, projectId: string) => void;
}

let deps: ForgeAnswersDeps | null = null;

export function connectForgeAnswers(next: ForgeAnswersDeps | null): void {
  deps = next;
}

/** What a channel is asked of a folder of a project. */
interface Question {
  channel: string;
  projectId: string;
  folder: string;
  opts: Record<string, unknown>;
}

interface Entry {
  at: number;
  answer: Promise<unknown>;
}

const kept = new Map<string, Entry>();

/** One text for the calls that ask the same: a phone names the state of GitLab's issues alone, a window the whole filter. */
function keyOf({ channel, projectId, folder, opts: given }: Question): string {
  const opts = 'filter' in given ? { ...given, filter: normalizeFilter(given['filter']) } : given;
  const said = Object.keys(opts).filter((name) => ![null, undefined, '', DEFAULTS[name]].includes(opts[name]));
  said.sort((a, b) => a.localeCompare(b));
  return JSON.stringify([channel, projectId, folder, said.map((name) => [name, opts[name]])]);
}

function dropOld(now: number): void {
  for (const [key, { at }] of kept) if (Math.abs(now - at) >= KEPT_MS) kept.delete(key);
}

const isGood = (answer: unknown): boolean => isRecord(answer) && !answer['error'] && answer['ok'] !== false;

/** Asks the service, and keeps what it says. */
function askNow(question: Question, call: () => unknown): Promise<unknown> {
  const now = Date.now();
  dropOld(now);
  const key = keyOf(question);
  const entry: Entry = { at: now, answer: Promise.resolve(call()) };
  kept.set(key, entry);
  const settle = (answer: unknown): void => {
    if (kept.get(key) !== entry) return;
    if (!isGood(answer)) {
      kept.delete(key);
      return;
    }
    // The usual remote has a name too, which a tab knows once it has read it.
    const { remote } = fieldsOf(answer);
    if (typeof remote === 'string' && !question.opts['remote']) kept.set(keyOf({ ...question, opts: { ...question.opts, remote } }), entry);
  };
  entry.answer.then(settle, () => {
    settle(null);
  });
  return entry.answer;
}

function answer(question: Question, maxAge: number, call: () => unknown): unknown {
  if (!KEPT_CHANNELS.has(question.channel)) return call();
  const known = maxAge > 0 ? kept.get(keyOf(question)) : undefined;
  const age = known ? Date.now() - known.at : 0;
  return known && age >= 0 && age < Math.min(maxAge, KEPT_MS) ? known.answer : askNow(question, call);
}

// nosemgrep: ajinabraham.njsscan.dos.regex_dos.regex_dos -- an anchored prefix of the app's own channel names, with nothing repeated
const serviceOf = (channel: string, opts: Record<string, unknown>): ForgeName => (/^(?:get|edit|save)-gitlab-/.test(channel) || opts['forge'] === 'gitlab' ? 'gitlab' : 'github');

/** The kinds of a change that no list shows (pull-request-edits.ts and the others like it). */
const QUIET_KIND = /^(?:un)?(?:viewed|react|resolve)$|^(?:comment|note|thread)-|^reply$/;

// nosemgrep: ajinabraham.njsscan.dos.regex_dos.regex_dos -- anchored fixed words, with nothing repeated
const isEdit = (channel: string, { kind }: Record<string, unknown>): boolean => /^(?:edit|run)-/.test(channel) && !(typeof kind === 'string' && QUIET_KIND.test(kind));

async function edit({ channel, projectId }: Question, call: () => unknown): Promise<unknown> {
  kept.clear();
  try {
    return await call();
  } finally {
    // And what was read while it was being made.
    kept.clear();
    deps?.edited(channel, projectId);
  }
}

/** The handler of a channel, whose calls start with the project and one of its folders, behind all this. */
function through(channel: string, handler: Handler): Handler {
  return (event, ...args) => {
    const [projectId, folder, given, ...rest] = args;
    if (typeof projectId !== 'string' || typeof folder !== 'string') return handler(event, ...args);
    const { maxAge, ...opts } = fieldsOf(given);
    const remote = opts['remote'] ? null : deps?.chosenRemote(projectId, serviceOf(channel, opts), folder);
    const question: Question = { channel, projectId, folder, opts: remote ? { ...opts, remote } : opts };
    // As it was given, when nothing in it changed.
    const said = maxAge === undefined && !remote ? given : question.opts;
    const call = (): unknown => handler(event, projectId, folder, said, ...rest);
    if (isEdit(channel, opts)) return edit(question, call);
    return answer(question, typeof maxAge === 'number' ? maxAge : 0, call);
  };
}

/** Where the channels of GitHub and GitLab are registered. */
export function forgeIpc(ipcMain: IpcMainLike): IpcMainLike {
  return {
    handle: (channel, listener) =>
      ipcMain.handle(
        channel,
        through(channel, (...args) => Reflect.apply(listener, undefined, args) as unknown),
      ),
    on: (channel, listener) => ipcMain.on(channel, listener),
  };
}
