// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What the app does while an OpenCode session waits in its launch script (opencode-launch.ts says when and
// why): the folder's connection, the model and effort, the new session, its instructions, then `ready`.

import fs from 'fs';
import path from 'path';
import type { Choice } from './opencode-sessions';

// The app's own deadlines, inside the script's waits (3 s and 10 s).
export const OPTIONAL_DEADLINE_MS = 2500;
export const REQUIRED_DEADLINE_MS = 9500;
const STATE_WAIT_MS = 30_000; // for the user's shell to start, and the script with it
const STATE_POLL_MS = 50;
const RETRY_MS = 100;
// How long the list of models may be waited for, when it does not have the chosen one yet.
const CHOICE_WAIT_MS = 3000;
// The code graph's server (opencode-graph.js) is waited for as long as an optional start waits at most,
// and `ready` comes this long before that: it never delays a start more, nor makes it fail.
const GRAPH_SPARE_MS = 100;
const MAX_STATE_BYTES = 4096;

// --- What the app does meanwhile ---

// Why nothing is prepared when the script does not wait (see the top of opencode-launch.ts).
const NOT_WAITING = {
  unknown: 'the launch script could not tell the version of OpenCode',
  unstarted: "the launch script did not start OpenCode's service",
  plain: "the user's shell runs its own opencode, without the launch script",
} as const;

/** What the script says it did. */
type Kind = 'recent' | 'old' | keyof typeof NOT_WAITING;
type LaunchState = { stateHome: string; kind: Kind };

const isKind = (kind: string): kind is Kind => kind === 'recent' || kind === 'old' || Object.hasOwn(NOT_WAITING, kind);

/** What the script (or the command, for `plain`) wrote: { stateHome, kind }, or null when it is not that. */
function parseState(text: unknown): LaunchState | null {
  if (typeof text !== 'string' || text.length > MAX_STATE_BYTES) return null;
  const [stateHome = '', kind = ''] = text.split('\n');
  if (!path.isAbsolute(stateHome) || stateHome.includes('\0') || !isKind(kind)) return null;
  return { stateHome, kind };
}

/** What the session's agent asks of it: its instructions, or null to take them away, and whether it only reads. */
export interface AgentEntry {
  text: string | null;
  readOnly: boolean;
}

export interface PrepareOptions {
  launchFolder: string;
  openCodeId: string;
  directory: string;
  isNew?: boolean | undefined;
  tools?: boolean;
  graph?: boolean;
  model?: string | undefined;
  variant?: string | undefined;
  asked?: { model?: string | undefined; variant?: string | undefined } | null;
  isChecked?: boolean;
  checkedIn?: string | null;
  agent?: AgentEntry;
  deadlineMs: number;
  signal?: AbortSignal;
}

export type StepResult = { ok: true } | { ok: false; error: string; refusal?: string };

export type ChooseResult = Choice;

/** A model and effort, given or not. */
type Wanted = { model: string | undefined; variant: string | undefined };

/** The part of the connection (opencode-service, opencode-sessions, opencode-mcp-host) that is used here. */
export interface PrepareLink {
  service: {
    discover: () => Promise<{ ok: boolean }> | { ok: boolean };
    supportsClientMcp: () => Promise<string> | string;
  };
  sessions: {
    choose: (options: { id: string; directory: string } & Partial<Wanted & { isNew: boolean | undefined; waitMs: number; signal: AbortSignal | undefined }>) => Promise<ChooseResult>;
    state: (id: string, directory: string) => Promise<string> | string;
    setModel: (id: string, directory: string, choice: Partial<Wanted>) => Promise<StepResult>;
    create: (options: { id: string; directory: string } & Partial<Wanted>) => Promise<StepResult>;
    setInstructions: (id: string, directory: string, text: string) => Promise<StepResult>;
    setAgent: (id: string, directory: string, text: string | null) => Promise<StepResult>;
    restrict: (id: string) => Promise<StepResult>;
  };
  attach: (directory: string) => string | null;
  ready: (folder: string) => Promise<unknown>;
  instructions: (folder: string) => Promise<string>;
  tooOld: () => void;
  graph: (folder: string) => Promise<unknown>;
}

