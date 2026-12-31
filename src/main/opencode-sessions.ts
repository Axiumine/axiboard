// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What Axiboard asks OpenCode's shared service about a session
// (opencode-service.js): it creates a new one, puts or takes away the
// instructions for Axiboard's tools, checks and sets its model and effort,
// tells what it does, stops it with its subagents (design 5c), and sends it the
// line that wakes it for a squad's message (design 8).
//
// The instructions of the MCP connection never reach the model (client-mcp
// report, point 6). An entry of the session's own instructions does, from its
// first request on. It is kept in OpenCode's database, not in a file of the
// user's. A subagent does not get it.
//
// OpenCode accepts any model and effort without a word: an unknown effort
// silently becomes the default, and an unknown model leaves the first prompt
// unsent. So the names are checked against the folder's list of models first.
// The lists of models, of pending permission requests and of forms (questions)
// name the folder, as OpenCode's own client does, and so do the creation and
// the instructions: OpenCode answers those for that folder only. The other
// requests about a session name none: the list of the sessions that run, and a
// session's own route, answer for the whole service.
//
// A session's subagents are found from the sessions that run (OpenCode's active
// list has every session that works or waits for the user), by going up each
// one's parents: OpenCode keeps every subagent ever made, and a session's
// history can hold hundreds of them.

import { isList } from '../common/unknown-values';
import { BAD_EFFORT, BAD_MODEL, creationModel, dataOf, isAskedFor, isDone, isGiven, isObject, isSessionData, listedChoice, listedModels, modelOf, nameOf, refused, textOf, withEffort, wrongName, type Choice, type ListedModel, type SessionData } from './opencode-sessions-data';

export { newMessageId } from './opencode-sessions-data';
export type { Choice } from './opencode-sessions-data';

export const INSTRUCTIONS_ENTRY = 'axiboard';
/** The entry with the text of the session's agent. */
export const AGENT_ENTRY = 'axiboard-agent';
// What a read-only session may not use. It helps and is no barrier: MCP tools and fetch still pass.
const READ_ONLY = ['edit', 'shell'].map((action) => ({ action, resource: '*', effect: 'deny' }));
export const SESSION_ID = /^ses_[0-9A-Za-z]{1,64}$/;
const MESSAGE_ID = /^msg_[0-9A-Za-z]{1,64}$/;

/** What the sessions use of createOpencodeService's service. */
interface SessionService {
  request(method: string, path: string, options?: { directory?: string; body?: unknown; signal?: AbortSignal | undefined }): Promise<{ status: number; body: unknown }>;
}

interface Timers {
  setTimeout(callback: () => void, ms: number): unknown;
  clearTimeout?(timer: unknown): void;
  now(): number;
}

type Failure = { ok: false; error: string };
type Done = { ok: true } | Failure;

interface Walk {
  depthOf(other: unknown): Promise<number>;
}

// Right after the service starts, its list of models may not be complete yet.
const MODEL_WAIT_MS = 3000;
const MODEL_RETRY_MS = 250;
// A stop interrupts what runs, waits, and looks again: a subagent that ends can
// wake its session. Two quiet looks in a row after an interrupt confirm it.
const STOP_LOOKS = 8;
const STOP_SETTLE_MS = 500;
const STOP_TIME_LIMIT_MS = 20_000;
const STATE_TIME_LIMIT_MS = 10_000;
// More sessions running at once, or levels of subagents, than OpenCode makes: not a list to trust.
const MAX_RUNNING = 200;
const MAX_DEPTH = 20;
export const NOT_CHECKED = 'not checked';

/** What the service did not answer, or not in a form to trust, while the subagents are looked for. */
class Unreadable extends Error {}

interface Sessions {
  service: SessionService;
  timers: Timers;
}

interface CreateOptions {
  id: unknown;
  directory: string;
  model?: unknown;
  variant?: unknown;
  signal?: AbortSignal;
}

type ChooseOptions = {
  id: unknown;
  directory: string;
  model?: unknown;
  variant?: unknown;
  waitMs?: number;
} & Partial<{ isNew: boolean | undefined; signal: AbortSignal | undefined }>;

