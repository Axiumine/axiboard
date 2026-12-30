// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// scripts/knowledge-routing-check.js: the brief's table, the paging of the
// graph's rows and the whole check, against a stub of the CBM client (nothing
// is started, nothing is read from the home folder).
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawnSync } = require('node:child_process');

const clientPath = require.resolve('../src/main/cbm-client');
const locatorPath = require.resolve('../src/main/cbm-locator');
const scriptPath = require.resolve('../scripts/knowledge-routing-check.js');

/** The script loaded with its client and locator replaced by `client` and `found`. */
function load({ client, found = { path: '/cbm', version: '1.0.0', ok: true }, started = [] }) {
  const saved = [clientPath, locatorPath, scriptPath].map((p) => [p, require.cache[p]]);
  const stub = (p, exports) => {
    require.cache[p] = { id: p, filename: p, loaded: true, children: [], paths: [], exports };
  };
  stub(clientPath, {
    createCbmClient: (options) => {
      started.push(options.cwd);
      // The check starts CBM quietly, in the home folder, which CBM never indexes.
      options.log.warn();
      options.log.info();
      assert.equal(options.locate(), found);
      return client;
    },
  });
  stub(locatorPath, { locateCbm: () => found });
  delete require.cache[scriptPath];
  const mod = require(scriptPath);
  return {
    mod,
    restore: () => {
      for (const [p, entry] of saved) {
        if (entry) require.cache[p] = entry;
        else delete require.cache[p];
      }
    },
  };
}

/** Runs `fn` with console.log, console.error and process.exit captured. */
async function captured(fn) {
  const out = [];
  const saved = { log: console.log, error: console.error, exit: process.exit, code: process.exitCode };
  console.log = (...a) => out.push(a.join(' '));
  console.error = (...a) => out.push(`ERR ${a.join(' ')}`);
  process.exit = (code) => {
    throw Object.assign(new Error(`exit ${code}`), { exitCode: code });
  };
  try {
    await fn();
    return { out, code: process.exitCode ?? 0, error: null };
  } catch (error) {
    return { out, code: process.exitCode ?? 0, error };
  } finally {
    console.log = saved.log;
    console.error = saved.error;
    process.exit = saved.exit;
    process.exitCode = saved.code;
  }
}

function withTemp(fn) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'routing-cov-'));
  return Promise.resolve(fn(dir)).finally(() => fs.rmSync(dir, { recursive: true, force: true }));
}

const brief = (rows) => `# Project\n\n## Code graph (codebase-memory-mcp)\n\n| Folder | CBM project |\n|---|---|\n${rows.join('\n')}\n`;

/** A fake client: `rows` by project for query_graph, in pages of `pageSize`; `schema` by project for get_graph_schema. */
function fakeClient({ projects, rows = {}, schema = {}, pageSize = 1000 }) {
  const calls = [];
  const client = {
    stopped: 0,
    stop() {
      this.stopped += 1;
    },
    async call(tool, args) {
      calls.push([tool, args]);
      if (tool === 'list_projects') return { projects };
      if (tool === 'get_graph_schema') {
        const answer = schema[args.project];
        if (answer instanceof Error) throw answer;
        return answer || {};
      }
      const all = rows[args.project] || [];
      const start = args.cursor ? Number(args.cursor) : 0;
      const page = all.slice(start, start + pageSize);
      return { rows: page, next_cursor: start + pageSize < all.length ? String(start + pageSize) : null };
    },
  };
  return { client, calls };
}

test('the table of the brief gives the graphs and the repositories inside', () => {
  const { mod, restore } = load({ client: {} });
  try {
    const parsed = mod.parseTable(
      brief(['| `/w/app` (the app) | `app` |', '| `/w/app/mods/a` (inside `/w/app`) | in `app` |', '| `/w/app/mods/b` (inside `/w/app`) | `b-graph` (a graph of its own) |', '| `/w/app/mods/c` (inside `/w/app`) | not indexed |', '| `/w/app/mods/d` (inside `/w/app`) | something else |', '| not a row |']),
    );
    assert.deepEqual(parsed.graphs, [{ folder: '/w/app', name: 'app', note: '(the app)' }]);
    assert.deepEqual(
      parsed.modules.map((m) => [m.path, m.where, m.graph]),
      [
        ['/w/app/mods/a', 'in', 'app'],
        ['/w/app/mods/b', 'own', 'b-graph'],
        ['/w/app/mods/c', 'out', null],
        ['/w/app/mods/d', 'unknown', null],
      ],
    );
    assert.throws(() => mod.parseTable('# no section'), /no "Code graph" section/);
  } finally {
    restore();
  }
});

