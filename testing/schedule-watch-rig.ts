// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The watch of the conditions (schedules/watch.ts) over a real table and a repository that is only two lists of
// commits: what a test commits, what the sessions do, and what the checks answer.
import { DatabaseSync } from 'node:sqlite';
import type { TestContext } from 'node:test';
import { present } from '../src/common/present';
import { fieldsOf } from '../src/common/unknown-values';
import { createCheckStore } from '../src/main/schedules/check-store';
import { createWatch, SETTLE_MS } from '../src/main/schedules/watch';
import type { SessionNow } from '../src/main/schedules/watch';

const COMMITS = { commits: true, checks: false, pulls: false, command: null };
const REPO = '/repo';

/** Lets what is queued run: the fake reads answer at once. */
const flush = () =>
  new Promise<void>((resolve) => {
    setImmediate(resolve);
  });

interface World {
  local: string[];
  remote: string[];
  remoteDown: boolean;
  off: boolean;
  cannotCompare: boolean;
  /** Held back reads and comparisons, when a test wants to act while one is in flight. */
  hold: Promise<void> | null;
  holdCompare: Promise<void> | null;
  now: Date;
  reads: number;
  notified: number;
}

/** `tasks` are ids of tasks with the "new commits" condition. */
function watchRig(t: TestContext, tasks = ['task']) {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const database = new DatabaseSync(':memory:');
  database.exec('CREATE TABLE schedules (id TEXT PRIMARY KEY, lastRunAt TEXT, lastSessionId TEXT)');
  const store = createCheckStore(database);
  for (const id of tasks) {
    database.prepare('INSERT INTO schedules (id) VALUES (?)').run(id);
    store.saveCondition(id, COMMITS);
  }
  const world: World = {
    local: ['base'],
    remote: ['base'],
    remoteDown: false,
    off: false,
    cannotCompare: false,
    hold: null,
    holdCompare: null,
    now: new Date(2026, 11, 1, 9, 0),
    reads: 0,
    notified: 0,
  };
  const sessions = new Map<string, SessionNow>();
  const errors: unknown[][] = [];
  const column = (name: string, table: string, id: string): unknown => fieldsOf(database.prepare(`SELECT ${name} AS value FROM ${table} WHERE ${table === 'schedules' ? 'id' : 'scheduleId'} = ?`).get(id)).value;
  const watch = createWatch({
    store,
    session: (id) => sessions.get(id) || null,
    placeOf: () => ({ cwd: REPO, folders: [REPO] }),
    lastSession: (id) => {
      const last = column('lastSessionId', 'schedules', id);
      return typeof last === 'string' ? last : null;
    },
    off: () => world.off,
    read: async () => {
      world.reads += 1;
      const folder = { local: [...world.local], ...(!world.remoteDown && { remote: [...world.remote] }) };
      if (world.hold) await world.hold;
      return { state: { [REPO]: folder }, failures: world.remoteDown ? ['the remote did not answer'] : [] };
    },
    unseen: async (dir, fresh) => {
      if (world.holdCompare) await world.holdCompare;
      return world.cannotCompare ? null : fresh.length > 0;
    },
    now: () => world.now,
    notify: () => {
      world.notified += 1;
    },
    log: { error: (...args) => errors.push(args) },
  });
  const kept = (name: string, id: string): unknown => column(name, 'schedule_checks', id);
  const text = (id = 'task') => kept('checkedText', id);
  const awaiting = (id = 'task') => kept('awaiting', id);
  const state = (id = 'task'): unknown => JSON.parse(String(kept('state', id)));
  let runs = 0;
  /** A run of the task, as open-terminal records it: a session of its own, that has not worked yet. */
  function run(sessionId: string, id = 'task') {
    sessions.set(sessionId, { busy: false, asking: false, worked: false, exited: false });
    runs += 1;
    database.prepare('UPDATE schedules SET lastRunAt = ?, lastSessionId = ? WHERE id = ?').run(String(runs), sessionId, id);
    return sessionId;
  }
  const session = (id: string, over: Partial<SessionNow>) => Object.assign(present(sessions.get(id), `session ${id}`), over);
  const event = (channel: string, ...args: unknown[]) => {
    watch.sessionEvent(channel, args);
  };
  const work = (id: string) => {
    session(id, { busy: true, asking: false, worked: true });
    event('cli-busy-state', id, true);
  };
  const idle = (id: string) => {
    session(id, { busy: false });
    event('cli-busy-state', id, false);
  };
  /** The wait after a turn, over. */
  const settle = async () => {
    t.mock.timers.tick(SETTLE_MS);
    await flush();
  };
  const finish = async (id: string) => {
    idle(id);
    await settle();
  };
  const exit = async (id: string) => {
    session(id, { exited: true });
    event('process-exited', id, 0);
    sessions.delete(id);
    await flush();
  };
  const commit = (name: string) => {
    world.local.push(name);
  };
  /** A check as the clock makes it: the news it would start for, or null. */
  const check = (id = 'task') => watch.check(id);
  const tick = (ms: number) => {
    t.mock.timers.tick(ms);
  };
  return { watch, store, database, world, sessions, errors, text, awaiting, state, run, session, event, work, idle, settle, finish, exit, commit, check, flush, tick };
}

export { watchRig, REPO };
