// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// graph-usage.ts: how much disk each code graph takes, whose it is, and the
// deletes and re-indexes the Task Manager's Disk tab asks for.
const srcPaths = require('../testing/paths');
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { createGraphUsage, registerGraphUsage, ownGraphs, onMissingVolume } = require(srcPaths.file('graph-usage'));

function fixture(t) {
  const temp = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'axiboard-graphs-')));
  t.after(() => fs.rmSync(temp, { recursive: true, force: true }));
  const dir = (...parts) => {
    const p = path.join(temp, ...parts);
    fs.mkdirSync(p, { recursive: true });
    return p;
  };
  return { temp, dir };
}

const graph = (name, folder, bytes = 10) => ({ name, root_path: folder, size_bytes: bytes });

/** A CBM holding `listed`, two to a page, and a knowledge service that records what it is asked. */
function service({ listed, projects = [], names = {}, client = {}, knowledge = {}, ...rest }) {
  const calls = [];
  let clock = 1000;
  const held = [...listed];
  const drop = (name) => {
    held.splice(
      held.findIndex((g) => g.name === name),
      1,
    );
  };
  const usage = createGraphUsage({
    listProjects: () => projects,
    client: {
      call: async (tool, args) => {
        calls.push([tool, args]);
        if (tool === 'delete_project') {
          drop(args.project);
          return { status: 'deleted' };
        }
        const page = held.slice(args.offset, args.offset + 2);
        return { projects: page, has_more: args.offset + 2 < held.length };
      },
      ...client,
    },
    knowledge: {
      settingsFor: (id) => ({ names: names[id] || {} }),
      deleteIndex: async (id, folder) => {
        calls.push(['deleteIndex', id, folder]);
        drop(names[id][folder]);
      },
      index: async (id, folder, opts) => {
        calls.push(['index', id, folder, opts]);
        return { ok: true, job: { state: 'succeeded', error: null } };
      },
      ...knowledge,
    },
    now: () => clock,
    maxAgeMs: 100,
    ...rest,
  });
  const asked = (tool) => calls.filter((c) => c[0] === tool);
  return {
    usage,
    calls,
    asked,
    tick: (ms) => {
      clock += ms;
    },
    held,
  };
}

async function measured(usage) {
  usage.get();
  await usage.idle();
  return usage.get();
}

test('each graph goes to the project that has its folder, the closest one, or to none', (t) => {
  const { dir, temp } = fixture(t);
  const root = dir('projects', 'shop');
  const inner = dir('projects', 'shop', 'repos', 'api');
  const loose = dir('elsewhere');
  const projects = [
    { id: 's', name: 'Shop', root, folders: [] },
    { id: 'a', name: 'Api', root: dir('projects', 'api'), folders: [inner] },
  ];
  const own = ownGraphs([graph('shop', root, 5), graph('api', inner, 7), graph('sub', dir('projects', 'shop', 'docs'), 1), graph('loose', loose, 3), graph('old', path.join(temp, 'projects', 'shop', 'removed'), 9)], projects);
  const brief = own.map((g) => [g.name, g.state, g.projectName, g.folder && path.basename(g.folder), g.bytes]);
  assert.deepEqual(
    brief,
    [
      ['old', 'gone', null, null, 9],
      ['api', 'project', 'Api', 'api', 7],
      ['shop', 'project', 'Shop', 'shop', 5],
      ['loose', 'loose', null, null, 3],
      ['sub', 'project', 'Shop', null, 1],
    ],
    "largest first; a folder inside a project is its project's, without being a folder of it",
  );
});

test('a folder a project still has keeps its graph, even when it is not on disk', (t) => {
  const { temp, dir } = fixture(t);
  const away = path.join(temp, 'away');
  const [one] = ownGraphs([graph('away', away)], [{ id: 'p', name: 'P', root: dir('p'), folders: [away] }]);
  assert.equal(one.state, 'project');
  assert.equal(one.folder, away);
});

test('a graph without a size counts as nothing, and one CBM cannot place is left out', (t) => {
  const { dir } = fixture(t);
  const own = ownGraphs([{ name: 'a', root_path: dir('a') }, { name: 'b', root_path: '' }, { name: 'c' }], []);
  assert.deepEqual(
    own.map((g) => [g.name, g.bytes]),
    [['a', 0]],
  );
});