const sleep = ({ timers }: Sessions, ms: number): Promise<void> =>
  new Promise<void>((resolve) => {
    timers.setTimeout(resolve, ms);
  });
/** A wait that ends early when `signal` is aborted, and at once when it already is. */
const pause = ({ timers }: Sessions, ms: number, signal?: AbortSignal): Promise<void> =>
  new Promise<void>((resolve) => {
    if (signal?.aborted) {
      resolve();
      return;
    }
    const timer = timers.setTimeout(done, ms);
    function done() {
      timers.clearTimeout?.(timer);
      signal?.removeEventListener('abort', done);
      resolve();
    }
    signal?.addEventListener('abort', done);
  });

/**
 * Create a new session under `id`, in `directory`, with its model and effort
 * (`variant`, which OpenCode keeps in the model) when they are given: one
 * POST, never repeated. OpenCode answers with the session in `data`. Resolves
 * { ok: true } when that is the session asked for, with those values.
 */
async function create({ service }: Sessions, { id, directory, model, variant, signal }: CreateOptions): Promise<Done> {
  if (!SESSION_ID.test(String(id))) return { ok: false, error: 'not an OpenCode session id' };
  const chosen = creationModel(model, variant);
  if ('error' in chosen) return { ok: false, error: chosen.error };
  const body = { id, location: { directory }, ...(chosen.model && { model: chosen.model }) };
  const { status, body: answer } = await service.request('POST', '/api/session', { directory, body, signal });
  if (status !== 200) return { ok: false, error: `the service answered ${status} to the creation` };
  return isAskedFor(dataOf(answer), id, chosen.model) ? { ok: true } : { ok: false, error: 'the service created another session than the one asked for' };
}

interface InstructionEntry {
  id: unknown;
  directory: string;
  text: string | null;
  signal: AbortSignal | undefined;
  name?: string | undefined;
}

/** Deny a session the edits and the shell. OpenCode's route takes no folder. */
async function restrict({ service }: Sessions, id: unknown): Promise<Done> {
  if (!SESSION_ID.test(String(id))) return { ok: false, error: 'not an OpenCode session id' };
  const { status } = await service.request('PATCH', `/api/session/${String(id)}`, { body: { permissions: READ_ONLY } });
  return isDone(status) ? { ok: true } : { ok: false, error: `the service answered ${status} to the permissions` };
}

/** Put `text` as an entry of the session's instructions (the one for the tools, unless `name` says), or take it away with null. */
async function setInstructions({ service }: Sessions, { id, directory, text, signal, name = INSTRUCTIONS_ENTRY }: InstructionEntry): Promise<Done> {
  if (!SESSION_ID.test(String(id))) return { ok: false, error: 'not an OpenCode session id' };
  const entry = `/api/experimental/session/${String(id)}/instructions/entries/${name}`;
  const { status } = text === null ? await service.request('DELETE', entry, { directory, signal }) : await service.request('PUT', entry, { directory, body: { value: text }, signal });
  const isDone = (status >= 200 && status < 300) || (text === null && status === 404);
  return isDone ? { ok: true } : { ok: false, error: `the service answered ${status} to the instructions` };
}

// --- Model and effort ---

/** The folder's models, as [{ id: "provider/model", variants: [effort] }], or null when the service does not say. */
async function models({ service }: Sessions, directory: string, { signal }: { signal?: AbortSignal | undefined } = {}): Promise<ListedModel[] | null> {
  const { status, body } = await service.request('GET', '/api/model', { directory, signal });
  const data = dataOf(body);
  return status === 200 && isList(data) ? listedModels(data) : null;
}

/** The model a session without one of its own uses in a folder, as "provider/model", or null. */
async function defaultModel({ service }: Sessions, directory: string): Promise<string | null> {
  const { status, body } = await service.request('GET', '/api/model/default', { directory });
  return status === 200 ? nameOf(dataOf(body)) : null;
}

