// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// knowledge.ts, the rest: the decision record and the traces, CBM's own
// settings and the Lens, what a session of the project is given for CBM's MCP
// server, CBM's installer, the download of the program, and the tidy-up of the
// brief.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const childProcess = require('node:child_process');
const fs = require('node:fs');
const path = require('node:path');
const { knowledge, setup } = require('../testing/knowledge-rig');
const { tempDir } = require('./helpers/knowledge-coverage-e-world');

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
  assert.deepEqual(
    rig.client.calls.map((c) => c.args),
    [
      { project: 'api', mode: 'outline' },
      { project: 'api', mode: 'outline' },
      { project: 'api', mode: 'outline', section_limit: 1, section_offset: 0 },
      { project: 'api', mode: 'get', section_limit: 500, section_offset: 3 },
    ],
  );
  assert.deepEqual(
    rig.events.filter((e) => e.reason === 'adr'),
    [],
  );
});

test('the decision record is written as a whole or by sections, and what is wrong with it is said', async () => {
  const rig = named(setup({ handlers: { manage_adr: () => ({ ok: true }) } }));
  await knowledge.adr('p1', '/work/api', { mode: 'update', content: 'We use SQLite.' });
  await knowledge.adr('p1', '/work/api', { mode: 'set_sections', section_updates: { ['h'.repeat(300)]: 'text' } });
  assert.deepEqual(
    rig.client.calls.map((c) => Object.keys(c.args).sort()),
    [
      ['content', 'mode', 'project'],
      ['mode', 'project', 'section_updates'],
    ],
  );
  assert.deepEqual(
    Object.keys(rig.client.calls[1].args.section_updates).map((k) => k.length),
    [200],
  );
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
    traces: [{ path: ['a', ' b ', 5, '  '], count: 4 }, { path: ['only-one'] }, { caller: ' x ', callee: 'y', count: 0 }, { caller: 'x', callee: ' ' }, { caller: 5, callee: 'y' }, null, 'text', { path: ['p'.repeat(600), 'q'], count: 2.5 }],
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
  assert.equal(await knowledge.ingestTraces('p1', '/work/api', null).catch((err) => err.message), 'No traces: expected an array, or an object with "traces"');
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

test("CBM's settings are read from its config list, and only the ones the app shows", async () => {
  setup({ over: { runConfig: async () => CONFIG_LIST } });
  const config = await knowledge.getConfig();
  assert.deepEqual(config.values, { auto_index: 'true', ui_enabled: 'true', ui_port: '9800', index_max_files: 'off' });
  assert.equal(config.keys, knowledge.CONFIG_KEYS);
});

test('a setting is checked by what it takes before CBM is asked to change it', async () => {
  const ran = [];
  setup({
    over: {
      runConfig: async (bin, args) => {
        ran.push(args);
        return CONFIG_LIST;
      },
    },
  });
  for (const [key, value] of [
    ['doc_candidates', 'auto'],
    ['auto_index', ' false '],
    ['ui_port', '9000'],
    ['auto_index_limit', '99999999999'],
    ['index_max_files', 'off'],
    ['index_max_rss_mb', '512'],
  ]) {
    await knowledge.setConfig(key, value);
  }
  assert.deepEqual(
    ran.filter((a) => a[1] === 'set').map((a) => a.slice(2)),
    [
      ['doc_candidates', 'auto'],
      ['auto_index', 'false'],
      ['ui_port', '9000'],
      ['auto_index_limit', '2147483647'],
      ['index_max_files', 'off'],
      ['index_max_rss_mb', '512'],
    ],
  );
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

test("CBM's defaults are applied once, only to a setting still at CBM's own value", async () => {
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

test("CBM's defaults wait for CBM, skip a key it does not list, and leave a key the user changed", async () => {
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
      fetchImpl: async (url) => {
        probed.push(url);
        return { ok: url.includes('9800') };
      },
    },
  });
  named(rig);
  const lens = await knowledge.lens('p1', '/work/api', 'adr');
  assert.deepEqual(lens, { ok: true, enabled: true, reachable: true, port: 9800, base: 'http://127.0.0.1:9800/', url: 'http://127.0.0.1:9800/?project=api&workspace=adr', project: 'api', workspace: 'adr' });
  assert.equal((await knowledge.lens('p1', '/work/api', 'nope')).workspace, 'galaxy');
  assert.equal((await knowledge.lens('p1', '/work/web', 'system')).url, 'http://127.0.0.1:9800/');
  const down = setup({
    over: {
      runConfig: async () => 'ui_enabled = true\nui_port = x\n',
      fetchImpl: async () => {
        throw new Error('refused');
      },
    },
  });
  assert.ok(down);
  assert.deepEqual(await knowledge.lens('p1', '/work/api', 'galaxy').then((l) => [l.port, l.reachable, l.enabled]), [9749, false, true]);
  const asked = probed.length;
  const off = setup({
    over: {
      runConfig: async () => 'ui_enabled = false\n',
      fetchImpl: async (url) => {
        probed.push(url);
        return { ok: true };
      },
    },
  });
  assert.ok(off);
  assert.deepEqual(await knowledge.lens('p1', '/work/api', 'galaxy').then((l) => [l.reachable, l.enabled]), [false, false]);
  assert.equal(probed.length, asked, 'a Lens that is switched off is not asked');
});
