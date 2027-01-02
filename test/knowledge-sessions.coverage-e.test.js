// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// More of the tests of knowledge.coverage-e.test.js.

const { test } = require('node:test');
const assert = require('node:assert/strict');
const childProcess = require('node:child_process');
const fs = require('node:fs');
const path = require('node:path');
const { knowledge, setup, graphOn, registrations, locator, flush } = require('../testing/knowledge-rig');
const { tempDir } = require('./helpers/knowledge-coverage-e-world');

const isRoot = process.getuid?.() === 0;

// --- the MCP server of a session ---

test('a Claude session of a project with the graph on gets a config file with the server, unless the agent has it already', () => {
  const dir = tempDir();
  const clock = { t: 1000 };
  const rig = setup({ over: { cbmDir: dir, now: () => clock.t } });
  graphOn(rig.db, 'p1', { toolProfile: 'scout' });
  const first = knowledge.sessionLaunch('p1', 'claude');
  const file = path.join(dir, 'mcp-scout.json');
  assert.deepEqual(first, { mcpConfig: file, claudeServers: { 'codebase-memory-mcp': { type: 'stdio', command: '/opt/cbm/codebase-memory-mcp', args: ['--tool-profile=scout'] } } });
  assert.deepEqual(JSON.parse(fs.readFileSync(file, 'utf8')).mcpServers, first.claudeServers);
  const before = fs.statSync(file).mtimeMs;
  assert.deepEqual(knowledge.sessionLaunch('p1', 'claude'), first);
  assert.equal(fs.statSync(file).mtimeMs, before, 'the same text is not written again');
  registrations.claude = { type: 'stdio' };
  clock.t += 20_000;
  assert.deepEqual(knowledge.sessionLaunch('p1', 'claude'), {}, 'the account has it already');
  registrations.claude = null;
  clock.t += 20_000;
  const seen = [];
  locator.registeredServer = (options) => {
    seen.push(options);
    return options ? { type: 'stdio' } : null;
  };
  try {
    assert.deepEqual(knowledge.sessionLaunch('p1', 'claude', '/accounts/work.json'), {});
    assert.deepEqual(seen.at(-1), { configPath: '/accounts/work.json' });
  } finally {
    locator.registeredServer = () => registrations.claude;
  }
});

test('a Claude session gets nothing when the folder for the config is missing or cannot be written', () => {
  const warned = [];
  const dir = tempDir();
  const blocked = path.join(dir, 'a-file');
  fs.writeFileSync(blocked, '');
  const rig = setup({ over: { cbmDir: blocked, log: { warn: (...a) => warned.push(a) } } });
  graphOn(rig.db, 'p1');
  assert.deepEqual(knowledge.sessionLaunch('p1', 'claude'), {});
  assert.equal(warned[0][0], '[knowledge] could not write the MCP config');
  const none = setup({ over: { cbmDir: undefined } });
  graphOn(none.db, 'p1');
  assert.deepEqual(knowledge.sessionLaunch('p1', 'claude'), {});
  const viaFunction = setup({ over: { cbmDir: () => dir } });
  graphOn(viaFunction.db, 'p1');
  assert.equal(knowledge.sessionLaunch('p1', 'claude').mcpConfig, path.join(dir, 'mcp-all.json'));
});

test('Codex and OpenCode sessions are given the server to start, unless they have it, and other agents nothing', () => {
  const rig = setup();
  graphOn(rig.db, 'p1', { toolProfile: 'analysis' });
  const bin = '/opt/cbm/codebase-memory-mcp';
  assert.deepEqual(knowledge.sessionLaunch('p1', 'codex'), { mcpServers: [{ name: 'codebase-memory-mcp', command: bin, args: ['--tool-profile=analysis'] }] });
  assert.deepEqual(knowledge.sessionLaunch('p1', 'opencode'), { opencodeServer: { name: 'codebase-memory-mcp', config: { type: 'local', command: [bin, '--tool-profile=analysis'] } } });
  assert.deepEqual(knowledge.sessionLaunch('p1', 'gemini'), {});
  assert.deepEqual(knowledge.sessionLaunch(null, 'codex'), {});
  assert.deepEqual(knowledge.sessionLaunch('p2', 'codex'), {});
  registrations.codex = true;
  registrations.opencode = true;
  const fresh = setup({ over: { now: () => 99_999_999 } });
  graphOn(fresh.db, 'p1');
  assert.deepEqual(knowledge.sessionLaunch('p1', 'codex'), {});
  assert.deepEqual(knowledge.sessionLaunch('p1', 'opencode'), {});
  fresh.client.setFound({ path: '/x', version: '0', ok: false });
  assert.deepEqual(knowledge.sessionLaunch('p1', 'codex'), {});
  const off = setup();
  assert.deepEqual(knowledge.sessionLaunch('p1', 'codex'), {});
  assert.ok(off);
});

