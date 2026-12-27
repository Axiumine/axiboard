// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// knowledge.ts: the brief and the sessions of a project with the graph on, installers, deletes and refreshes.
const srcPaths = require('../testing/paths');
const { quiet, fakeDb, fakeProjects, fakeClient, registrations, fakeLocator, setup, graphOn } = require('./helpers/knowledge-index-rig');
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');

const knowledge = require(srcPaths.file('knowledge'));
const { waitUntil } = require('../testing/wait-until');

test('downloadBinary reports its steps and restarts the session', async () => {
  const { client, events } = setup();
  const r = await knowledge.downloadBinary();
  assert.equal(r.installed.version, '0.12.1');
  assert.equal(client.resets, 1);
  assert.ok(events.some((e) => e.reason === 'download'));
  assert.ok(events.some((e) => e.reason === 'binary'));
});

test('the git watcher is kept on for indexed folders of projects with the graph on', async () => {
  const db = fakeDb();
  db.addProject('p1', ['/work/api', '/work/web']);
  db.addProject('p2', ['/work/web', '/work/docs']);
  const watched = [];
  knowledge.init({
    db,
    log: quiet,
    projects: fakeProjects(db),
    locator: fakeLocator,
    emit() {},
    client: fakeClient({
      list_projects: () => ({
        projects: [
          { name: 'api', root_path: '/work/api' },
          { name: 'web', root_path: '/work/web' },
          { name: 'docs', root_path: '/work/docs' },
        ],
      }),
    }),
    watchRepo: (dir) => {
      watched.push(dir);
    },
  });
  await knowledge.status('p1');
  await knowledge.status('p2');
  assert.deepEqual(knowledge.watchEnabledFolders(), []);
  knowledge.setSettings('p1', { enabled: true });
  assert.deepEqual(watched.sort(), ['/work/api', '/work/web'], 'turning the graph on starts the watches');
  assert.deepEqual(knowledge.watchedFolders().sort(), ['/work/api', '/work/web']);
  knowledge.setSettings('p1', { autoRefresh: false });
  assert.deepEqual(knowledge.watchedFolders(), []);
  knowledge.stopWatching();
});

test('projects.js gives knowledge.js the folder check it relies on', () => {
  assert.equal(typeof require(srcPaths.file('projects')).requireAttachedFolder, 'function');
});

test('the brief gets a Code graph section only with the graph on, naming each indexed folder', async () => {
  const synced = [];
  const { db } = setup({
    handlers: {
      list_projects: () => ({
        projects: [
          { name: 'api', root_path: '/work/api' },
          { name: 'web', root_path: '/work/web' },
        ],
      }),
    },
  });
  assert.equal(knowledge.briefSection('p1'), '');
  graphOn(db, 'p1');
  assert.equal(knowledge.briefSection('p1'), '', 'on, but no graph to name yet');
  await knowledge.nameFor('p1', '/work/api');
  assert.equal(knowledge.briefSection('p1'), '', 'a name alone is not a graph');
  await knowledge.status('p1');
  const section = knowledge.briefSection('p1');
  assert.match(section, /^## Code graph \(codebase-memory-mcp\)/);
  assert.match(section, /\| `\/work\/api` \| `api` \|/);
  assert.match(section, /CROSS_HTTP_CALLS/, 'two folders linked');
  knowledge.setSettings('p1', { crossRepo: false });
  assert.doesNotMatch(knowledge.briefSection('p1'), /CROSS_HTTP_CALLS/);
  assert.ok(synced);
});

test('turning the graph on syncs the brief and drops the block the cbm-setup kit wrote', async (t) => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'kn-brief-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const managed = '<!-- axiboard:managed -->\n# Shop\n<!-- /axiboard:managed -->\n';
  fs.writeFileSync(path.join(root, 'CLAUDE.md'), `${managed}\n<!-- cbm:start -->\n## Code graph (codebase-memory-mcp)\nold\n<!-- cbm:end -->\n\nMy own notes.\n`);
  fs.writeFileSync(path.join(root, 'AGENTS.md'), `${managed}\nNothing else.\n`);
  const db = fakeDb();
  db.addProject('p1', ['/work/api']);
  db.rows.projects[0].root = root;
  const synced = [];
  knowledge.init({
    db,
    log: quiet,
    projects: fakeProjects(db),
    client: fakeClient({}),
    locator: fakeLocator,
    emit() {},
    syncBrief: async (id) => {
      synced.push(id);
    },
  });
  knowledge.setSettings('p1', { mode: 'fast' });
  assert.deepEqual(synced, [], 'nothing that changes the brief');
  knowledge.setSettings('p1', { enabled: true });
  assert.deepEqual(synced, ['p1']);
  assert.equal(fs.readFileSync(path.join(root, 'CLAUDE.md'), 'utf8'), `${managed}\nMy own notes.\n`);
  assert.equal(fs.readFileSync(path.join(root, 'AGENTS.md'), 'utf8'), `${managed}\nNothing else.\n`);
});