test('a folder on a disk that is not there may come back: its graph is not a leftover', () => {
  const none = () => false;
  assert.equal(onMissingVolume('/Volumes/Work/shop', none, 'darwin'), true);
  assert.equal(
    onMissingVolume('/Volumes/Work/shop', (p) => p === '/Volumes/Work', 'darwin'),
    false,
  );
  assert.equal(onMissingVolume('/Users/demo/Library/CloudStorage/Drive/shop', none, 'darwin'), true);
  assert.equal(onMissingVolume('/Users/demo/shop', none, 'darwin'), false);
  assert.equal(onMissingVolume('/run/media/demo/usb/shop', none, 'linux'), true);
  assert.equal(onMissingVolume('/mnt/data', none, 'linux'), true);
  assert.equal(onMissingVolume('E:\\shop', none, 'win32'), true);
  assert.equal(
    onMissingVolume('C:\\shop', (p) => p === 'C:\\', 'win32'),
    false,
  );
  const [away] = ownGraphs([graph('usb', '/Volumes/axiboard-no-such-disk/shop')], [], { platform: 'darwin' });
  assert.equal(away.state, 'loose');
});

test('get answers at once, measures in the background, and keeps the answer for a while', async (t) => {
  const { dir } = fixture(t);
  const { usage, asked, tick } = service({ listed: [graph('a', dir('a'), 4), graph('b', dir('b'), 6), graph('c', dir('c'), 1)] });
  assert.deepEqual(usage.get(), { ok: true, measuring: true, measuredAt: null, graphs: null, totalBytes: null, error: null });
  usage.get();
  await usage.idle();
  const answer = usage.get();
  assert.equal(answer.measuring, false);
  assert.equal(answer.measuredAt, 1000);
  assert.equal(answer.totalBytes, 11);
  assert.deepEqual(
    answer.graphs.map((g) => g.name),
    ['b', 'a', 'c'],
    'every page of the list',
  );
  assert.equal(asked('list_projects').length, 2, 'one measurement for the two first calls');
  assert.deepEqual(asked('list_projects')[0][1], { limit: 500, offset: 0, detail: 'stats', include_details: true });
  tick(101);
  assert.equal(usage.get().measuring, true, 'old: measured again');
  await usage.idle();
  assert.equal(usage.get({ force: true }).measuring, true);
  await usage.idle();
});

test('without CBM there are no graphs to show, and the reason is told', async () => {
  const missing = Object.assign(new Error('codebase-memory-mcp is not installed'), { code: 'cbm-missing' });
  const { usage, tick } = service({
    listed: [],
    client: {
      call: async () => {
        throw missing;
      },
    },
  });
  const answer = await measured(usage);
  assert.equal(answer.graphs, null);
  assert.deepEqual(answer.error, { code: 'cbm-missing', message: 'codebase-memory-mcp is not installed' });
  assert.equal(answer.measuring, false, 'not asked again at every refresh');
  tick(101);
  assert.equal(usage.get().measuring, true);
  await usage.idle();
});

test('a list CBM gives without projects is an empty one, and an error without a code has none', async () => {
  const empty = service({ listed: [], client: { call: async () => null } });
  assert.deepEqual((await measured(empty.usage)).graphs, []);
  const plain = service({
    listed: [],
    client: {
      call: async () => {
        throw new Error('no');
      },
    },
  });
  assert.deepEqual((await measured(plain.usage)).error, { code: null, message: 'no' });
});

test('a failed measurement keeps the last graphs', async (t) => {
  const { dir } = fixture(t);
  let fail = false;
  const { usage } = service({
    listed: [],
    client: {
      call: async () => {
        if (fail) throw new Error('busy');
        return { projects: [graph('a', dir('a'), 4)] };
      },
    },
  });
  await measured(usage);
  fail = true;
  usage.get({ force: true });
  await usage.idle();
  const answer = usage.get();
  assert.equal(answer.graphs.length, 1);
  assert.equal(answer.error.message, 'busy');
});

