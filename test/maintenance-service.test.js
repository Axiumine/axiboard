// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// When the database is compacted (src/main/maintenance/service.ts), what the
// settings may ask (ipc.ts), and how main.ts's parts are put together
// (src/main/app/maintenance-wiring.ts). The compaction itself runs on the real
// database in maintenance-compact.test.js.
const { test, mock } = require('node:test');
const assert = require('node:assert/strict');
const { EventEmitter } = require('node:events');
const paths = require('../testing/paths');

const { DatabaseMaintenance } = require(paths.file('src/main/maintenance/service'));
const { createMaintenance } = require(paths.file('src/main/app/maintenance-wiring'));
const { isWorthCompacting, MB } = require(paths.file('src/main/maintenance/compact'));
const { holdWrite, takeHeld } = require(paths.file('src/main/maintenance/held-writes'));
const { maintain } = require(paths.file('src/main/maintenance/jobs'));
const { createRemoteApi } = require(paths.file('src/main/remote-api'));

const DAY = 24 * 60 * 60 * 1000;

/** A database that says what size it is, and what it was told. */
function fakeDatabase({ bytes = 200 * MB, freeBytes = 0, fails = null } = {}) {
  const told = [];
  let timeout = 5000;
  return {
    told,
    name: '/nowhere/else/axiboard.db',
    get timeout() {
      return timeout;
    },
    prepare: (sql) => ({
      get: () => {
        if (fails) throw new Error(fails);
        return { bytes, freeBytes };
      },
      all: () => {
        assert.match(sql, /dbstat/);
        return [
          { name: 'search_fts_data', bytes: 3 * MB },
          { name: 'session_cache', bytes: 2 * MB },
          { name: 'search_map', bytes: MB },
          { name: 'projects', bytes: 1 },
        ];
      },
    }),
    exec: (sql) => {
      told.push(sql);
    },
    transaction: (fn) =>
      Object.assign(fn, {
        immediate: () => {
          told.push('begin');
          if (fails) throw new Error(fails);
          fn();
          told.push('end');
        },
      }),
    pragma: (text, options) => {
      if (options?.simple) return timeout;
      const set = /busy_timeout = (\d+)/.exec(text);
      if (set) timeout = Number(set[1]);
      else told.push(text);
      return undefined;
    },
  };
}

function rig({ database = fakeDatabase(), answer = { done: true }, settings = {}, hurried = false, now = 100 * DAY } = {}) {
  const jobs = [];
  const logged = [];
  const seen = { changes: 0, closed: 0, timeouts: [] };
  const maintenance = new DatabaseMaintenance({
    database,
    indexer: {
      maintain: async (job) => {
        jobs.push(job);
        seen.timeouts.push(database.timeout);
        await Promise.resolve();
        if (answer instanceof Error) throw answer;
        return answer;
      },
      close: async () => {
        seen.closed++;
      },
    },
    getSetting: (key) => settings[key] ?? null,
    setSetting: (key, value) => {
      settings[key] = value;
    },
    changed: () => {
      seen.changes++;
    },
    isHurried: () => hurried,
    log: { info: (...args) => logged.push(args.join(' ')), error: (...args) => logged.push(args.map(String).join(' ')) },
    ...(now !== null && { now: () => now }),
  });
  return { maintenance, database, jobs, logged, settings, seen };
}

test('a file is worth compacting when a fifth of it and 50 MB are empty', () => {
  assert.equal(isWorthCompacting({ bytes: 250 * MB, freeBytes: 50 * MB }), true);
  assert.equal(isWorthCompacting({ bytes: 100 * MB, freeBytes: 50 * MB - 1 }), false);
  assert.equal(isWorthCompacting({ bytes: 251 * MB, freeBytes: 50 * MB }), false);
});