test('a row is read up to its last bar, and its note up to the first bar with a graph on one line after it', () => {
  const { mod, restore } = load({ client: {} });
  try {
    const rows = ['| `/w/one` | `one` |  ', '| `/w/two` (inside `/w/one`) | in `one` | more |', '| `/w/open` | `open` ', '| `/w/single` |', '| `/w/empty` ||', '| `/w/blank` (inside `/w/one`) |   |', '| `/w/broken` a\rnote | `broken` |', '| `/w/split` | `a\u2028b` |'];
    const parsed = mod.parseTable(brief(rows));
    assert.deepEqual(parsed.graphs, [{ folder: '/w/one', name: 'one', note: '' }]);
    assert.deepEqual(parsed.modules, [
      { path: '/w/two', where: 'in', graph: 'one' },
      { path: '/w/blank', where: 'unknown', graph: null },
    ]);
  } finally {
    restore();
  }
});

test('the brief is CLAUDE.md, or AGENTS.md without one, and a folder with neither is an error', () =>
  withTemp((dir) => {
    const { mod, restore } = load({ client: {} });
    try {
      assert.throws(() => mod.readBrief(dir), /No CLAUDE\.md or AGENTS\.md in /);
      fs.writeFileSync(path.join(dir, 'AGENTS.md'), 'agents');
      assert.equal(mod.readBrief(dir), 'agents');
      fs.writeFileSync(path.join(dir, 'CLAUDE.md'), 'claude');
      assert.equal(mod.readBrief(dir), 'claude');
      assert.equal(mod.inside('/a/b/c', '/a/b'), true);
      assert.equal(mod.inside('/a/b', '/a/b'), true);
      assert.equal(mod.inside('/a/x', '/a/b'), false);
      assert.equal(mod.inside('/other', '/a/b'), false);
    } finally {
      restore();
    }
  }));

test('the rows of a graph are read page after page, as arrays or as objects, until there is no more', async () => {
  const { client, calls } = fakeClient({ projects: [], rows: { p: [['a'], { f: 'b' }, ['c']] }, pageSize: 2 });
  const { mod, restore } = load({ client });
  try {
    assert.deepEqual(await mod.allRows(client, 'p', 'MATCH (f:File) RETURN f.file_path'), [['a'], ['b'], ['c']]);
    assert.equal(calls.length, 2);
    assert.equal(calls[1][1].cursor, '2');
    assert.equal(calls[0][1].project, 'p');
    const empty = { call: async () => ({ next_cursor: 'again' }) };
    assert.deepEqual(await mod.allRows(empty, 'p', 'q'), []);
  } finally {
    restore();
  }
});

