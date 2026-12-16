// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// knowledge.ts, the rest: the decision record and the traces, CBM's own
// settings and the Lens, what a session of the project is given for CBM's MCP
// server, CBM's installer, the download of the program, and the tidy-up of the
// brief.
const { test, afterEach } = require('node:test');
const assert = require('node:assert/strict');
const childProcess = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { knowledge, setup, graphOn, registrations, locator, flush } = require('../testing/knowledge-rig');

const isRoot = process.getuid?.() === 0;
const roots = [];
function tempDir() {
  const dir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'knowledge-e-')));
  roots.push(dir);
  return dir;
}
afterEach(() => {
  registrations.claude = null;
  registrations.codex = false;
  registrations.opencode = false;
  for (const dir of roots.splice(0)) {
    try { fs.chmodSync(dir, 0o700); } catch { /* the folder is gone already */ }
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

/** The first folder of p1 named, as the tools that need a graph expect. */
function named(rig, extra = {}) {
  rig.db.setSetting('knowledge:p1', { names: { '/work/api': 'api' }, ...extra });
  return rig;
}

// --- the decision record ---

test('the decision record is read as an outline, or in the mode asked, with the page it asks for', async () => {
  const rig = named(setup({ handlers: { manage_adr: () => ({ sections: [] }) } }));
  await knowledge.adr('p1', '/work/api');
  await knowledge.adr('p1', '/work/api', null);
  await knowledge.adr('p1', '/work/api', { mode: 'nonsense', section_limit: 0, section_offset: -4 });
  await knowledge.adr('p1', '/work/api', { mode: 'get', section_limit: 900, section_offset: 3 });
  assert.deepEqual(rig.client.calls.map((c) => c.args), [
    { project: 'api', mode: 'outline' },
    { project: 'api', mode: 'outline' },
    { project: 'api', mode: 'outline', section_limit: 1, section_offset: 0 },
    { project: 'api', mode: 'get', section_limit: 500, section_offset: 3 },
  ]);
  assert.deepEqual(rig.events.filter((e) => e.reason === 'adr'), []);
});

test('the decision record is written as a whole or by sections, and what is wrong with it is said', async () => {
  const rig = named(setup({ handlers: { manage_adr: () => ({ ok: true }) } }));
  await knowledge.adr('p1', '/work/api', { mode: 'update', content: 'We use SQLite.' });
  await knowledge.adr('p1', '/work/api', { mode: 'set_sections', section_updates: { ['h'.repeat(300)]: 'text' } });
  assert.deepEqual(rig.client.calls.map((c) => Object.keys(c.args).sort()), [['content', 'mode', 'project'], ['mode', 'project', 'section_updates']]);
  assert.deepEqual(Object.keys(rig.client.calls[1].args.section_updates).map((k) => k.length), [200]);
  assert.equal(rig.events.filter((e) => e.reason === 'adr').length, 2);
  await assert.rejects(knowledge.adr('p1', '/work/api', { mode: 'update' }), /text is missing/);
  await assert.rejects(knowledge.adr('p1', '/work/api', { mode: 'update', content: 'x'.repeat(8001) }), /at most 8000 bytes/);
  for (const sections of [undefined, null, 'text', ['a']]) {
    await assert.rejects(knowledge.adr('p1', '/work/api', { mode: 'set_sections', section_updates: sections }), /map a heading to its text/);
  }
  await assert.rejects(knowledge.adr('p1', '/work/api', { mode: 'set_sections', section_updates: { a: 5 } }), /must be a string/);
});

// --- traces ---

test('traces are paths or caller and callee pairs; what has neither is counted as skipped', async () => {
  const rig = named(setup({ handlers: { ingest_traces: () => ({ ingested: 3 }) } }));
  const answer = await knowledge.ingestTraces('p1', '/work/api', {
    label: 'prod',
    traces: [
      { path: ['a', ' b ', 5, '  '], count: 4 },
      { path: ['only-one'] },
      { caller: ' x ', callee: 'y', count: 0 },
      { caller: 'x', callee: ' ' },
      { caller: 5, callee: 'y' },
      null,
      'text',
      { path: ['p'.repeat(600), 'q'], count: 2.5 },
    ],
  });
  assert.deepEqual(answer, { ok: true, label: 'prod', sent: 3, skipped: 5, result: { ingested: 3 } });
  assert.deepEqual(rig.client.calls[0].args.traces, [
    { path: ['a', 'b'], count: 4 },
    { caller: 'x', callee: 'y', count: 1 },
    { path: ['p'.repeat(500), 'q'], count: 1 },
  ]);
  assert.equal(rig.events.at(-1).reason, 'traces');
});

test('traces come as a list or inside an object with a label, and the label has a fallback', async () => {
  const rig = named(setup({ handlers: { ingest_traces: () => ({}) } }));
  const pair = [{ caller: 'a', callee: 'b' }];
  assert.equal((await knowledge.ingestTraces('p1', '/work/api', { traces: pair })).label, 'unlabeled');
  assert.equal((await knowledge.ingestTraces('p1', '/work/api', { traces: { label: 'from file', traces: pair } })).label, 'from file');
  assert.equal((await knowledge.ingestTraces('p1', '/work/api', { traces: { label: 7, traces: pair }, label: '   ' })).label, 'unlabeled');
  assert.equal((await knowledge.ingestTraces('p1', '/work/api', { traces: pair, label: 'l'.repeat(150) })).label.length, 100);
  assert.equal((await knowledge.ingestTraces('p1', '/work/api', null).catch((err) => err.message)), 'No traces: expected an array, or an object with "traces"');
  assert.equal(rig.client.calls.length, 4);
  assert.throws(() => knowledge.parseTraces(undefined), /No traces/);
  assert.throws(() => knowledge.parseTraces({ traces: [{ path: ['a'] }] }), /None of the traces/);
  assert.throws(() => knowledge.parseTraces(Array.from({ length: 10001 }, () => ({ caller: 'a', callee: 'b' }))), /At most 10000 traces/);
  assert.deepEqual(knowledge.parseTraces({ traces: pair, label: 'x' }).label, 'x');
});

test('traces from a file: a JSON list, and what is wrong with a file that is not one', async () => {
  const rig = named(setup({ handlers: { ingest_traces: () => ({ ok: true }) } }));
  const dir = tempDir();
  const good = path.join(dir, 'traces.json');
  fs.writeFileSync(good, JSON.stringify({ label: 'run 1', traces: [{ path: ['a', 'b'] }] }));
  assert.deepEqual((await knowledge.ingestTracesFile('p1', '/work/api', good)).sent, 1);
  assert.equal(rig.client.calls[0].args.label, 'run 1');
  assert.equal((await knowledge.ingestTracesFile('p1', '/work/api', good, 'mine')).label, 'mine');
  const bad = path.join(dir, 'bad.json');
  fs.writeFileSync(bad, '{not json');
  await assert.rejects(knowledge.ingestTracesFile('p1', '/work/api', bad), /not JSON/);
  await assert.rejects(knowledge.ingestTracesFile('p1', '/work/api', dir), /Pick a JSON file/);
  const big = path.join(dir, 'big.json');
  fs.writeFileSync(big, '');
  fs.truncateSync(big, 20 * 1024 * 1024 + 1);
  await assert.rejects(knowledge.ingestTracesFile('p1', '/work/api', big), /larger than 20 MB/);
  await assert.rejects(knowledge.ingestTracesFile('p1', '/work/api', path.join(dir, 'missing.json')), /ENOENT/);
});

// --- CBM's own settings and the Lens ---

const CONFIG_LIST = 'auto_index = true\nui_enabled = true\nui_port = 9800\nnot_a_key = 1\n  \n# note\nindex_max_files = off\n';

test('CBM\'s settings are read from its config list, and only the ones the app shows', async () => {
  setup({ over: { runConfig: async () => CONFIG_LIST } });
  const config = await knowledge.getConfig();
  assert.deepEqual(config.values, { auto_index: 'true', ui_enabled: 'true', ui_port: '9800', index_max_files: 'off' });
  assert.equal(config.keys, knowledge.CONFIG_KEYS);
});

test('a setting is checked by what it takes before CBM is asked to change it', async () => {
  const ran = [];
  setup({ over: { runConfig: async (bin, args) => { ran.push(args); return CONFIG_LIST; } } });
  for (const [key, value] of [['doc_candidates', 'auto'], ['auto_index', ' false '], ['ui_port', '9000'], ['auto_index_limit', '99999999999'], ['index_max_files', 'off'], ['index_max_rss_mb', '512']]) {
    await knowledge.setConfig(key, value);
  }
  assert.deepEqual(ran.filter((a) => a[1] === 'set').map((a) => a.slice(2)), [
    ['doc_candidates', 'auto'], ['auto_index', 'false'], ['ui_port', '9000'], ['auto_index_limit', '2147483647'], ['index_max_files', 'off'], ['index_max_rss_mb', '512'],
  ]);
  const wrong = [
    ['nope', '1', /Unknown setting: nope/],
    ['doc_candidates', 'maybe', /doc_candidates takes auto, true, false/],
    ['auto_watch', 'yes', /auto_watch takes true or false/],
    ['ui_port', '80', /between 1024 and 65535/],
    ['ui_port', 'x', /between 1024 and 65535/],
    ['auto_index_limit', '0', /auto_index_limit takes a whole number$/],
    ['index_max_files', '1.5', /index_max_files takes a whole number or off/],
  ];
  for (const [key, value, message] of wrong) await assert.rejects(knowledge.setConfig(key, value), message, `${key}=${value}`);
  assert.equal(ran.filter((a) => a[1] === 'set').length, 6, 'nothing wrong reached CBM');
});

test('a setting kind the app does not know is refused as unknown', async () => {
  setup();
  knowledge.CONFIG_KEYS.test_only = 'mystery';
  try {
    await assert.rejects(knowledge.setConfig('test_only', '1'), /Unknown setting: test_only/);
  } finally {
    delete knowledge.CONFIG_KEYS.test_only;
  }
});

test('without CBM nothing can be read or changed', async () => {
  const rig = setup();
  rig.client.setFound(null);
  await assert.rejects(knowledge.getConfig(), (err) => err.code === 'cbm-missing' && /not installed/.test(err.message));
  await assert.rejects(knowledge.setConfig('auto_index', 'true'), /not installed/);
  await assert.rejects(knowledge.installAgents(), /not installed/);
});

test('CBM is run for its settings as a program: the list counts even when it exits with an error, and a failure with nothing printed says why', async () => {
  const real = childProcess.execFile;
  const runs = [];
  const answers = [
    [null, 'auto_index = true\n', ''],
    [new Error('exit 1'), 'ui_port = 9001\n', 'noise'],
    [new Error('exit 2\nmore'), '', 'could not read the config'],
    [new Error('exit 3'), '  ', ''],
    [null, '', ''],
  ];
  childProcess.execFile = (bin, args, options, callback) => {
    runs.push([bin, args, options.timeout]);
    callback(...answers[runs.length - 1]);
  };
  try {
    setup({ over: { runConfig: undefined } });
    assert.deepEqual((await knowledge.getConfig()).values, { auto_index: 'true' });
    assert.deepEqual((await knowledge.getConfig()).values, { ui_port: '9001' });
    await assert.rejects(knowledge.getConfig(), /could not read the config/);
    await assert.rejects(knowledge.getConfig(), /exit 3/);
    assert.deepEqual((await knowledge.getConfig()).values, {});
    assert.deepEqual(runs[0], ['/opt/cbm/codebase-memory-mcp', ['config', 'list'], 15000]);
  } finally {
    childProcess.execFile = real;
  }
});

test('CBM\'s defaults are applied once, only to a setting still at CBM\'s own value', async () => {
  const ran = [];
  const warned = [];
  const { db } = setup({
    over: {
      log: { warn: (...a) => warned.push(a) },
      runConfig: async (bin, args) => {
        ran.push(args.join(' '));
        if (args[1] === 'list') return 'auto_index = false\nauto_index_limit = 50000\n';
        if (args[2] === 'auto_index_limit') throw new Error('read-only config');
        return '';
      },
    },
  });
  assert.deepEqual(await knowledge.applyConfigDefaults(), { ok: true, applied: ['auto_index'] });
  assert.deepEqual(warned, [['[knowledge] could not set', 'auto_index_limit', 'read-only config']]);
  assert.deepEqual(db.getSetting('knowledge-config-defaults'), { auto_index: true });
  ran.length = 0;
  warned.length = 0;
  const second = await knowledge.applyConfigDefaults();
  assert.deepEqual(second, { ok: true, applied: [] });
  assert.equal(ran.filter((r) => r.startsWith('config set auto_index ')).length, 0);
});

test('CBM\'s defaults wait for CBM, skip a key it does not list, and leave a key the user changed', async () => {
  const rig = setup({ over: { runConfig: async () => 'auto_index = true\nui_port = 9749\n' } });
  rig.client.setFound({ path: '/x', version: '0.0.1', ok: false });
  assert.deepEqual(await knowledge.applyConfigDefaults(), { ok: false, applied: [] });
  rig.client.setFound(null);
  assert.deepEqual(await knowledge.applyConfigDefaults(), { ok: false, applied: [] });
  rig.client.setFound({ path: '/x', version: '0.12.1', ok: true });
  assert.deepEqual(await knowledge.applyConfigDefaults(), { ok: true, applied: [] });
  assert.deepEqual(rig.db.getSetting('knowledge-config-defaults'), { auto_index: true }, 'the one not listed is for next time');
});

test('the Lens says where it is and whether it answers, and falls back to its default port and workspace', async () => {
  const probed = [];
  const rig = setup({
    over: {
      runConfig: async () => 'ui_enabled = true\nui_port = 9800\n',
      fetchImpl: async (url) => { probed.push(url); return { ok: url.includes('9800') }; },
    },
  });
  named(rig);
  const lens = await knowledge.lens('p1', '/work/api', 'adr');
  assert.deepEqual(lens, { ok: true, enabled: true, reachable: true, port: 9800, base: 'http://127.0.0.1:9800/', url: 'http://127.0.0.1:9800/?project=api&workspace=adr', project: 'api', workspace: 'adr' });
  assert.equal((await knowledge.lens('p1', '/work/api', 'nope')).workspace, 'galaxy');
  assert.equal((await knowledge.lens('p1', '/work/web', 'system')).url, 'http://127.0.0.1:9800/');
  const down = setup({ over: { runConfig: async () => 'ui_enabled = true\nui_port = x\n', fetchImpl: async () => { throw new Error('refused'); } } });
  assert.ok(down);
  assert.deepEqual(await knowledge.lens('p1', '/work/api', 'galaxy').then((l) => [l.port, l.reachable, l.enabled]), [9749, false, true]);
  const asked = probed.length;
  const off = setup({ over: { runConfig: async () => 'ui_enabled = false\n', fetchImpl: async (url) => { probed.push(url); return { ok: true }; } } });
  assert.ok(off);
  assert.deepEqual(await knowledge.lens('p1', '/work/api', 'galaxy').then((l) => [l.reachable, l.enabled]), [false, false]);
  assert.equal(probed.length, asked, 'a Lens that is switched off is not asked');
});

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
  locator.registeredServer = (options) => { seen.push(options); return options ? { type: 'stdio' } : null; };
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

test('CBM\'s installer is asked for a dry run first, and a real run tells the app the agents changed', async () => {
  const ran = [];
  const rig = setup({ over: { runInstall: async (bin, args) => { ran.push(args); return { ok: true, output: 'would change 3 files', error: null }; } } });
  assert.deepEqual(await knowledge.installAgents(), { ok: true, dryRun: true, output: 'would change 3 files', error: null });
  assert.deepEqual(await knowledge.installAgents({ dryRun: false }), { ok: true, dryRun: false, output: 'would change 3 files', error: null });
  assert.deepEqual(ran, [['install', '--dry-run', '-n'], ['install', '-y']]);
  assert.deepEqual(rig.events.filter((e) => e.reason === 'agents').length, 1);
  const failing = setup({ over: { runInstall: async () => ({ ok: false, error: 'exit 1' }) } });
  assert.deepEqual(await knowledge.installAgents(), { ok: false, dryRun: true, output: '', error: 'exit 1' });
  assert.ok(failing);
});

test('CBM\'s installer is run as a program, its output joined and a failure told by its first line', async () => {
  const real = childProcess.execFile;
  const answers = [[null, 'installed', 'warning'], [new Error('exit 1\nsecond line'), '', ''], [null, undefined, undefined]];
  let n = 0;
  childProcess.execFile = (bin, args, options, callback) => { callback(...answers[n++]); };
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
    return new Promise((resolve) => { release = resolve; });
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
    locator.downloadCbm = async () => { throw new Error('offline'); };
    await assert.rejects(knowledge.downloadBinary(), /offline/);
    assert.deepEqual(knowledge.binary().binary.download, { step: 'download', error: 'offline', done: true });
    locator.downloadCbm = ({ onStep }) => { onStep('verify'); return Promise.reject(new Error('bad checksum')); };
    await assert.rejects(knowledge.downloadBinary(), /bad checksum/);
    assert.equal(knowledge.binary().binary.download.step, 'verify');
  } finally {
    locator.downloadCbm = async () => ({ path: '/home/u/.local/bin/codebase-memory-mcp', version: '0.12.1' });
  }
});

test('a download whose last step fails is shown as a failed download, from the step it was at', async () => {
  const rig = setup();
  rig.client.reset = () => { throw new Error('session would not reset'); };
  await assert.rejects(knowledge.downloadBinary(), /session would not reset/);
  assert.deepEqual(knowledge.binary().binary.download, { step: 'download', error: 'session would not reset', done: true });
  assert.equal(rig.events.at(-1).reason, 'download');
});

test('after a download the defaults of CBM are applied, and a failure there is only logged', async () => {
  const warned = [];
  setup({ over: { log: { warn: (...a) => warned.push(a) }, runConfig: async () => { throw new Error('config unreadable'); } } });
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
  setup({ projects: { p1: [] }, projectExtra: { p1: { root } }, over: { syncBrief: (id) => { synced.push(id); return Promise.reject(new Error('sync failed')); } } });
  knowledge.setSettings('p1', { enabled: true });
  await flush();
  assert.equal(fs.readFileSync(path.join(root, 'CLAUDE.md'), 'utf8'), '# Rules\n\nMore\n');
  assert.equal(fs.readFileSync(path.join(root, 'AGENTS.md'), 'utf8'), 'No kit here\n');
  assert.deepEqual(synced, ['p1']);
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
    return { projects: [{ name: 'api', root_path: '/work/api' }, { name: 'web', root_path: '/work/web' }], has_more: false };
  };
  rig.client.handlers.index_repository = () => { throw new Error('no link'); };
  rig.db.setSetting('knowledge:p1', { names: { '/work/api': 'api', '/work/web': 'web' }, indexed: { '/work/api': true, '/work/web': true } });
  await assert.rejects(knowledge.linkCrossRepo('p1'), /No folder could be linked/);
  assert.deepEqual(synced, []);
});