test('the state has the size, what is empty, and what fills it, the largest first', () => {
  const { maintenance } = rig({ database: fakeDatabase({ bytes: 9 * MB, freeBytes: MB }) });
  assert.deepEqual(maintenance.state(), {
    bytes: 9 * MB,
    freeBytes: MB,
    compacting: false,
    parts: [
      { part: 'search', bytes: 4 * MB },
      { part: 'sessions', bytes: 2 * MB },
      { part: 'other', bytes: 1 },
    ],
  });
});

test('compacting is asked of the worker once, while the main process waits longer to write', async () => {
  const { maintenance, database, jobs, logged, settings, seen } = rig({ answer: { compacted: { before: 250 * MB, after: 200 * MB, ms: 4000 } }, settings: { databaseMaintenance: { mergedAt: 5 } } });
  const first = maintenance.compactNow();
  assert.equal(maintenance.compactNow(), first);
  assert.equal(maintenance.state().compacting, true);
  assert.deepEqual(await first, { before: 250 * MB, after: 200 * MB });
  assert.deepEqual(jobs, [{ kind: 'compact' }]);
  assert.deepEqual(seen.timeouts, [600_000]);
  assert.equal(database.timeout, 5000);
  assert.equal(maintenance.state().compacting, false);
  assert.equal(seen.changes, 3);
  assert.deepEqual(settings.databaseMaintenance, { mergedAt: 5, msPerMb: 20 }, 'the time goes with what there was to keep');
  assert.deepEqual(logged, ['[database] compacted in 4000 ms: it took 250 MB, now 200 MB']);
});

test('what is written while it is compacted is done after, in its order and in one transaction', async () => {
  const { maintenance, database, logged } = rig({ answer: { compacted: { before: MB, after: MB, ms: 1 } } });
  const held = (work) => assert.equal(holdWrite(work), true);
  const compacting = maintenance.compactNow();
  held(() => database.told.push('first'));
  held(() => {
    throw new Error('it is gone');
  });
  held(() => database.told.push('last'));
  assert.deepEqual(database.told, []);
  await compacting;
  assert.deepEqual(database.told, ['begin', 'first', 'last', 'end'], 'one that fails stops no other');
  assert.ok(logged.some((line) => line === '[database] a write held while it was compacted was not done Error: it is gone'));
  assert.equal(
    holdWrite(() => assert.fail('it is not kept')),
    false,
  );
  await maintenance.compactNow();
  assert.equal(database.told.length, 4, 'and with nothing held there is nothing to write');
});

test('a quit during a compaction writes what was held, and waits ten seconds at most for its turn', async () => {
  const { maintenance, database, seen } = rig();
  const compacting = maintenance.compactNow();
  holdWrite(() => database.told.push('held'));
  maintenance.beforeClosing();
  assert.deepEqual([database.told, database.timeout, seen.closed], [['begin', 'held', 'end'], 10_000, 0]);
  await compacting;
  const locked = rig({ database: fakeDatabase({ fails: 'database is locked' }) });
  const other = locked.maintenance.compactNow();
  holdWrite(() => assert.fail('it has no turn to write'));
  locked.maintenance.beforeClosing();
  assert.ok(locked.logged.some((line) => line.endsWith('was not done Error: database is locked')));
  await other;
  assert.deepEqual(takeHeld(), []);
});

test('a small file says nothing of how long a large one takes', async () => {
  const { maintenance, settings } = rig({ answer: { compacted: { before: 121 * MB, after: MB, ms: 16 } } });
  await maintenance.compactNow();
  assert.equal(settings.databaseMaintenance, undefined);
});

test('a compaction that was not done says why, and the wait is as it was', async () => {
  const refused = rig({ answer: { error: 'The disk is full.' } });
  assert.deepEqual(await refused.maintenance.compactNow(), { error: 'The disk is full.' });
  assert.deepEqual(refused.logged, ['[database] was not compacted The disk is full.']);
  assert.equal(refused.settings.databaseMaintenance, undefined);
  const broken = rig({ answer: new Error('gone') });
  await assert.rejects(broken.maintenance.compactNow(), /gone/);
  assert.equal(broken.database.timeout, 5000);
  assert.equal(broken.maintenance.state().compacting, false);
});