test('with every file where the brief says, the check passes and says how many files each graph has', () =>
  withTemp(async (dir) => {
    const outer = path.join(dir, 'outer');
    const inner = path.join(outer, 'inner');
    const mods = path.join(outer, 'mods');
    fs.mkdirSync(inner, { recursive: true });
    fs.writeFileSync(
      path.join(dir, 'CLAUDE.md'),
      brief([
        `| \`${outer}\` (the app) | \`outer\` |`,
        `| \`${inner}\` (the library) | \`inner\` |`,
        `| \`${mods}/a\` (inside \`${outer}\`) | in \`outer\` |`,
        `| \`${mods}/b\` (inside \`${outer}\`) | \`b-graph\` (a graph of its own) |`,
        `| \`${mods}/c\` (inside \`${outer}\`) | not indexed |`,
        `| \`${mods}/d\` (inside \`${outer}\`) | something |`,
      ]),
    );
    const { client } = fakeClient({
      projects: [
        { name: 'outer', root_path: outer },
        { name: 'inner', root_path: inner },
      ],
      rows: { outer: [['src/x.ts'], ['mods/a/f.ts']], inner: [['lib.ts']] },
      schema: { outer: { edge_types: [{ type: 'CROSS_CALLS', count: 3 }, { type: 'CALLS', count: 9 }, ['CROSS_IMPORTS', 2]] }, inner: { edge_types: { rows: [['CROSS_X', 4]] } } },
    });
    const { mod, restore } = load({ client });
    try {
      const { out, code, error } = await captured(() => mod.main([dir]));
      assert.equal(error, null);
      assert.equal(code, 0);
      assert.equal(out[0], 'Brief: 2 graphs, 4 repositories inside\n');
      assert.match(out[1], /^ {2}outer\s+3 files?|^ {2}outer\s+2 files, 5 cross-repo links/);
      assert.match(out.join('\n'), /inner\s+1 files, 4 cross-repo links/);
      assert.match(out.join('\n'), /One file, one graph: yes/);
      assert.match(out.join('\n'), /every file where the brief says/);
      assert.match(out.join('\n'), /ok .*mods\/a: the brief says in \(outer\); 1 files in outer/);
      assert.match(out.join('\n'), /ok .*mods\/b: the brief says own \(b-graph\); 0 files in no graph/);
      assert.match(out.join('\n'), /ok .*mods\/c: the brief says out; 0 files in no graph/);
      assert.equal(client.stopped, 1);
    } finally {
      restore();
    }
  }));

test('a file in two graphs, one in the wrong graph, a repository out of place and a graph CBM lacks are all reported, with exit 1', () =>
  withTemp(async (dir) => {
    const outer = path.join(dir, 'outer');
    const inner = path.join(outer, 'inner');
    fs.mkdirSync(inner, { recursive: true });
    const report = path.join(dir, 'report.json');
    fs.writeFileSync(path.join(dir, 'AGENTS.md'), brief([`| \`${outer}\` (the app) | \`outer\` |`, `| \`${inner}\` (the library) | \`inner\` |`, `| \`${dir}/ghost\` (missing) | \`ghost\` |`, `| \`${outer}/mods/c\` (inside \`${outer}\`) | not indexed |`, `| \`${outer}/mods/a\` (inside \`${outer}\`) | in \`inner\` |`]));
    const many = Array.from({ length: 7 }, (_, i) => [`inner/f${i}.ts`]);
    const { client } = fakeClient({
      projects: [
        { name: 'outer', root_path: outer },
        { name: 'inner', root_path: inner },
      ],
      rows: { outer: [['inner/lib.ts'], ['mods/c/f.ts'], ['mods/a/g.ts'], ...many], inner: [['lib.ts'], ['x.ts']] },
      schema: { outer: new Error('no schema'), inner: { edge_types: [] } },
    });
    const started = [];
    const { mod, restore } = load({ client, started });
    const savedJson = process.env.ROUTING_JSON;
    try {
      process.env.ROUTING_JSON = report;
      const { out, code } = await captured(() => mod.main([dir]));
      const text = out.join('\n');
      assert.equal(code, 1);
      assert.match(text, /ghost\s+not in CBM/);
      assert.match(text, /outer\s+\d+ files {2}/);
      assert.match(text, /One file, one graph: 1 files in two graphs or more/);
      assert.match(text, /inner\/lib\.ts: outer, inner/);
      assert.match(text, /Routing \(innermost folder of the table\): \d+ files in another graph/);
      assert.match(text, /BAD .*mods\/c: the brief says out; 1 files in outer/);
      assert.match(text, /BAD .*mods\/a: the brief says in \(inner\); 1 files in outer/);
      assert.equal((text.match(/the brief says inner$/gm) || []).length, 5, 'only five of the misrouted files are listed');
      const saved = JSON.parse(fs.readFileSync(report, 'utf8'));
      assert.equal(saved.duplicates.length, 1);
      assert.ok(saved.misrouted.length > 5);
      assert.equal(client.stopped, 1);
      assert.deepEqual(started, [os.homedir()]);
    } finally {
      if (savedJson === undefined) delete process.env.ROUTING_JSON;
      else process.env.ROUTING_JSON = savedJson;
      restore();
    }
  }));