/** A session as OpenCode has it, or null. */
async function sessionInfo({ service }: Sessions, id: unknown): Promise<SessionData | null> {
  if (!SESSION_ID.test(String(id))) return null;
  const { status, body } = await service.request('GET', `/api/session/${String(id)}`);
  const data = dataOf(body);
  return status === 200 && isSessionData(data) && data.id === id ? data : null;
}

/** The folder's list of models, asked again for `waitMs` while `asked` is not in it; null when the service has none. */
async function listWith(sessions: Sessions, asked: string | undefined, { directory, waitMs, signal }: { directory: string; waitMs: number; signal: AbortSignal | undefined }): Promise<ListedModel[] | null> {
  const { timers } = sessions;
  const giveUpAt = timers.now() + waitMs;
  for (;;) {
    const list = await models(sessions, directory, { signal });
    const isThere = list && (!asked || list.some((listedModel) => listedModel.id === asked));
    if (isThere || signal?.aborted || timers.now() >= giveUpAt) return list;
    await sleep(sessions, Math.min(MODEL_RETRY_MS, giveUpAt - timers.now()));
  }
}

/** The model a choice is about: the one asked for, else the session's own, else (or for a new one) the folder's. */
async function modelFor(sessions: Sessions, { id, directory, isNew }: Pick<ChooseOptions, 'id' | 'directory' | 'isNew'>, asked: string | undefined): Promise<string | null> {
  let name: string | null = asked ?? null;
  if (!name && !isNew) name = nameOf((await sessionInfo(sessions, id))?.model);
  return name || defaultModel(sessions, directory);
}

/**
 * The model and effort to set, checked against the folder's list: { ok:
 * true, model, variant }, or { ok: false, error } with `refusal`, the sentence
 * for whoever chose, when a name they gave is wrong. An effort alone is for
 * the session's own model, or the folder's for a new one. The list is asked
 * again for `waitMs` while the model is not in it. Nothing is changed.
 */
async function choose(sessions: Sessions, { id, directory, isNew, model, variant, waitMs = MODEL_WAIT_MS, signal }: ChooseOptions): Promise<Choice> {
  if (!isGiven(model) && !isGiven(variant)) return { ok: true, model: undefined, variant: undefined };
  const wrong = wrongName(model, variant);
  if (wrong) return wrong;
  const [asked, effort] = [textOf(model), textOf(variant)];
  const list = await listWith(sessions, asked, { directory, waitMs, signal });
  if (!list) return refused('the service did not list its models');
  const name = await modelFor(sessions, { id, directory, isNew }, asked);
  if (!name) return refused('there is no model to set the effort of');
  return listedChoice(list, name, { asked, effort });
}

/** Does the session have this model now, and this effort when one is given? */
async function hasModel(sessions: Sessions, id: unknown, model: unknown, variant: unknown): Promise<boolean> {
  const now = (await sessionInfo(sessions, id))?.model;
  return nameOf(now) === model && (!isGiven(variant) || now?.variant === variant);
}

/** Set a session's model and effort with one request, then read them back. OpenCode's route takes no folder. */
async function setModel(sessions: Sessions, id: unknown, { model, variant }: { model?: unknown; variant?: unknown } = {}): Promise<Done> {
  if (!SESSION_ID.test(String(id))) return { ok: false, error: 'not an OpenCode session id' };
  const named = modelOf(model);
  if (!named) return { ok: false, error: BAD_MODEL };
  const wanted = withEffort(named, variant);
  if (!wanted) return { ok: false, error: BAD_EFFORT };
  const { status } = await sessions.service.request('POST', `/api/session/${String(id)}/model`, { body: { model: wanted } });
  if (!isDone(status)) return { ok: false, error: `the service answered ${status} to the model` };
  return (await hasModel(sessions, id, model, variant)) ? { ok: true } : { ok: false, error: 'the session does not have the model asked for' };
}

// --- What a session does ---

/** The ids of the sessions that run now, or wait for the user, in the whole service; null when it does not say. */
async function activeIds({ service }: Sessions, signal?: AbortSignal): Promise<Set<string> | null> {
  const { status, body } = await service.request('GET', '/api/session/active', { signal });
  const data = dataOf(body);
  return status === 200 && isObject(data) ? new Set(Object.keys(data)) : null;
}