test('work that SQLite refuses is an answer of the worker, not a failure of the indexing', async () => {
  assert.deepEqual(await maintain(fakeDatabase({ fails: 'database is locked' }), { kind: 'compact' }), { error: 'database is locked' });
});

test('the search index is merged once a week, and again the next time when it failed', async () => {
  const { maintenance, jobs, settings } = rig({ settings: { databaseMaintenance: { msPerMb: 9 } } });
  await maintenance.mergeWhenDue();
  await maintenance.mergeWhenDue();
  assert.deepEqual(jobs, [{ kind: 'merge-search' }]);
  assert.deepEqual(settings.databaseMaintenance, { msPerMb: 9, mergedAt: 100 * DAY });
  const later = rig({ settings: { databaseMaintenance: { mergedAt: 93 * DAY } }, answer: { error: 'locked' } });
  await later.maintenance.mergeWhenDue();
  assert.equal(later.jobs.length, 1);
  assert.deepEqual(later.settings.databaseMaintenance, { mergedAt: 93 * DAY });
  assert.deepEqual(later.logged, ['[database] could not merge the search index locked']);
  const byTheClock = rig({ now: null, settings: { databaseMaintenance: { mergedAt: Date.now() } } });
  await byTheClock.maintenance.mergeWhenDue();
  assert.equal(byTheClock.jobs.length, 0);
});

test('a quit leaves the database as it is when there is little to give back, no time, or it would take long', () => {
  const large = { bytes: 200 * MB, freeBytes: 60 * MB };
  const left = [rig({ database: fakeDatabase({ bytes: 200 * MB, freeBytes: 30 * MB }) }), rig({ database: fakeDatabase(large), hurried: true }), rig({ database: fakeDatabase({ bytes: 500 * MB, freeBytes: 150 * MB }) }), rig({ database: fakeDatabase(large), settings: { databaseMaintenance: { msPerMb: 72 } } })];
  for (const { maintenance, database, seen, logged } of left) {
    maintenance.beforeClosing();
    assert.deepEqual([database.told, seen.closed, logged], [[], 0, []]);
  }
});

test('a quit that could not compact goes on', () => {
  const { maintenance, logged, seen } = rig({ database: fakeDatabase({ bytes: 200 * MB, freeBytes: 60 * MB }) });
  maintenance.beforeClosing(); // its folder is not there: the room on the disk cannot be read
  assert.equal(seen.closed, 1);
  assert.match(logged[0], /^\[database] was not compacted .*ENOENT/);
  const closed = rig({ database: fakeDatabase({ fails: 'The database connection is not open' }) });
  closed.maintenance.beforeClosing();
  assert.match(closed.logged[0], /not open/);
});