test("sessions get CBM's MCP server only with the graph on and when the agent has none of its own", async (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'kn-mcp-'));
  t.after(() => {
    fs.rmSync(dir, { recursive: true, force: true });
    registrations.claude = null;
    registrations.codex = false;
    registrations.opencode = false;
  });
  const db = fakeDb();
  db.addProject('p1', ['/work/api']);
  knowledge.init({ db, log: quiet, projects: fakeProjects(db), client: fakeClient({}), locator: fakeLocator, emit() {}, cbmDir: () => dir });
  assert.deepEqual(knowledge.sessionLaunch('p1', 'claude'), {}, 'graph off');
  knowledge.setSettings('p1', { enabled: true, toolProfile: 'scout' });
  const claude = knowledge.sessionLaunch('p1', 'claude');
  assert.equal(claude.mcpConfig, path.join(dir, 'mcp-scout.json'));
  assert.deepEqual(JSON.parse(fs.readFileSync(claude.mcpConfig, 'utf8')), { mcpServers: { 'codebase-memory-mcp': { type: 'stdio', command: '/opt/cbm/codebase-memory-mcp', args: ['--tool-profile=scout'] } } });
  // For a config that has other servers too (session-mcp-config.js).
  assert.deepEqual(claude.claudeServers, JSON.parse(fs.readFileSync(claude.mcpConfig, 'utf8')).mcpServers);
  assert.deepEqual(Object.keys(claude), ['mcpConfig', 'claudeServers']);
  assert.deepEqual(knowledge.sessionLaunch('p1', 'codex'), { mcpServers: [{ name: 'codebase-memory-mcp', command: '/opt/cbm/codebase-memory-mcp', args: ['--tool-profile=scout'] }] });
  // OpenCode's: added by the app to OpenCode's service, for the session's folder (opencode-graph.js).
  assert.deepEqual(knowledge.sessionLaunch('p1', 'opencode'), { opencodeServer: { name: 'codebase-memory-mcp', config: { type: 'local', command: ['/opt/cbm/codebase-memory-mcp', '--tool-profile=scout'] } } });
  assert.deepEqual(knowledge.sessionLaunch(null, 'claude'), {});
  registrations.claude = { command: '/opt/cbm/codebase-memory-mcp' };
  registrations.codex = true;
  knowledge.restart(); // drops what was read of the agents' configs
  assert.deepEqual(knowledge.sessionLaunch('p1', 'claude'), {}, "already in the agent's config");
  assert.deepEqual(knowledge.sessionLaunch('p1', 'codex'), {});
  assert.deepEqual(knowledge.agentsStatus(), { claude: 'global', codex: 'global', opencode: 'session' });
});

