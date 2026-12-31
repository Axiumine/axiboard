// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The wait_until tool, and what read_axiboard says to an agent's session of what its agent used. The wait is Axiboard's:
// the session ends its turn, and a message wakes it (wait-until.ts). Put under the agents' decorator, so that the limit
// of an agent's session holds for it too.

import path from 'node:path';
import { CHANGES, choice, schema, text, wholeNumber, type Tool } from '../tool-schema';
import type { CallOutcome, SessionControl } from '../session-control';
import type { CallerCheck } from '../session-control-deps';
import type { Asker } from '../merge-queue/session-bridge';
import { readArguments } from '../session-control-tools';
import { fieldsOf, present } from '../../common/unknown-values';
import { describeWait, type WaitSpec } from './wait-conditions';
import type { Waits } from './wait-until';

const MINUTE = 60_000;
const MOST_MINUTES = 24 * 60;

export const WAIT_TOOL: Tool = {
  name: 'wait_until',
  description: 'Wait without using quota: end your turn after this call, and a message wakes you when it happens or the time limit ends.',
  inputSchema: schema(
    {
      for: choice('What to wait for.', ['time', 'session', 'ci', 'file']),
      at: text('time: "HH:MM" (next one) or an ISO date and time.'),
      sessionId: text('session: the session that must finish.'),
      branch: text('ci: the branch whose checks to wait for.'),
      // No default: one would be taken for a pull request asked, and a branch never waited for.
      pullRequest: { type: 'integer', description: 'ci: or the pull request number.', minimum: 1, maximum: 1_000_000_000 },
      path: text('file: a path inside your folder.'),
      timeoutMinutes: wholeNumber('Give up after.', 1, MOST_MINUTES, 240),
    },
    ['for'],
  ),
  annotations: CHANGES,
};

export interface WaitToolDeps {
  waits: Waits;
  /** The folder a caller runs in, and the project of a session, or null. */
  folderOf: (sessionId: string) => string | null;
  projectOf: (sessionId: string) => string | null;
  stampOf: (file: string) => string;
  /** The id a session has now: one started a moment ago may have been given its own since. */
  currentId: (sessionId: string) => string;
  /** What the agent of a session used this week, or null for a session with no agent. */
  usageOf: (sessionId: string) => Record<string, unknown> | null;
  now: () => number;
}

/** The next time the clock says "HH:MM", or the date and time given. */
export function timeAsked(value: string, now: number): number | null {
  const clock = /^([01]?\d|2[0-3]):([0-5]\d)$/.exec(value);
  if (!clock) return Number.isNaN(Date.parse(value)) ? null : Date.parse(value);
  const at = new Date(now);
  at.setHours(Number(clock[1]), Number(clock[2]), 0, 0);
  if (at.getTime() <= now) at.setDate(at.getDate() + 1);
  return at.getTime();
}

type Made = { spec: WaitSpec } | { error: string };
type Making = (args: Record<string, unknown>, callerId: string, deps: WaitToolDeps) => Made;

const string = (value: unknown): string => (typeof value === 'string' ? value.trim() : '');

/** One for each value of `for` (WAIT_TOOL). */
const SPECS: Readonly<Record<string, Making>> = {
  time(args, _callerId, { now }) {
    const at = timeAsked(string(args.at), now());
    return at === null || at <= now() ? { error: '"at" must be a time to come.' } : { spec: { kind: 'time', at } };
  },
  session(args, callerId, { projectOf, currentId }) {
    const sessionId = currentId(string(args.sessionId));
    const project = projectOf(callerId);
    if (!sessionId || sessionId === callerId || !project || projectOf(sessionId) !== project) return { error: '"sessionId" must be another session of your project.' };
    return { spec: { kind: 'session', sessionId } };
  },
  ci(args, callerId, { folderOf }) {
    const folder = folderOf(callerId);
    const branch = string(args.branch);
    const pullRequest = typeof args.pullRequest === 'number' ? args.pullRequest : undefined;
    if (!folder || (!branch && pullRequest === undefined) || !/^[\w./-]*$/.test(branch)) return { error: 'Give a "branch" or a "pullRequest".' };
    return { spec: { kind: 'ci', folder, ...(pullRequest === undefined ? { branch } : { pullRequest }) } };
  },
  file(args, callerId, { folderOf, stampOf }) {
    const folder = folderOf(callerId);
    const given = string(args.path);
    if (!folder || !given) return { error: '"path" is needed.' };
    const file = path.resolve(folder, given);
    const inside = path.relative(folder, file);
    if (!inside || inside === '..' || inside.startsWith(`..${path.sep}`) || path.isAbsolute(inside)) return { error: '"path" must be inside your folder.' };
    return { spec: { kind: 'file', path: file, stamp: stampOf(file) } };
  },
};

export function waitFor(callerId: string, args: unknown, deps: WaitToolDeps): CallOutcome {
  const checked = readArguments(WAIT_TOOL, args);
  if ('error' in checked) return { ok: false, error: checked.error };
  const given = fieldsOf(checked.values);
  // readArguments has checked that `for` is one of them, and has put the default of the minutes.
  const made = present(SPECS[String(given.for)], 'kind of wait')(given, callerId, deps);
  if ('error' in made) return { ok: false, error: made.error };
  // A time it waits for needs no other limit.
  const lasts = made.spec.kind === 'time' ? made.spec.at - deps.now() + MINUTE : Number(given.timeoutMinutes) * MINUTE;
  if (lasts > (MOST_MINUTES + 1) * MINUTE) return { ok: false, error: 'A wait lasts a day at most; use schedule_task for later.' };
  const added = deps.waits.add(callerId, deps.projectOf(callerId), { spec: made.spec, lasts });
  if ('error' in added) return { ok: false, error: added.error };
  return { ok: true, value: { waiting: describeWait(made.spec), then: 'End your turn now: a message wakes you. Read it with read_messages.' } };
}

type Core = SessionControl & { toolsFor(asker: Asker): Promise<Tool[]>; instructionsFor(asker: Asker): Promise<string> };

const withUsage = (outcome: CallOutcome, usage: Record<string, unknown> | null): CallOutcome => (usage && outcome.ok && 'value' in outcome ? { ok: true, value: { ...fieldsOf(outcome.value), agentUsage: usage } } : outcome);

/** The app's, connected by app/unattended-wiring.ts; until then wait_until says it cannot wait. */
export const waitTools: { deps: WaitToolDeps | null } = { deps: null };

/** `deps` answers null until the app has made the waits. */
export function withWaitTools<Control extends Core>(control: Control, deps: () => WaitToolDeps | null): Control {
  return Object.assign(Object.create(control) as Control, {
    async call(callerId: string, name: string, args: unknown, context?: { signal?: AbortSignal }): Promise<CallOutcome> {
      const made = deps();
      if (name === WAIT_TOOL.name) {
        const caller: CallerCheck = control.checkCaller(callerId);
        if (!caller.ok) return caller;
        return made ? waitFor(caller.callerId, args, made) : { ok: false, error: 'Axiboard cannot wait now.' };
      }
      const outcome = await control.call(callerId, name, args, context);
      return made && name === 'read_axiboard' ? withUsage(outcome, made.usageOf(control.shared.live.currentId(callerId))) : outcome;
    },
    async toolsFor(asker: Asker): Promise<Tool[]> {
      return [...(await control.toolsFor(asker)), WAIT_TOOL];
    },
  });
}