/**
 * Which sessions are `id`'s own or its subagents', at any level: depthOf(other)
 * is 0 for `id`, its level under `id`, or -1 when it is not under it (no parent
 * left, gone, going round, or under one that `spare` names). It throws
 * Unreadable when a parent cannot be read, or the chain is longer than any.
 * Each parent is asked once: it never changes.
 */
function familyWalk({ service }: Sessions, id: unknown, { spare = () => false, signal, isLate }: { spare?: ((sessionId: string) => boolean) | undefined; signal?: AbortSignal | undefined; isLate: () => boolean }): Walk {
  const parents = new Map<string, string | null | undefined>(); // session → its parent, null for a main one, undefined when it is gone
  async function parentOf(sessionId: string): Promise<string | null | undefined> {
    if (parents.has(sessionId)) return parents.get(sessionId);
    if (isLate()) throw new Unreadable('too late');
    const { status, body } = await service.request('GET', `/api/session/${sessionId}`, { signal });
    let parent: string | null | undefined;
    const data = dataOf(body);
    if (status === 404) parent = undefined;
    else if (status === 200 && isSessionData(data) && data.id === sessionId) parent = typeof data.parentID === 'string' ? data.parentID : null;
    else throw new Unreadable(`the service answered ${status} for a session`);
    parents.set(sessionId, parent);
    return parent;
  }
  async function depthOf(other: unknown): Promise<number> {
    const seen = new Set<string>();
    let current: unknown = other;
    for (let depth = 0; depth <= MAX_DEPTH; depth++) {
      if (current === id) return depth;
      if (typeof current !== 'string' || !SESSION_ID.test(current) || seen.has(current) || spare(current)) return -1;
      seen.add(current);
      current = await parentOf(current);
    }
    throw new Unreadable('a chain longer than any');
  }
  return { depthOf };
}

/** What a folder waits for the user with: its pending permission requests or forms, or null. */
async function pending({ service }: Sessions, path: string, directory: string): Promise<unknown[] | null> {
  const { status, body } = await service.request('GET', path, { directory });
  const data = dataOf(body);
  return status === 200 && Array.isArray(data) ? data : null;
}

const deadlineIn = ({ timers }: Sessions, ms: number): (() => boolean) => {
  const end = timers.now() + ms;
  return () => timers.now() > end;
};

/** What runs in the service and what waits in the folder for the user; null when it does not say all of it in a list to trust. */
async function runningAndWaiting(sessions: Sessions, directory: string): Promise<{ active: Set<string>; waiting: unknown[] } | null> {
  const active = await activeIds(sessions);
  if (!active || active.size > MAX_RUNNING) return null;
  const permissions = await pending(sessions, '/api/permission/request', directory);
  if (!permissions) return null;
  const forms = await pending(sessions, '/api/form', directory);
  return forms && { active, waiting: [...permissions, ...forms] };
}

/** What the session's family does, of all that runs and waits. */
async function familyState(walk: Walk, { active, waiting }: { active: Set<string>; waiting: unknown[] }, isLate: () => boolean): Promise<string> {
  const isOurs = async (sessionId: unknown): Promise<boolean> => (await walk.depthOf(sessionId)) >= 0;
  for (const item of waiting) if (isObject(item) && (await isOurs(item.sessionID))) return 'waiting';
  for (const running of active) if (await isOurs(running)) return 'working';
  return isLate() ? 'unknown' : 'idle';
}

/**
 * What a session does, its subagents included: 'waiting' when one of them
 * waits for a permission or an answer, else 'working' while one runs, else
 * 'idle'. Anything the service does not answer is 'unknown', never idle.
 */