test('an edge type with no name or no count is not a cross-repo link, and a CBM that lists no projects lacks every graph', () =>
  withTemp(async (dir) => {
    fs.writeFileSync(path.join(dir, 'CLAUDE.md'), brief([`| \`${dir}\` (x) | \`x\` |`]));
    const edges = [{}, { type: 'CROSS_NONE' }, { type: 'CROSS_TWO', count: 2 }, ['CALLS', 5]];
    const { client } = fakeClient({ projects: [{ name: 'x', root_path: dir }], rows: { x: [] }, schema: { x: { edge_types: edges } } });
    const { mod, restore } = load({ client });
    try {
      const { out, code } = await captured(() => mod.main([dir]));
      assert.equal(code, 0);
      assert.match(out.join('\n'), /x\s+0 files, 2 cross-repo links/);
    } finally {
      restore();
    }
    const none = fakeClient({ projects: undefined });
    const again = load({ client: none.client });
    try {
      const { out, code } = await captured(() => again.mod.main([dir]));
      assert.equal(code, 0);
      assert.match(out.join('\n'), /x\s+not in CBM/);
    } finally {
      again.restore();
    }
  }));

test('the check needs a folder, a brief with the table and a CBM that is recent enough', () =>
  withTemp(async (dir) => {
    const { client } = fakeClient({ projects: [] });
    let { mod, restore } = load({ client });
    try {
      const usage = await captured(() => mod.main([]));
      assert.equal(usage.error.exitCode, 2);
      assert.deepEqual(usage.out, ['ERR Usage: node scripts/knowledge-routing-check.js <project folder>']);
      fs.writeFileSync(path.join(dir, 'CLAUDE.md'), '# nothing');
      await assert.rejects(mod.main([dir]), /no "Code graph" section/);
    } finally {
      restore();
    }
    fs.writeFileSync(path.join(dir, 'CLAUDE.md'), brief([`| \`${dir}\` (x) | \`x\` |`]));
    for (const found of [null, { ok: false, path: '', version: '' }]) {
      ({ mod, restore } = load({ client, found }));
      try {
        await assert.rejects(mod.main([dir]), /No codebase-memory-mcp recent enough/);
      } finally {
        restore();
      }
    }
  }));

test('without arguments the script reads process.argv', () =>
  withTemp(async (dir) => {
    const { client } = fakeClient({ projects: [{ name: 'x', root_path: dir }], rows: { x: [] } });
    const { mod, restore } = load({ client });
    try {
      fs.writeFileSync(path.join(dir, 'CLAUDE.md'), brief([`| \`${dir}\` (x) | \`x\` |`]));
      const savedArgv = process.argv;
      process.argv = [process.argv[0], 'script', dir];
      try {
        const { code, out } = await captured(() => mod.main());
        assert.equal(code, 0);
        assert.match(out.join('\n'), /Brief: 1 graphs, 0 repositories inside/);
      } finally {
        process.argv = savedArgv;
      }
    } finally {
      restore();
    }
  }));

test('run as a command, a folder without a brief is said in one line, with exit 2', () =>
  withTemp((dir) => {
    const result = spawnSync(process.execPath, [scriptPath, dir], { encoding: 'utf8' });
    assert.equal(result.status, 2);
    assert.match(result.stderr, /^No CLAUDE\.md or AGENTS\.md in /);
    const usage = spawnSync(process.execPath, [scriptPath], { encoding: 'utf8' });
    assert.equal(usage.status, 2);
    assert.match(usage.stderr, /^Usage: node scripts\/knowledge-routing-check\.js <project folder>/);
  }));

test('run as a command without tsx in the environment, it registers tsx itself to read the TypeScript modules', () => {
  const env = { ...process.env, NODE_OPTIONS: '' };
  const usage = spawnSync(process.execPath, [scriptPath], { encoding: 'utf8', env });
  assert.equal(usage.status, 2);
  assert.match(usage.stderr, /^Usage: node scripts\/knowledge-routing-check\.js <project folder>/);
});