test('what the agents have is read again after a while, and not at every call', () => {
  const clock = { t: 1000 };
  setup({ over: { now: () => clock.t } });
  assert.deepEqual(knowledge.agentsStatus(), { claude: 'session', codex: 'session', opencode: 'session' });
  registrations.codex = true;
  assert.equal(knowledge.agentsStatus().codex, 'session', 'cached');
  clock.t += 16_000;
  assert.equal(knowledge.agentsStatus().codex, 'global');
  const rig = setup({ over: { now: () => clock.t } });
  rig.client.setFound(null);
  assert.deepEqual(knowledge.agentsStatus(), { claude: null, codex: 'global', opencode: null });
});

// --- CBM's installer ---

test("CBM's installer is asked for a dry run first, and a real run tells the app the agents changed", async () => {
  const ran = [];
  const rig = setup({
    over: {
      runInstall: async (bin, args) => {
        ran.push(args);
        return { ok: true, output: 'would change 3 files', error: null };
      },
    },
  });
  assert.deepEqual(await knowledge.installAgents(), { ok: true, dryRun: true, output: 'would change 3 files', error: null });
  assert.deepEqual(await knowledge.installAgents({ dryRun: false }), { ok: true, dryRun: false, output: 'would change 3 files', error: null });
  assert.deepEqual(ran, [
    ['install', '--dry-run', '-n'],
    ['install', '-y'],
  ]);
  assert.deepEqual(rig.events.filter((e) => e.reason === 'agents').length, 1);
  const failing = setup({ over: { runInstall: async () => ({ ok: false, error: 'exit 1' }) } });
  assert.deepEqual(await knowledge.installAgents(), { ok: false, dryRun: true, output: '', error: 'exit 1' });
  assert.ok(failing);
});

test("CBM's installer is run as a program, its output joined and a failure told by its first line", async () => {
  const real = childProcess.execFile;
  const answers = [
    [null, 'installed', 'warning'],
    [new Error('exit 1\nsecond line'), '', ''],
    [null, undefined, undefined],
  ];
  let n = 0;
  childProcess.execFile = (bin, args, options, callback) => {
    callback(...answers[n++]);
  };
  try {
    setup({ over: { runInstall: undefined } });
    assert.deepEqual(await knowledge.installAgents(), { ok: true, dryRun: true, output: 'installed\nwarning', error: null });
    assert.deepEqual(await knowledge.installAgents(), { ok: false, dryRun: true, output: '', error: 'exit 1' });
    assert.deepEqual(await knowledge.installAgents(), { ok: true, dryRun: true, output: '', error: null });
  } finally {
    childProcess.execFile = real;
  }
});

// --- the program ---

test('the program is downloaded once at a time, step by step, and what fails is kept to show', async () => {
  let release;
  let steps;
  const rig = setup();
  locator.downloadCbm = ({ onStep }) => {
    steps = onStep;
    return new Promise((resolve) => {
      release = resolve;
    });
  };
  try {
    const first = knowledge.downloadBinary();
    assert.deepEqual(knowledge.binary().binary.download, { step: 'download', error: null, done: false });
    assert.deepEqual(await knowledge.downloadBinary(), { ok: true, already: true });
    steps('extract');
    assert.equal(knowledge.binary().binary.download.step, 'extract');
    release({ path: '/home/u/.local/bin/codebase-memory-mcp', version: '0.12.1' });
    assert.equal((await first).ok, true);
    assert.equal(knowledge.binary().binary.download, null);
    assert.equal(rig.client.resets, 1);
    locator.downloadCbm = async () => {
      throw new Error('offline');
    };
    await assert.rejects(knowledge.downloadBinary(), /offline/);
    assert.deepEqual(knowledge.binary().binary.download, { step: 'download', error: 'offline', done: true });
    locator.downloadCbm = ({ onStep }) => {
      onStep('verify');
      return Promise.reject(new Error('bad checksum'));
    };
    await assert.rejects(knowledge.downloadBinary(), /bad checksum/);
    assert.equal(knowledge.binary().binary.download.step, 'verify');
  } finally {
    locator.downloadCbm = async () => ({ path: '/home/u/.local/bin/codebase-memory-mcp', version: '0.12.1' });
  }
});