test('OpenCode follows the same rule as Claude and Codex: nothing when its own configuration has CBM, the graph is off or there is no CBM', async (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'kn-mcp-'));
  t.after(() => {
    fs.rmSync(dir, { recursive: true, force: true });
    registrations.claude = null;
    registrations.codex = false;
    registrations.opencode = false;
  });
  const db = fakeDb();
  db.addProject('p1', ['/work/api']);
  const client = fakeClient({});
  knowledge.init({ db, log: quiet, projects: fakeProjects(db), client, locator: fakeLocator, emit() {}, cbmDir: () => dir });
  const server = (profile) => ({ opencodeServer: { name: 'codebase-memory-mcp', config: { type: 'local', command: ['/opt/cbm/codebase-memory-mcp', ...profile] } } });
  const claudeAndCodex = () => [knowledge.sessionLaunch('p1', 'claude'), knowledge.sessionLaunch('p1', 'codex')];

  assert.deepEqual(knowledge.sessionLaunch('p1', 'opencode'), {}, 'graph off');
  knowledge.setSettings('p1', { enabled: true });
  const before = claudeAndCodex();
  assert.deepEqual(knowledge.agentsStatus(), { claude: 'session', codex: 'session', opencode: 'session' });
  assert.deepEqual(knowledge.sessionLaunch('p1', 'opencode'), server([]), 'the same profile as Claude and Codex: all');
  knowledge.setSettings('p1', { toolProfile: 'analysis' });
  assert.deepEqual(knowledge.sessionLaunch('p1', 'opencode'), server(['--tool-profile=analysis']));
  assert.deepEqual(knowledge.sessionLaunch('p1', 'codex').mcpServers[0].args, ['--tool-profile=analysis']);
  knowledge.setSettings('p1', { toolProfile: 'all' });
  assert.equal(JSON.stringify(knowledge.sessionLaunch('p1', 'opencode')).includes('CBM_CACHE_DIR'), false, 'never its own cache');

  // OpenCode's own configuration has CBM: nothing is added, and the settings say so.
  registrations.opencode = true;
  knowledge.restart();
  assert.deepEqual(knowledge.agentsStatus(), { claude: 'session', codex: 'session', opencode: 'global' });
  assert.deepEqual(knowledge.sessionLaunch('p1', 'opencode'), {});
  assert.deepEqual(claudeAndCodex(), before, "Claude's and Codex's do not change");
  registrations.opencode = false;
  knowledge.restart();

  // No CBM that can run.
  client.setFound({ path: '/opt/cbm/codebase-memory-mcp', version: '0.11.0', ok: false, source: 'installed' });
  assert.deepEqual(knowledge.agentsStatus(), { claude: null, codex: null, opencode: null });
  assert.deepEqual(knowledge.sessionLaunch('p1', 'opencode'), {});
  client.setFound(null);
  knowledge.restart();
  assert.deepEqual(knowledge.sessionLaunch('p1', 'opencode'), {});
  assert.equal((await knowledge.status('p1')).agents, null, 'the tab shows no agents without CBM');
});

test("turning the graph off tells OpenCode's sessions which folders lose it; turning it on, or nothing changing, does not", () => {
  const db = fakeDb();
  db.addProject('p1', ['/work/api', '/work/web']);
  db.rows.projects[0].root = '/work/proj';
  const off = [];
  knowledge.init({
    db,
    log: quiet,
    projects: fakeProjects(db),
    client: fakeClient({}),
    locator: fakeLocator,
    emit() {},
    timers: { setTimeout: () => 1, clearTimeout() {} },
    onGraphOff: (projectId, folders) => off.push([projectId, folders]),
  });
  knowledge.setSettings('p1', { enabled: false });
  knowledge.setSettings('p1', { enabled: true });
  knowledge.setSettings('p1', { mode: 'fast' });
  assert.deepEqual(off, []);
  knowledge.setSettings('p1', { enabled: false });
  assert.deepEqual(off, [['p1', ['/work/proj', '/work/api', '/work/web']]]);
  knowledge.setSettings('p1', { enabled: false });
  assert.equal(off.length, 1, 'once');
});