export interface Timers {
  now: () => number;
  setTimeout: (callback: () => void, ms: number) => NodeJS.Timeout;
  clearTimeout: (timer: NodeJS.Timeout) => void;
}

export interface PrepareDeps {
  fs?: Pick<typeof fs, 'readFileSync' | 'writeFileSync'>;
  timers: Timers;
  connect: (stateHome: string) => PrepareLink;
  realpath?: (path: string) => string;
}

export type PrepareFailure = { ok: false; error: string; refusal?: string };
export type PrepareResult = { ok: true } | PrepareFailure;

/** The file's text; null while it cannot be read. */
function written(files: Pick<typeof fs, 'readFileSync'>, file: string): string | null {
  try {
    return files.readFileSync(file, 'utf8');
  } catch {
    return null;
  }
}

/** What the script wrote, waited for until it is there; null when it is not, or is not what it should be. */
async function readState(launchFolder: string, { files, timers, signal }: { files: Pick<typeof fs, 'readFileSync'>; timers: Timers; signal: AbortSignal | undefined }): Promise<LaunchState | null> {
  const giveUpAt = timers.now() + STATE_WAIT_MS;
  for (;;) {
    const text = written(files, path.join(launchFolder, 'state'));
    if (text !== null) return parseState(text);
    if (signal?.aborted || timers.now() >= giveUpAt) return null;
    await sleep(timers, STATE_POLL_MS);
  }
}

const sleep = (timers: Timers, ms: number): Promise<void> =>
  new Promise<void>((resolve) => {
    timers.setTimeout(resolve, ms);
  });

/** The time the preparation has, from the moment the script has spoken. */
function clockOf(timers: Timers, deadlineMs: number) {
  const deadline = timers.now() + deadlineMs;
  const left = (): number => deadline - timers.now();
  /** Ask again every 100 ms until the answer will do, or the time is over: the last answer. */
  const untilDone = async <T>(ask: () => Promise<T> | T, isDone: (answer: T) => boolean): Promise<T> => {
    for (;;) {
      const answer = await ask();
      if (isDone(answer) || left() <= 0) return answer;
      await sleep(timers, Math.min(RETRY_MS, left()));
    }
  };
  /** A promise's value, or false once the time is over (`spareMs` before the deadline, and at most `forMs` from now). */
  const inTime = (promise: Promise<unknown>, { spareMs = 0, forMs = Infinity }: { spareMs?: number; forMs?: number } = {}): Promise<unknown> =>
    new Promise((resolve) => {
      const timer = timers.setTimeout(() => resolve(false), Math.max(0, Math.min(left() - spareMs, forMs)));
      promise.then(
        (value) => {
          timers.clearTimeout(timer);
          resolve(value);
        },
        () => resolve(false),
      );
    });
  const graphUntil = timers.now() + OPTIONAL_DEADLINE_MS - GRAPH_SPARE_MS;
  return { left, untilDone, inTime, graphUntil };
}

type Clock = ReturnType<typeof clockOf>;

/** What the steps after the script has spoken work with. */
interface Preparation {
  options: PrepareOptions;
  stateHome: string;
  clock: Clock;
  link: PrepareLink;
  timers: Timers;
}

// `refusal`: the sentence for whoever chose a name that the service does not have.
const failed = (error: string, refusal?: string): PrepareFailure => ({ ok: false, error, ...(refusal && { refusal }) });

type AtFolder = { ok: true; folder: string } | PrepareFailure;
type Connected = { ok: true; folder: string; graphDone: Promise<unknown> | null } | PrepareFailure;

/** The session's folder, connected for its tools once the service says it has the route. */
async function toolsFolder({ options, clock, link }: Preparation): Promise<AtFolder> {
  const support = await clock.untilDone(
    () => link.service.supportsClientMcp(),
    (answer) => answer !== 'unknown',
  );
  if (support === 'no') {
    link.tooOld();
    return failed('the service has no route for the tools');
  }
  if (support !== 'yes') return failed('the service did not say in time whether it has the route');
  const folder = link.attach(options.directory);
  return folder ? { ok: true, folder } : failed('the folder is not there');
}