test('remove deletes the graphs asked for that are still in that state', async (t) => {
  const { temp, dir } = fixture(t);
  const back = path.join(temp, 'back');
  const { usage, asked } = service({
    listed: [graph('old', path.join(temp, 'old'), 8), graph('back', back, 5), graph('kept', path.join(temp, 'kept'), 2)],
  });
  await measured(usage);
  dir('back'); // the folder is there again
  const result = await usage.remove('gone', ['old', 'back', 'never-listed']);
  assert.deepEqual(result, { ok: true, deleted: ['old'], freedBytes: 8, failed: [], skipped: ['back', 'never-listed'] });
  assert.deepEqual(
    asked('delete_project').map((c) => c[1]),
    [{ project: 'old' }],
  );
  assert.deepEqual(
    usage.get().graphs.map((g) => g.name),
    ['back', 'kept'],
    'gone from the answer at once',
  );
  await usage.idle();
  assert.deepEqual(
    usage.get().graphs.map((g) => g.name),
    ['back', 'kept'],
    'measured again after the delete',
  );
});

test('a delete that ends while the graphs are being measured is measured again', async (t) => {
  const { temp } = fixture(t);
  let held = [graph('old', path.join(temp, 'old'), 8)];
  let slow = null;
  const { usage } = service({
    listed: [],
    client: {
      call: async (tool) => {
        if (tool === 'delete_project') {
          // Someone asks for the sizes just before the graph goes: that list still has it.
          const before = held;
          slow = new Promise((resolve) => {
            setTimeout(() => resolve({ projects: before }), 20);
          });
          usage.get({ force: true });
          held = [];
          return {};
        }
        const answer = slow ?? { projects: held };
        slow = null;
        return answer;
      },
    },
  });
  await measured(usage);
  assert.deepEqual((await usage.remove('gone', ['old'])).deleted, ['old']);
  await usage.idle();
  assert.deepEqual(usage.get().graphs, []);
  assert.equal(usage.get().measuring, false);
});

test('the graph a project made goes through the knowledge service, another of the same folder through CBM', async (t) => {
  const { dir } = fixture(t);
  const root = dir('shop');
  const { usage, calls } = service({
    listed: [graph('shop', root), graph('shop-by-an-agent', root)],
    projects: [{ id: 'p', name: 'Shop', root }],
    names: { p: { [root]: 'shop' } },
  });
  await measured(usage);
  calls.length = 0;
  const result = await usage.remove('project', ['shop', 'shop-by-an-agent']);
  assert.deepEqual(result.deleted, ['shop', 'shop-by-an-agent']);
  assert.deepEqual(
    calls.filter((c) => c[0] !== 'list_projects'),
    [
      ['deleteIndex', 'p', root],
      ['delete_project', { project: 'shop-by-an-agent' }],
    ],
  );
});

test('a graph CBM does not delete is told, and the others go on', async (t) => {
  const { temp } = fixture(t);
  const warned = [];
  const listed = [graph('stuck', path.join(temp, 'stuck'), 3), graph('old', path.join(temp, 'old'), 2)];
  const { usage } = service({
    listed,
    client: {
      call: async (tool, args) => {
        if (tool === 'list_projects') return { projects: listed };
        if (args.project === 'stuck') throw new Error('in use');
        return {};
      },
    },
    log: { warn: (...args) => warned.push(args) },
  });
  const result = await usage.remove('gone', ['stuck', 'old']);
  assert.deepEqual(result, { ok: true, deleted: ['old'], freedBytes: 2, failed: [{ name: 'stuck', error: 'in use' }], skipped: [] });
  assert.equal(warned.length, 1);
});

test('remove refuses what is not a state and a list of names, and says when CBM cannot be asked', async () => {
  const { usage, calls } = service({ listed: [] });
  for (const [state, names] of [
    ['all', ['a']],
    ['gone', 'a'],
    ['gone', [1]],
    ['gone', []],
  ]) {
    assert.deepEqual(await usage.remove(state, names), { ok: false, error: 'Pick the graphs to delete' });
  }
  assert.equal(calls.length, 0);
  const down = service({
    listed: [],
    client: {
      call: async () => {
        throw new Error('down');
      },
    },
  });
  assert.deepEqual(await down.usage.remove('gone', ['a']), { ok: false, error: 'down' });
});