async function state(sessions: Sessions, id: unknown, directory: string): Promise<string> {
  if (!SESSION_ID.test(String(id))) return 'unknown';
  const isLate = deadlineIn(sessions, STATE_TIME_LIMIT_MS);
  const seen = await runningAndWaiting(sessions, directory);
  if (!seen) return 'unknown';
  try {
    return await familyState(familyWalk(sessions, id, { isLate }), seen, isLate);
  } catch (err) {
    if (err instanceof Unreadable) return 'unknown';
    throw err;
  }
}

/** How many of these automations are active, and the session's or one of its subagents'. */
async function activeInFamily(walk: Walk, automations: unknown[]): Promise<number> {
  let count = 0;
  for (const automation of automations) {
    if (isObject(automation) && automation.status === 'active' && (await walk.depthOf(automation.sessionID)) >= 0) count += 1;
  }
  return count;
}

/** How many automations of the session and its subagents are active in the folder's project, or 'not checked'. */
async function automationsOf({ service }: Sessions, walk: Walk, directory: string | null, signal?: AbortSignal): Promise<number | string> {
  if (!directory || signal?.aborted) return NOT_CHECKED;
  const { status, body } = await service.request('GET', `/api/experimental/automation?directory=${encodeURIComponent(directory)}`, { signal });
  const data = dataOf(body);
  if (status !== 200 || !isList(data)) return NOT_CHECKED;
  try {
    return await activeInFamily(walk, data);
  } catch (err) {
    if (err instanceof Unreadable) return NOT_CHECKED;
    throw err;
  }
}

/** Of the sessions that run, those of the session's family, the deepest first; null when they cannot be told. */
async function runningIn(sessions: Sessions, walk: Walk, signal?: AbortSignal): Promise<string[] | null> {
  const active = await activeIds(sessions, signal);
  if (!active || active.size > MAX_RUNNING) return null;
  const running: Array<{ sessionId: string; depth: number }> = [];
  try {
    for (const sessionId of active) {
      const depth = await walk.depthOf(sessionId);
      if (depth >= 0) running.push({ sessionId, depth });
    }
  } catch (err) {
    if (err instanceof Unreadable) return null;
    throw err;
  }
  return running.toSorted((a, b) => b.depth - a.depth).map((entry) => entry.sessionId);
}

/**
 * Interrupts what runs of the family and looks again, until it was seen to be quiet or the looks run out.
 * `isReadable` is false when what runs could not be told.
 */
async function quieten(sessions: Sessions, walk: Walk, { isLate, signal }: { isLate: () => boolean; signal: AbortSignal | undefined }): Promise<{ stopped: boolean; isReadable: boolean }> {
  let hasInterrupted = false;
  let quietLooks = 0;
  for (let look = 0; look < STOP_LOOKS && !isLate(); look++) {
    const running = await runningIn(sessions, walk, signal);
    if (!running || isLate()) return { stopped: false, isReadable: !!running };
    quietLooks = running.length ? 0 : quietLooks + 1;
    // Two quiet looks in a row confirm a stop after an interrupt; one does when nothing had to be interrupted.
    if (quietLooks > Number(hasInterrupted)) return { stopped: true, isReadable: true };
    hasInterrupted ||= running.length > 0;
    if (!(await interruptAll(sessions, running, signal))) break;
    if (look < STOP_LOOKS - 1) await pause(sessions, STOP_SETTLE_MS, signal);
  }
  return { stopped: false, isReadable: true };
}

/**
 * Stop a session and its subagents: interrupt whatever of them runs, the
 * deepest first, and look again until all are idle, a limited number of
 * times. { stopped, automations }: stopped only when that was seen, and the
 * automations they created that are still active, or 'not checked'. Nothing
 * is deleted, and what `spare` names is not stopped (a session Axiboard
 * started, and what runs under it). Once `signal` is aborted, nothing more is
 * asked, and the stop is not confirmed.
 */