function realFolder(directory: string, realpath: (path: string) => string): AtFolder {
  try {
    return { ok: true, folder: realpath(directory) };
  } catch {
    return failed('the folder is not there');
  }
}

/** The folder of the session, with the tools connected to it when it gets them, and the code graph asked for. */
async function connectFolder(preparation: Preparation, realpath: (path: string) => string): Promise<Connected> {
  const {
    options: { directory, tools, graph = false },
    clock,
    link,
  } = preparation;
  const at = tools ? await toolsFolder(preparation) : realFolder(directory, realpath);
  if (!at.ok) return at;
  const { folder } = at;
  // Not awaited here: the graph is asked for while the tools get ready, and the caller waits for it.
  // noinspection ES6MissingAwait
  const graphDone = graph ? link.graph(folder) : null;
  if (tools && !(await clock.inTime(link.ready(folder)))) return failed('the tools were not ready in time');
  return { ok: true, folder, graphDone };
}

type Chosen = ({ ok: true } & Wanted) | PrepareFailure;

/** The new model of a resumed session, set while it is idle. */
async function setOnResumed({ options, clock, link }: Preparation, folder: string, { model, variant }: Wanted): Promise<PrepareResult> {
  const { openCodeId, signal } = options;
  // Never in the middle of a turn: what a turn uses must not change under it.
  const now = await link.sessions.state(openCodeId, folder);
  if (now !== 'idle') return failed(`the session is ${now}`);
  if (signal?.aborted) return failed('the session ended');
  if (clock.left() <= 0) return failed('it was too late to set the model');
  const set = await link.sessions.setModel(openCodeId, folder, { model, variant });
  return set.ok ? { ok: true } : failed(set.error);
}

/** The model and effort chosen, checked before anything is created or changed, and set on a resumed session. */
async function applyChoice(preparation: Preparation, folder: string): Promise<Chosen> {
  const { options, stateHome, clock, link } = preparation;
  const { openCodeId, isNew, asked = null, isChecked = false, checkedIn = null, signal } = options;
  let { model, variant } = options;
  if (!isChecked || checkedIn !== stateHome) {
    const waitMs = Math.max(0, Math.min(CHOICE_WAIT_MS, clock.left() - 1000));
    const wanted = asked ?? { model, variant };
    const chosen = await link.sessions.choose({ id: openCodeId, directory: folder, isNew, model: wanted.model, variant: wanted.variant, waitMs, signal });
    if (!chosen.ok) return failed(chosen.error, chosen.refusal);
    ({ model, variant } = chosen);
  }
  if (!isNew) {
    const set = await setOnResumed(preparation, folder, { model, variant });
    if (!set.ok) return set;
  }
  return { ok: true, model, variant };
}

/** The agent's instructions written or taken away, and its read-only permissions: at every start, so that both are as the agent is now. */
async function applyAgent({ options: { openCodeId, agent }, link }: Preparation, folder: string): Promise<PrepareResult> {
  if (!agent) return { ok: true };
  const written = await link.sessions.setAgent(openCodeId, folder, agent.text);
  if (!written.ok) return failed(written.error);
  if (!agent.readOnly) return { ok: true };
  const restricted = await link.sessions.restrict(openCodeId);
  return restricted.ok ? { ok: true } : failed(restricted.error);
}

/** A new session created, and the instructions for the tools and of its agent written. */
async function createAndInstruct(preparation: Preparation, folder: string, { model, variant }: Wanted): Promise<PrepareResult> {
  const { options, clock, link } = preparation;
  const { openCodeId, isNew, tools, agent } = options;
  if (isNew && (tools || agent || model !== undefined || variant !== undefined)) {
    if (clock.left() <= 0) return failed('it was too late to create the session');
    const created = await link.sessions.create({ id: openCodeId, directory: folder, model, variant });
    if (!created.ok) return failed(created.error);
  }
  if (tools) {
    const written = await link.sessions.setInstructions(openCodeId, folder, await link.instructions(folder));
    if (!written.ok) return failed(written.error);
  }
  return applyAgent(preparation, folder);
}