test('a folder that another project with the graph on still has is named as kept when the graph is turned off', () => {
  const db = fakeDb();
  db.addProject('p1', ['/work/shared', '/work/api']);
  db.addProject('p2', ['/work/shared']);
  db.addProject('p3', ['/work/api']);
  ['/work/one', '/work/two', '/work/three'].forEach((root, i) => {
    db.rows.projects[i].root = root;
  });
  const off = [];
  knowledge.init({
    db,
    log: quiet,
    projects: fakeProjects(db),
    client: fakeClient({}),
    locator: fakeLocator,
    emit() {},
    timers: { setTimeout: () => 1, clearTimeout() {} },
    onGraphOff: (...args) => off.push(args),
  });
  for (const id of ['p1', 'p2']) knowledge.setSettings(id, { enabled: true });
  knowledge.setSettings('p1', { enabled: false });
  // p2 has the graph on and the shared folder; p3, which has the other one, has it off.
  assert.deepEqual(off, [['p1', ['/work/one', '/work/shared', '/work/api'], ['/work/two', '/work/shared']]]);
});

test("the agents' installer runs as a dry run first, then for real", async () => {
  const ran = [];
  const db = fakeDb();
  db.addProject('p1', []);
  const events = [];
  knowledge.init({
    db,
    log: quiet,
    projects: fakeProjects(db),
    client: fakeClient({}),
    locator: fakeLocator,
    emit: (c, p) => events.push(p),
    runInstall: async (bin, args) => {
      ran.push([bin, ...args]);
      return { ok: true, output: 'would write ~/.claude.json' };
    },
  });
  const preview = await knowledge.installAgents();
  assert.equal(preview.dryRun, true);
  assert.equal(preview.output, 'would write ~/.claude.json');
  await knowledge.installAgents({ dryRun: false });
  assert.deepEqual(ran, [
    ['/opt/cbm/codebase-memory-mcp', 'install', '--dry-run', '-n'],
    ['/opt/cbm/codebase-memory-mcp', 'install', '-y'],
  ]);
  assert.ok(events.some((e) => e.reason === 'agents'));
});

test('a deleted graph is not rebuilt by the next change, and leaves the brief', async () => {
  const queue = [];
  const timers = {
    setTimeout: (fn) => {
      queue.push(fn);
      return queue.length;
    },
    clearTimeout: (id) => {
      queue[id - 1] = null;
    },
  };
  let listed = [{ name: 'api', root_path: '/work/api' }];
  setup({
    timers,
    handlers: {
      list_projects: () => ({ projects: listed }),
      delete_project: () => {
        listed = [];
        return { status: 'deleted' };
      },
    },
  });
  knowledge.setSettings('p1', { enabled: true });
  await knowledge.status('p1');
  assert.match(knowledge.briefSection('p1'), /`api`/);
  assert.equal(knowledge.scheduleRefresh('/work/api'), true);
  await knowledge.deleteIndex('p1', '/work/api');
  assert.equal(queue.filter(Boolean).length, 0, 'the refresh waiting is dropped');
  assert.equal(knowledge.scheduleRefresh('/work/api'), false);
  assert.doesNotMatch(knowledge.briefSection('p1'), /`api`/);
  assert.equal(knowledge.settingsFor('p1').names['/work/api'], 'api', 'the name is kept for the next index');
});

test('a graph deleted outside the app is noticed by the status', async () => {
  let listed = [{ name: 'api', root_path: '/work/api' }];
  setup({ handlers: { list_projects: () => ({ projects: listed }) } });
  await knowledge.status('p1');
  assert.equal(knowledge.settingsFor('p1').indexed['/work/api'], true);
  listed = [];
  await knowledge.status('p1');
  assert.equal(knowledge.settingsFor('p1').indexed['/work/api'], undefined);
});

test('a refresh links nothing again; an index does, once at a time', async () => {
  let release;
  const gate = new Promise((r) => {
    release = r;
  });
  const { client } = setup({
    handlers: {
      list_projects: () => ({
        projects: [
          { name: 'api', root_path: '/work/api' },
          { name: 'web', root_path: '/work/web' },
        ],
      }),
      index_repository: async (args) => {
        if (args.mode === 'cross-repo-intelligence') {
          await gate;
          return {};
        }
        return args.status ? { state: 'succeeded' } : { state: 'queued' };
      },
    },
  });
  await knowledge.status('p1');
  await knowledge.index('p1', '/work/api', { kind: 'refresh', wait: true });
  assert.equal(client.calls.filter((c) => c.args.mode === 'cross-repo-intelligence').length, 0);
  const first = knowledge.linkCrossRepo('p1');
  const second = knowledge.linkCrossRepo('p1');
  assert.equal(first, second, 'the second joins the first');
  release();
  await first;
  assert.equal(client.calls.filter((c) => c.args.mode === 'cross-repo-intelligence').length, 2, 'one pass over the two folders');
});