test("reindex reads the folder of a project's graph again and waits for the end", async (t) => {
  const { dir } = fixture(t);
  const root = dir('shop');
  const listed = [graph('shop', root), graph('docs', dir('shop', 'docs'))];
  const projects = [{ id: 'p', name: 'Shop', root }];
  const { usage, asked } = service({ listed, projects });
  await measured(usage);
  assert.deepEqual(await usage.reindex('shop'), { ok: true });
  assert.deepEqual(asked('index'), [['index', 'p', root, { wait: true }]]);
  assert.equal(usage.get().measuring, true, 'its size changed');
  await usage.idle();
  assert.deepEqual(await usage.reindex('docs'), { ok: false, error: "This graph is not of a project's folder" });
  assert.deepEqual(await usage.reindex('nope'), { ok: false, error: "This graph is not of a project's folder" });

  const bad = service({ listed, projects, knowledge: { index: async () => ({ ok: true, job: { state: 'failed', error: 'too big' } }) } });
  await measured(bad.usage);
  assert.deepEqual(await bad.usage.reindex('shop'), { ok: false, error: 'too big' });
  const quiet = service({ listed, projects, knowledge: { index: async () => ({ ok: true, job: { state: 'cancelled', error: null } }) } });
  await measured(quiet.usage);
  assert.deepEqual(await quiet.usage.reindex('shop'), { ok: false, error: 'The folder could not be indexed' });
  const broken = service({
    listed,
    projects,
    knowledge: {
      index: async () => {
        throw new Error('no CBM');
      },
    },
  });
  await measured(broken.usage);
  assert.deepEqual(await broken.usage.reindex('shop'), { ok: false, error: 'no CBM' });
  assert.deepEqual(await service({ listed: [] }).usage.reindex('shop'), { ok: false, error: "This graph is not of a project's folder" }, 'nothing measured yet');
});

test("left to itself it keeps an answer for minutes, by the computer's clock", async () => {
  let asked = 0;
  const usage = createGraphUsage({
    listProjects: () => [],
    client: {
      call: async () => {
        asked += 1;
        return { projects: [] };
      },
    },
    knowledge: {},
  });
  await usage.idle();
  assert.equal(asked, 0, 'nothing is measured until someone asks');
  const before = Date.now();
  const answer = await measured(usage);
  assert.ok(answer.measuredAt >= before);
  assert.equal(usage.get().measuring, false);
  assert.equal(asked, 1);
});

test('the channels take what a page may give', async (t) => {
  const { dir, temp } = fixture(t);
  const root = dir('shop');
  const listed = [graph('shop', root, 2), graph('old', path.join(temp, 'old'), 1)];
  const handlers = new Map();
  let lists = 0;
  registerGraphUsage(
    { handle: (channel, fn) => handlers.set(channel, fn) },
    {
      listProjects: () => [{ id: 'p', name: 'Shop', root }],
      client: {
        call: async (tool) => {
          if (tool === 'list_projects') lists += 1;
          return { projects: listed };
        },
      },
      knowledge: { settingsFor: () => ({ names: {} }), index: async () => ({ job: { state: 'succeeded' } }) },
    },
  );
  const ask = (channel, ...args) => handlers.get(channel)({}, ...args);
  const settled = () =>
    new Promise((resolve) => {
      setTimeout(resolve, 10);
    });
  ask('get-graph-usage');
  await settled();
  assert.equal(ask('get-graph-usage', 'yes').measuring, false, 'only a real yes measures again');
  assert.equal(ask('get-graph-usage', true).measuring, true);
  await settled();
  assert.equal(lists, 2);
  assert.deepEqual((await ask('delete-graphs', 'gone', ['old'])).deleted, ['old']);
  assert.deepEqual(await ask('reindex-graph', 'shop'), { ok: true });
});

test('a listing whose entries are not what CBM gives keeps what can be read', async () => {
  /** @type {unknown} */
  let projects = [{ name: 7, root_path: 4 }, null, { name: 'bare', root_path: '/no/such/folder', size_bytes: 'big' }];
  const usage = createGraphUsage({ listProjects: () => [], client: { call: async () => ({ projects, has_more: false }) }, knowledge: {} });
  usage.get();
  await usage.idle();
  assert.deepEqual(
    usage.get().graphs.map(({ name, bytes }) => ({ name, bytes })),
    [{ name: 'bare', bytes: 0 }],
  );
  projects = 'none';
  usage.get({ force: true });
  await usage.idle();
  assert.deepEqual(usage.get().graphs, []);
});