/** The code graph waited for a moment more, then `ready`, unless the session has ended or it is too late. */
async function markReady({ options, clock, timers }: Preparation, graphDone: Promise<unknown> | null, files: Pick<typeof fs, 'writeFileSync'>): Promise<PrepareResult> {
  const { signal } = options;
  if (graphDone) await clock.inTime(Promise.resolve(graphDone), { spareMs: GRAPH_SPARE_MS, forMs: clock.graphUntil - timers.now() });
  if (signal?.aborted) return failed('the session ended');
  if (clock.left() <= 0) return failed('it was too late to start OpenCode');
  try {
    files.writeFileSync(path.join(options.launchFolder, 'ready'), '', { flag: 'wx', mode: 0o600 });
  } catch {
    return failed('ready could not be written');
  }
  return { ok: true };
}

/** The steps once the service is found: the folder, the model, the session and its instructions, then `ready`. */
async function prepareIn(preparation: Preparation, { files, realpath }: { files: Pick<typeof fs, 'writeFileSync'>; realpath: (path: string) => string }): Promise<PrepareResult> {
  const { options } = preparation;
  const connected = await connectFolder(preparation, realpath);
  if (!connected.ok) return connected;
  const { folder, graphDone } = connected;
  // A session that has ended meanwhile gets nothing more.
  if (options.signal?.aborted) return failed('the session ended');
  let { model, variant } = options;
  if (model !== undefined || variant !== undefined) {
    const chosen = await applyChoice(preparation, folder);
    if (!chosen.ok) return chosen;
    ({ model, variant } = chosen);
  }
  const instructed = await createAndInstruct(preparation, folder, { model, variant });
  if (!instructed.ok) return instructed;
  return markReady(preparation, graphDone, files);
}

/**
 * Prepare the start of a session that waits in the script, once the script
 * says where the service is. Resolves { ok: true } once `ready` is there, or
 * { ok: false, error } (for the log) when it is not created, with `refusal`
 * when a chosen name is wrong: then a session in `optional` starts without the
 * guarantee, and one in `required` does not start.
 * Each step comes only once the one before has succeeded:
 *   the connection of the folder (`tools`) → the model and effort checked against
 *   the folder's list, unless that was done before the start with the service of
 *   the state folder the script names (`isChecked`, `checkedIn`; else what was
 *   `asked` is checked, so that another service gives an effort alone its model) → for
 *   a resumed session, while it is idle, its new model → for a new one, one POST
 *   that creates it, with its model and effort (not for the code graph alone:
 *   OpenCode creates it, as without the script) → its instructions (`tools`) → `ready`
 * The code graph's server (`graph`) is asked for as soon as the folder is known,
 * alongside the rest, and waited for before `ready` only while an optional
 * start would wait: it never fails the start.
 * Nothing is created after the deadline, which starts when the script has spoken.
 *   connect(stateHome)  { service, sessions, attach(directory) → real folder | null,
 *                       ready(folder), instructions(folder), tooOld(),
 *                       graph(folder) → a promise }
 *   signal              aborted when the session ends
 */
export async function prepareOpencodeLaunch(options: PrepareOptions, { fs: files = fs, timers, connect, realpath = fs.realpathSync }: PrepareDeps): Promise<PrepareResult> {
  const state = await readState(options.launchFolder, { files, timers, signal: options.signal });
  if (!state) return failed('the launch script did not say where the service is');

  const clock = clockOf(timers, options.deadlineMs);
  // Connected in any case: the tools may still come later, from this service.
  const link = connect(state.stateHome);
  if (state.kind === 'old') {
    link.tooOld();
    return failed('OpenCode is older than 2.4.1');
  }
  if (state.kind !== 'recent') return failed(NOT_WAITING[state.kind]);
  const found = await clock.untilDone(
    () => link.service.discover(),
    (answer) => answer.ok,
  );
  if (!found.ok) return failed('the service was not found in time');
  return prepareIn({ options, stateHome: state.stateHome, clock, link, timers }, { files, realpath });
}