test('a change while a folder is read is read again after; a job CBM lost is given up', async () => {
  let release;
  const gate = new Promise((r) => {
    release = r;
  });
  let answer = 'running';
  const { db, client } = setup({
    handlers: {
      list_projects: () => ({ projects: [{ name: 'api', root_path: '/work/api' }] }),
      index_repository: async (args) => {
        if (!args.status) return { state: 'queued' };
        await gate;
        return answer === 'lost' ? { error: 'no such job' } : { state: answer };
      },
    },
  });
  graphOn(db, 'p1');
  await knowledge.status('p1');
  await knowledge.index('p1', '/work/api');
  const again = await knowledge.index('p1', '/work/api', { kind: 'refresh' });
  assert.equal(again.already, true);
  answer = 'succeeded';
  release();
  // The refresh reads the folder's .cbmignore (real file I/O) before it starts: wait until it
  // has started and ended, not a fixed time that a loaded machine overruns.
  const started = () => client.calls.filter((c) => c.tool === 'index_repository' && c.args.async);
  await waitUntil(async () => started().length >= 2 && (await knowledge.status('p1')).folders[0].job?.state === 'succeeded');
  const starts = started();
  assert.equal(starts.length, 2, 'the refresh asked for during the job ran after it');

  answer = 'lost';
  const st = await knowledge.index('p1', '/work/api', { wait: true });
  assert.equal(st.ok, true);
  const s2 = await knowledge.status('p1');
  assert.equal(s2.folders[0].job.state, 'failed');
  assert.match(s2.folders[0].job.error, /lost track/);
});

test('the graph is only read: write clauses and files out of the folder are refused', async () => {
  const { client } = setup({ handlers: { list_projects: () => ({ projects: [{ name: 'api', root_path: '/work/api' }] }), query_graph: () => ({ columns: [], rows: [] }), get_file_outline: () => ({}), check_index_coverage: () => ({}) } });
  await knowledge.status('p1');
  for (const q of ['MATCH (n) DETACH DELETE n', 'CREATE (n:Function {name: "x"})', 'MATCH (n) SET n.name = 1', 'match (n) remove n.x', 'MERGE (a)-[:CALLS]->(b)', 'CALL db.labels()', 'MATCH (n) /* x */ DELETE n']) {
    await assert.rejects(knowledge.query('p1', '/work/api', 'query_graph', { query: q }), /Only reading queries/, q);
  }
  for (const q of ["MATCH (f:Function) WHERE f.name = 'deleteUser' RETURN f.name", 'MATCH (f) WHERE f.name CONTAINS "create" RETURN f.set, f.create LIMIT 5', 'MATCH (a)-[:CALLS]->(b) RETURN a.name, b.name // set later']) {
    await knowledge.query('p1', '/work/api', 'query_graph', { query: q });
  }
  assert.equal(client.calls.filter((c) => c.tool === 'query_graph').length, 3);
  for (const bad of ['/etc/hosts', '../secrets.txt', 'src/../../x', 'C:\\x', '']) {
    await assert.rejects(knowledge.query('p1', '/work/api', 'get_file_outline', { file_path: bad }), /a path in the folder/, bad);
  }
  await assert.rejects(knowledge.query('p1', '/work/api', 'check_index_coverage', { paths: ['src/a.js', '../b.js'] }), /a path in the folder/);
  await knowledge.query('p1', '/work/api', 'get_file_outline', { file_path: 'src/app.js' });
  await knowledge.query('p1', '/work/api', 'check_index_coverage', { paths: ['src/a.js', 'lib/b.ts'] });
});