async function stop(sessions: Sessions, id: unknown, directory: string | null, { spare, signal }: { spare?: (sessionId: string) => boolean; signal?: AbortSignal } = {}): Promise<{ stopped: boolean; automations: number | string }> {
  if (!SESSION_ID.test(String(id))) return { stopped: false, automations: NOT_CHECKED };
  const isLimit = deadlineIn(sessions, STOP_TIME_LIMIT_MS);
  const isLate = () => !!signal?.aborted || isLimit();
  const walk = familyWalk(sessions, id, { spare, signal, isLate });
  const { stopped, isReadable } = await quieten(sessions, walk, { isLate, signal });
  if (isLate()) return { stopped: false, automations: NOT_CHECKED };
  return { stopped, automations: isReadable ? await automationsOf(sessions, walk, directory, signal) : NOT_CHECKED };
}

/** Interrupt each; a session that is gone is not running. False when one cannot be. */
async function interruptAll({ service }: Sessions, ids: string[], signal?: AbortSignal): Promise<boolean> {
  for (const member of ids) {
    const { status } = await service.request('POST', `/api/session/${member}/interrupt`, { signal });
    if (status !== 200 && status !== 404) return false;
  }
  return true;
}

// --- The wake of a squad's message (design 8) ---

/**
 * Send `text` to the session as a message of the user's, under `messageId`:
 * 'sent' once OpenCode has it, 'failed' when it refused it, 'unknown' when
 * its answer did not come. OpenCode keeps one message per id: the same id
 * may be sent again. Like the other routes of a session, it names no folder.
 */
async function prompt({ service }: Sessions, id: unknown, text: string, messageId: unknown): Promise<string> {
  if (!SESSION_ID.test(String(id)) || !MESSAGE_ID.test(String(messageId))) return 'failed';
  const { status } = await service.request('POST', `/api/session/${String(id)}/prompt`, { body: { id: messageId, text } });
  if (isDone(status)) return 'sent';
  return status === 0 || status >= 500 ? 'unknown' : 'failed';
}

/**
 * Is the message with this id in the session: 'found' in its inbox (not read
 * by the agent yet) or among its messages, 'missing', or 'unknown' when the
 * service does not say. The inbox comes first: a message leaves it for the list.
 */
async function findPrompt({ service }: Sessions, id: unknown, messageId: unknown): Promise<string> {
  if (!SESSION_ID.test(String(id)) || !MESSAGE_ID.test(String(messageId))) return 'unknown';
  const inbox = await service.request('GET', `/api/session/${String(id)}/inbox`);
  const inboxData = dataOf(inbox.body);
  const waiting = inbox.status === 200 && isList(inboxData) ? inboxData : null;
  if (waiting?.some((item) => isObject(item) && item.id === messageId)) return 'found';
  const { status } = await service.request('GET', `/api/session/${String(id)}/message/${String(messageId)}`);
  if (status === 200) return 'found';
  return status === 404 && waiting ? 'missing' : 'unknown';
}

/**
 *   service   opencode-service.js's
 *   timers    { setTimeout, now }, unless a test says otherwise
 */
export function createOpencodeSessions({ service, timers = { setTimeout, clearTimeout, now: Date.now } }: { service: SessionService; timers?: Timers }) {
  const sessions: Sessions = { service, timers };
  return {
    create: (options: CreateOptions) => create(sessions, options),
    setInstructions: (id: unknown, directory: string, text: string | null, { signal, name }: { signal?: AbortSignal; name?: string } = {}) => setInstructions(sessions, { id, directory, text, signal, name }),
    restrict: (id: unknown) => restrict(sessions, id),
    models: (directory: string, options?: { signal?: AbortSignal }) => models(sessions, directory, options),
    choose: (options: ChooseOptions) => choose(sessions, options),
    setModel: (id: unknown, _directory: string, wanted?: { model?: unknown; variant?: unknown }) => setModel(sessions, id, wanted),
    state: (id: unknown, directory: string) => state(sessions, id, directory),
    stop: (id: unknown, directory: string | null, options?: { spare?: (sessionId: string) => boolean; signal?: AbortSignal }) => stop(sessions, id, directory, options),
    prompt: (id: unknown, _directory: string, text: string, messageId: unknown) => prompt(sessions, id, text, messageId),
    findPrompt: (id: unknown, _directory: string, messageId: unknown) => findPrompt(sessions, id, messageId),
  };
}