test("main.ts gives it the settings' questions, a weekly look, and what makes a quit hurried", async (t) => {
  mock.timers.enable({ apis: ['setTimeout', 'setInterval', 'Date'], now: 100 * DAY });
  t.after(() => mock.timers.reset());
  const handlers = new Map();
  const emitted = [];
  const jobs = [];
  const settings = {};
  const powerMonitor = new EventEmitter();
  const database = fakeDatabase({ bytes: 200 * MB, freeBytes: 60 * MB });
  let updating = false;
  let closed = 0;
  const maintenance = createMaintenance(
    {
      handle: (channel, listener) => {
        handlers.set(channel, listener);
      },
      on: () => undefined,
    },
    {
      powerMonitor,
      db: {
        database,
        DATA_DIR: '/nowhere',
        listProjects: () => [],
        getAllMeta: () => new Map(),
        getAllCached: () => [],
        getProject: () => null,
        getSetting: (key) => settings[key],
        setSetting: (key, value) => {
          settings[key] = value;
        },
      },
      projects: { onProjectDeleted: () => undefined },
      activity: { queries: { sessions: () => [] } },
      wrappers: {
        guarded:
          (fn) =>
          async (_event, ...args) =>
            fn(...args),
      },
      emit: (...args) => {
        emitted.push(args);
      },
      isUpdating: () => updating,
      indexer: {
        maintain: async (job) => {
          jobs.push(job.kind);
          return job.kind === 'compact' ? { compacted: { before: 2, after: 1, ms: 1 } } : { done: true };
        },
        close: async () => {
          closed++;
        },
      },
      log: { info: () => undefined, error: () => undefined },
    },
  );
  assert.deepEqual([...handlers.keys()], ['get-database-space', 'compact-database', 'get-project-data', 'measure-project-data', 'delete-old-project-data']);
  assert.equal(powerMonitor.listenerCount('shutdown'), 0, 'before the app is ready it is not asked');
  maintenance.start();
  assert.equal((await handlers.get('get-database-space')({})).bytes, 200 * MB);
  assert.deepEqual(await handlers.get('compact-database')({}), { before: 2, after: 1 });
  assert.deepEqual(emitted, [['database-changed'], ['database-changed']]);
  mock.timers.tick(10 * 60 * 1000);
  await new Promise((resolve) => {
    setImmediate(resolve);
  });
  assert.deepEqual(jobs, ['forget-gone', 'compact', 'merge-search'], 'the sessions of a deleted project first: the fake database has some');
  mock.timers.tick(7 * DAY);
  await new Promise((resolve) => {
    setImmediate(resolve);
  });
  assert.equal(jobs.filter((kind) => kind === 'merge-search').length > 1, true);
  updating = true;
  maintenance.beforeClosing();
  updating = false;
  powerMonitor.emit('shutdown');
  maintenance.beforeClosing();
  assert.equal(closed, 0);
});

// --- What a paired phone may ask ---

test('a phone asks the same as the settings, and every field is checked', async () => {
  const calls = [];
  const channels = ['get-database-space', 'compact-database', 'get-project-data', 'delete-old-project-data'];
  const handlers = Object.fromEntries(
    channels.map((channel) => [
      channel,
      {
        fn: (...args) => {
          calls.push([channel, ...args.slice(1)]);
          return { channel };
        },
      },
    ]),
  );
  const api = createRemoteApi({ getHandler: (channel) => handlers[channel] });
  assert.ok(channels.every((method) => api.capabilities().includes(method)));
  assert.equal(api.forwardsEvent('database-changed'), true);
  const good = [
    ['get-database-space', []],
    ['compact-database', []],
    ['get-project-data', ['p1']],
    ['get-project-data', ['p1', '2026-09-21']],
    ['delete-old-project-data', ['p1', '2026-09-21', ['activity', 'factory', 'plan']]],
  ];
  for (const [method, params] of good) assert.deepEqual(await api.call(method, params), { result: { channel: method } }, method);
  assert.deepEqual(calls.at(-1), ['delete-old-project-data', 'p1', '2026-09-21', ['activity', 'factory', 'plan']]);
  const refused = async (method, params) => (await api.call(method, params)).error;
  assert.equal(await refused('get-project-data', []), 'Wrong parameter 1 for get-project-data');
  assert.equal(await refused('get-project-data', ['p1', 'yesterday']), 'Wrong parameter 2 for get-project-data');
  assert.equal(await refused('delete-old-project-data', ['p1', 20260921, ['plan']]), 'Wrong parameter 2 for delete-old-project-data');
  for (const parts of [undefined, 'plan', ['sessions'], ['plan', 'plan', 'plan', 'plan']]) {
    assert.equal(await refused('delete-old-project-data', ['p1', '2026-09-21', parts]), 'Wrong parameter 3 for delete-old-project-data', String(parts));
  }
  assert.equal(calls.length, good.length);
});