test('a download whose last step fails is shown as a failed download, from the step it was at', async () => {
  const rig = setup();
  rig.client.reset = () => {
    throw new Error('session would not reset');
  };
  await assert.rejects(knowledge.downloadBinary(), /session would not reset/);
  assert.deepEqual(knowledge.binary().binary.download, { step: 'download', error: 'session would not reset', done: true });
  assert.equal(rig.events.at(-1).reason, 'download');
});

test('after a download the defaults of CBM are applied, and a failure there is only logged', async () => {
  const warned = [];
  setup({
    over: {
      log: { warn: (...a) => warned.push(a) },
      runConfig: async () => {
        throw new Error('config unreadable');
      },
    },
  });
  await knowledge.downloadBinary();
  await flush();
  await flush();
  assert.deepEqual(warned, [['[knowledge] could not apply the CBM defaults', 'config unreadable']]);
  const info = knowledge.binary();
  assert.deepEqual([info.ok, info.settings, info.client.running], [true, { binaryPath: null }, true]);
  assert.equal(info.binary.found.version, '0.12.1');
});

// --- the brief in the project's files ---

test('a project that turns the graph on loses the kit block of its brief, and its brief is synced', async () => {
  const root = tempDir();
  fs.writeFileSync(path.join(root, 'CLAUDE.md'), '# Rules\n\n<!-- cbm:start -->\nold kit\n<!-- cbm:end -->\n\nMore\n');
  fs.writeFileSync(path.join(root, 'AGENTS.md'), 'No kit here\n');
  const synced = [];
  setup({
    projects: { p1: [] },
    projectExtra: { p1: { root } },
    over: {
      syncBrief: (id) => {
        synced.push(id);
        return Promise.reject(new Error('sync failed'));
      },
    },
  });
  knowledge.setSettings('p1', { enabled: true });
  await flush();
  assert.equal(fs.readFileSync(path.join(root, 'CLAUDE.md'), 'utf8'), '# Rules\n\nMore\n');
  assert.equal(fs.readFileSync(path.join(root, 'AGENTS.md'), 'utf8'), 'No kit here\n');
  assert.deepEqual(synced, ['p1']);
});

test('the kit block goes from a brief that is not UTF-8 with every other byte as it was', async () => {
  const root = tempDir();
  const file = path.join(root, 'CLAUDE.md');
  fs.writeFileSync(file, Buffer.from('R\xe8gles\n\n<!-- cbm:start -->\nold kit\n<!-- cbm:end -->\n\nd\xe9j\xe0\n', 'latin1'));
  setup({ projects: { p1: [] }, projectExtra: { p1: { root } }, over: { syncBrief: () => Promise.resolve() } });
  knowledge.setSettings('p1', { enabled: true });
  await flush();
  assert.deepEqual(fs.readFileSync(file), Buffer.from('R\xe8gles\n\nd\xe9j\xe0\n', 'latin1'));
});

test('a brief that cannot be tidied is only warned about, and the sync still runs', async (t) => {
  if (isRoot) return t.skip('a root user can write a read-only file');
  const root = tempDir();
  const file = path.join(root, 'CLAUDE.md');
  fs.writeFileSync(file, 'a\n<!-- cbm:start -->\nkit\n<!-- cbm:end -->\n');
  fs.chmodSync(file, 0o400);
  const warned = [];
  const synced = [];
  setup({ projects: { p1: [] }, projectExtra: { p1: { root } }, over: { log: { warn: (...a) => warned.push(a) }, syncBrief: (id) => synced.push(id) } });
  knowledge.setSettings('p1', { enabled: true });
  assert.equal(warned[0][0], '[knowledge] could not tidy the brief');
  assert.deepEqual(synced, ['p1']);
});

test('a link that ends after the project was deleted does not sync a brief', async () => {
  const synced = [];
  const rig = setup({
    handlers: {},
    over: { syncBrief: (id) => synced.push(id) },
  });
  rig.client.handlers.list_projects = () => {
    rig.db.rows.projects = rig.db.rows.projects.filter((p) => p.id !== 'p1');
    return {
      projects: [
        { name: 'api', root_path: '/work/api' },
        { name: 'web', root_path: '/work/web' },
      ],
      has_more: false,
    };
  };
  rig.client.handlers.index_repository = () => {
    throw new Error('no link');
  };
  rig.db.setSetting('knowledge:p1', { names: { '/work/api': 'api', '/work/web': 'web' }, indexed: { '/work/api': true, '/work/web': true } });
  await assert.rejects(knowledge.linkCrossRepo('p1'), /No folder could be linked/);
  assert.deepEqual(synced, []);
});
