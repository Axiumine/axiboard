// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The factory's wiring (src/main/app/factory-wiring.ts) of OpenCode and the code graph, on the rig of factory-wiring.test.js: OpenRouter's
// key and models, a stage that runs on OpenCode, its quota that pauses OpenCode alone, the graph that Claude Code reads and the other
// providers do not, and the consents that no settings patch can write. With no consent no opencode or codex process starts and no
// request leaves for openrouter.ai.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { OUTPUTS, SETTINGS, enable, jobsOf, quiet, rig, stageOf, until, untilAsync } = require('../testing/factory-wiring-rig');

const KEY = 'sk-or-v1-0123456789abcdef0123';
const FREE = 'openrouter/z-ai/glm-test:free';
const OPENCODE_ON = { providers: { intake: 'opencode' }, providerModels: { intake: FREE } };
const state = (r) => r.ipc.invoke('get-factory-state', 'p1');
const action = (r, body) => r.ipc.invoke('factory-action', 'p1', body);
const others = Object.values(OUTPUTS).slice(1);
const openrouterCalls = (r) => r.fetched.filter(([url]) => url.includes('openrouter.ai'));
const cliRuns = (r, cli) => r.shell.filter((spec) => spec.cli === cli);
const USAGE = { rate_limit: { primary_window: { used_percent: 10, limit_window_seconds: 5 * 3600 }, secondary_window: null } };
const WHEN = '2026-12-18T09:00:00.000Z';
/** The project offers OpenCode (it is off until it does). */
const offer = async (r) => assert.deepEqual(await action(r, { op: 'opencode-offered', on: true }), { ok: true });
const LIMIT = { type: 'error', error: { type: 'provider.free-limit', message: 'free limit', retryAfterMs: 3_600_000 } };

/** A rig where OpenCode is installed (the version program answers with a version), the key is saved and the project agreed to OpenCode. */
async function opencodeRig(t, over = {}) {
  const r = rig(t, { opencode: process.execPath, opencodeRuns: [OUTPUTS.intake], runs: others, ...over });
  await offer(r);
  await enable(r, { ...SETTINGS, ...OPENCODE_ON });
  assert.deepEqual(await action(r, { op: 'provider-key', provider: 'openrouter', key: KEY }), { ok: true });
  assert.deepEqual(await action(r, { op: 'provider-consent', provider: 'opencode', on: true }), { ok: true });
  return r;
}

test('OpenCode on this computer: its program, its version once read, and whether a key is saved, never the key', async (t) => {
  const r = rig(t, { opencode: process.execPath });
  await offer(r);
  const first = await state(r);
  assert.deepEqual([first.providers.opencode.available, first.providers.openrouterKey], [true, false]);
  await untilAsync(async () => (await state(r)).providers.opencode.version !== null, 'the version of OpenCode');
  assert.deepEqual(await action(r, { op: 'provider-key', provider: 'openrouter', key: KEY }), { ok: true });
  const saved = await state(r);
  assert.equal(saved.providers.openrouterKey, true);
  assert.equal(JSON.stringify(saved).includes(KEY), false);
  const kept = r.keptSettings.get('factoryOpenrouterKey');
  assert.equal(kept.includes(KEY), false, 'the app keeps the key encrypted');
  assert.equal(Buffer.from(kept, 'base64').toString(), `sealed:${KEY}`);
  assert.deepEqual(await action(r, { op: 'provider-key', provider: 'openrouter', key: null }), { ok: true });
  assert.equal((await state(r)).providers.openrouterKey, false);
  assert.deepEqual(await action(r, { op: 'provider-key', provider: 'openrouter', key: 'short' }), { error: 'That is not an OpenRouter key: write it in full, 16 to 300 characters with no spaces.' });
});

test('OpenCode is not on this computer: the settings say so and no key is saved', async (t) => {
  const r = rig(t);
  const { opencode, openrouterKey } = (await state(r)).providers;
  assert.deepEqual([opencode, openrouterKey], [{ available: false, version: null }, false]);
});

test('the key cannot be kept where the computer has no keychain', async (t) => {
  const r = rig(t, { keychain: false });
  await offer(r);
  assert.deepEqual(await action(r, { op: 'provider-key', provider: 'openrouter', key: KEY }), { error: 'This computer cannot keep the key encrypted, so it is not saved.' });
  assert.equal(r.keptSettings.size, 0);
});

test('the model list of OpenRouter comes through the global fetch, on the request of the settings alone', async (t) => {
  const model = { id: 'z-ai/glm-test:free', name: 'GLM test', context_length: 1000, pricing: { prompt: '0', completion: '0' }, supported_parameters: ['tools', 'structured_outputs'] };
  const r = rig(t, { fetch: () => ({ ok: true, status: 200, json: async () => ({ data: [model] }) }) });
  assert.deepEqual(r.fetched, [], 'nothing leaves at start-up');
  await offer(r);
  const answer = await r.ipc.invoke('factory-models', 'openrouter', { refresh: true });
  assert.equal(
    answer.models.some((one) => one.id === 'z-ai/glm-test:free' && one.free),
    true,
  );
  assert.equal(r.fetched[0][0], 'https://openrouter.ai/api/v1/models');
  assert.deepEqual(await r.ipc.invoke('factory-models', 'nope', {}), { error: 'Only OpenRouter has a model list.' });
});

test('a stage given to OpenCode runs opencode through the shell with the saved key, on the model chosen, and its run is on the job', async (t) => {
  const r = await opencodeRig(t);
  await action(r, { op: 'enqueue', keys: ['todo:t1'] });
  await until(() => jobsOf(r).some((one) => one.stage === 'pr-ready'), 'pr-ready');
  const [opencode] = cliRuns(r, 'opencode');
  assert.equal(opencode.binary, process.execPath);
  // nosemgrep: ajinabraham.njsscan.generic.hardcoded_secrets.node_api_key -- a made-up value of a test
  assert.equal(opencode.env.OPENROUTER_API_KEY, KEY);
  assert.ok(opencode.args.includes(FREE));
  assert.match(opencode.stdin, /There is no code graph for this run: find your way with your own file tools/);
  assert.deepEqual(
    jobsOf(r)[0]
      .runs.slice(0, 2)
      .map((run) => [run.stage, run.provider, run.model]),
    [
      ['intake', 'opencode', FREE],
      ['spec', 'claude', 'opus'],
    ],
  );
});

test('a limit that OpenRouter reports in a run pauses OpenCode alone: the job waits, Claude Code and Codex are not paused', async (t) => {
  const r = await opencodeRig(t, { opencodeRuns: [`${JSON.stringify(LIMIT)}\n`] });
  await action(r, { op: 'enqueue', keys: ['todo:t1'] });
  await untilAsync(async () => (await state(r)).providerPause?.opencode !== undefined, 'the pause of OpenCode');
  const paused = await state(r);
  assert.match(paused.providerPause.opencode.reason, /^Quota used up/);
  assert.deepEqual(Object.keys(paused.providerPause), ['opencode']);
  assert.equal(paused.quota.pausedBy, null);
  assert.equal(paused.providerQuota.opencode.pausedBy, 'quota');
  assert.equal(paused.providerQuota.opencode.resetsAt, new Date(Date.UTC(2026, 11, 18, 11, 0, 0)).toISOString());
  assert.equal(paused.providerQuota.codex, undefined);
  assert.equal(cliRuns(r, 'opencode').length, 1);
  await quiet();
  assert.equal(cliRuns(r, 'opencode').length, 1, 'no second run while the limit lasts');
});

test('the spending limit of the key, read from OpenRouter, keeps the stages of OpenCode waiting and starts no run', async (t) => {
  const reset = new Date(Date.UTC(2026, 11, 19, 0, 0, 0)).toISOString();
  const r = await opencodeRig(t, {
    fetch: (url) => ({ ok: true, status: 200, json: async () => (url.endsWith('/key') ? { data: { limit_remaining: 0, limit_reset: reset } } : { data: [] }) }),
  });
  r.store.saveSettings('p1', { ...r.store.settings('p1'), providerModels: { intake: 'openrouter/z-ai/glm-paid' } });
  await action(r, { op: 'enqueue', keys: ['todo:t1'] });
  await untilAsync(async () => (await state(r)).providerQuota?.opencode?.pausedBy === 'quota', 'the quota of OpenCode');
  const waiting = await state(r);
  assert.equal(waiting.providerQuota.opencode.resetsAt, reset);
  assert.equal(waiting.quota.pausedBy, null);
  assert.equal(cliRuns(r, 'opencode').length, 0);
  assert.equal(
    r.fetched.every(([url, headers]) => url === 'https://openrouter.ai/api/v1/key' && headers.authorization === `Bearer ${KEY}`),
    true,
  );
});

test('with no consent no opencode or codex process starts and no request leaves for openrouter.ai: the stages run on Claude Code', async (t) => {
  const r = rig(t, { opencode: process.execPath, codex: process.execPath, runs: Object.values(OUTPUTS), keychain: true });
  await offer(r);
  await enable(r, { ...SETTINGS, providers: { intake: 'opencode', spec: 'codex', review: 'opencode' }, providerModels: { intake: FREE, spec: 'gpt-x' } });
  assert.deepEqual(await action(r, { op: 'provider-key', provider: 'openrouter', key: KEY }), { ok: true });
  await action(r, { op: 'enqueue', keys: ['todo:t1'] });
  await until(() => jobsOf(r).some((one) => one.stage === 'pr-ready'), 'pr-ready');
  assert.deepEqual(cliRuns(r, 'opencode'), []);
  assert.deepEqual(cliRuns(r, 'codex'), []);
  assert.deepEqual(openrouterCalls(r), []);
  assert.deepEqual([...new Set(jobsOf(r)[0].runs.map((run) => run.provider))], ['claude']);
  assert.equal((await state(r)).providerQuota, undefined);
});

test('a patch of the settings replaces the providers and their models whole, so a stage can go back to Claude Code, and never writes a consent', async (t) => {
  const r = rig(t);
  await offer(r);
  await enable(r, SETTINGS);
  const save = async (patch) => (await r.ipc.invoke('save-factory-settings', 'p1', patch)).settings;
  const two = await save({ providers: { intake: 'codex', spec: 'opencode' }, providerModels: { intake: 'a', spec: 'b' } });
  assert.deepEqual(
    [two.providers, two.providerModels],
    [
      { intake: 'codex', spec: 'opencode' },
      { intake: 'a', spec: 'b' },
    ],
  );
  const one = await save({ providers: { intake: 'codex' }, providerModels: { intake: 'a' } });
  assert.deepEqual([one.providers, one.providerModels], [{ intake: 'codex' }, { intake: 'a' }]);
  const none = await save({ providers: {}, providerModels: {} });
  assert.deepEqual([none.providers, none.providerModels], [undefined, undefined]);
  assert.deepEqual((await save({ providerConsents: { codex: WHEN, opencode: WHEN } })).providerConsents, undefined);
  assert.equal(r.store.settings('p1').providerConsents, undefined);
});

test('a consent that is taken back puts its stages back on Claude Code, whatever the other provider keeps', async (t) => {
  const r = await opencodeRig(t, { codex: process.execPath });
  r.store.saveSettings('p1', {
    ...r.store.settings('p1'),
    providers: { intake: 'opencode', spec: 'codex' },
    providerModels: { intake: FREE, spec: 'gpt-x' },
    providerConsents: { opencode: WHEN, codex: WHEN },
  });
  assert.deepEqual(await action(r, { op: 'provider-consent', provider: 'opencode', on: false }), { ok: true });
  const settings = r.store.settings('p1');
  assert.deepEqual([settings.providers, Object.keys(settings.providerConsents)], [{ spec: 'codex' }, ['codex']]);
  r.store.saveSettings('p1', { ...settings, providers: { intake: 'opencode' }, providerModels: { intake: FREE } });
  await action(r, { op: 'enqueue', keys: ['todo:t1'] });
  await until(() => stageOf(r) !== undefined && stageOf(r) !== 'queued', 'a stage');
  assert.deepEqual(cliRuns(r, 'opencode'), []);
});

/** One JSON-RPC call to the graph server a run was given, with the token of its environment. */
async function askServer(spec, method, params, token = spec.env.AXIBOARD_GRAPH_TOKEN) {
  const config = JSON.parse(spec.args[spec.args.indexOf('--mcp-config') + 1]).mcpServers['codebase-memory-mcp'];
  const answer = await fetch(config.url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
    body: JSON.stringify({ jsonrpc: '2.0', id: 1, method, params }),
  });
  return { status: answer.status, json: answer.status === 200 ? await answer.json() : null };
}

const CBM_TOOLS = [
  { name: 'search_graph', description: 'Find symbols.', inputSchema: { type: 'object', properties: { project: { type: 'string' }, query: { type: 'string' } }, required: ['project'] } },
  { name: 'list_projects', description: 'Every project.', inputSchema: { type: 'object', properties: {} } },
];

test('the code graph is read by Claude Code only: its server is in the run, confined to the graph of the job, and Codex and OpenCode are told to use their own tools', async (t) => {
  const graph = { names: { '/repo': 'repo-graph' }, indexed: { '/repo': true } };
  const ask = (tool, args) => {
    if (tool === 'index_status' && args.project === 'repo-graph') return { status: 'ready', root_path: '/repo', indexed_at: WHEN };
    return tool === 'search_graph' ? { rows: [[`found in ${args.project}`]] } : { projects: [] };
  };
  const during = [];
  const claude = rig(t, {
    graphs: graph,
    cbmBinary: '/opt/bin/cbm',
    cbm: ask,
    cbmTools: CBM_TOOLS,
    duringRun: async (spec) => {
      if (spec.binary !== '/opt/bin/claude' || !spec.args.includes('--mcp-config')) return;
      during.push({
        listed: (await askServer(spec, 'tools/list', {})).json.result.tools.map((tool) => tool.name),
        own: (await askServer(spec, 'tools/call', { name: 'search_graph', arguments: { query: 'x' } })).json.result.content[0].text,
        another: (await askServer(spec, 'tools/call', { name: 'search_graph', arguments: { query: 'x', project: 'another-repo' } })).json.result,
        listing: (await askServer(spec, 'tools/call', { name: 'list_projects', arguments: {} })).json.result,
        wrong: (await askServer(spec, 'tools/list', {}, 'x'.repeat(43))).status,
        spec,
      });
    },
  });
  await enable(claude, SETTINGS);
  await action(claude, { op: 'enqueue', keys: ['todo:t1'] });
  await until(() => jobsOf(claude).some((one) => one.stage === 'pr-ready'), 'pr-ready');
  const run = claude.shell.find((spec) => spec.binary === '/opt/bin/claude');
  assert.match(run.stdin, /pass no "project"/);
  assert.equal(run.args.includes('--mcp-config'), true);
  const config = JSON.parse(run.args[run.args.indexOf('--mcp-config') + 1]);
  assert.match(config.mcpServers['codebase-memory-mcp'].url, /^http:\/\/127\.0\.0\.1:\d+\/mcp$/);
  assert.equal(config.mcpServers['codebase-memory-mcp'].headers.Authorization, 'Bearer ${AXIBOARD_GRAPH_TOKEN}');
  assert.match(run.env.AXIBOARD_GRAPH_TOKEN, /^[A-Za-z0-9_-]{43}$/);
  assert.equal(run.args.join('\n').includes(run.env.AXIBOARD_GRAPH_TOKEN), false, 'the token is not in the arguments');
  assert.ok(during.length > 0, 'a judge ran with a graph');
  const [first] = during;
  assert.deepEqual(first.listed, ['search_graph']);
  assert.equal(first.own, JSON.stringify({ rows: [['found in repo-graph']] }));
  assert.equal(first.another.isError, true);
  assert.match(first.another.content[0].text, /Do not pass "project"/);
  assert.equal(first.listing.isError, true);
  assert.equal(first.wrong, 401);
  assert.deepEqual(
    claude.cbm.filter(([tool]) => tool === 'search_graph').map(([, args]) => args.project),
    ['repo-graph', ...Array(claude.cbm.filter(([tool]) => tool === 'search_graph').length - 1).fill('repo-graph')],
  );
  // The run is over: its token is dead.
  assert.equal((await askServer(first.spec, 'ping', {})).status, 401);
  claude.factory.stop();
  await assert.rejects(() => askServer(first.spec, 'ping', {}, first.spec.env.AXIBOARD_GRAPH_TOKEN));

  const codex = rig(t, { graphs: graph, cbmBinary: '/opt/bin/cbm', cbm: ask, codex: process.execPath, codexRuns: [OUTPUTS.intake], runs: others, codexUsage: USAGE });
  await enable(codex, { ...SETTINGS, providers: { intake: 'codex' } });
  await untilAsync(async () => (await state(codex)).providers?.codex.supported === true, 'the probe of Codex');
  await action(codex, { op: 'provider-consent', provider: 'codex', on: true });
  await action(codex, { op: 'enqueue', keys: ['todo:t1'] });
  await until(() => cliRuns(codex, 'codex').length > 0, 'a run of codex');
  const [own] = cliRuns(codex, 'codex');
  assert.match(own.stdin, /There is no code graph for this run: find your way with your own file tools/);
  assert.doesNotMatch(own.stdin, /repo-graph/);
  assert.equal(
    own.args.some((arg) => String(arg).includes('codebase-memory')),
    false,
  );
});

test('at start the graphs of worktrees that are gone are deleted, and only those; a failure of CBM is logged and the engine starts', async (t) => {
  let r;
  const gone = (name, root) => ({ name, root_path: root });
  r = rig(t, {
    cbmBinary: '/opt/bin/cbm',
    cbm: (tool) => (tool === 'list_projects' ? { projects: [gone('wt-gone', path.join(r.dataDir, 'factory', 'worktrees', 'p1', 'j1')), gone('a-project', '/repo')] } : {}),
  });
  fs.mkdirSync(path.join(r.dataDir, 'factory', 'worktrees'), { recursive: true });
  r.factory.start();
  await until(() => r.cbm.some(([tool]) => tool === 'delete_project'), 'the sweep');
  assert.deepEqual(
    r.cbm.filter(([tool]) => tool === 'delete_project'),
    [['delete_project', { project: 'wt-gone' }]],
  );
  r.factory.stop();

  const broken = rig(t, {
    cbmBinary: '/opt/bin/cbm',
    cbm: () => {
      throw new Error('CBM is down');
    },
  });
  fs.mkdirSync(path.join(broken.dataDir, 'factory', 'worktrees'), { recursive: true });
  broken.factory.start();
  await until(() => broken.warned.some((line) => line[0] === '[factory] code graph sweep' && line[1] instanceof Error), 'the warning');
  broken.factory.stop();
});

test('a folder the Node Knowledge tab keeps no graph of, or one not indexed yet, gives the runs no graph', async (t) => {
  const quiet = () => ({ projects: [] });
  for (const graphs of [
    { names: {}, indexed: {} },
    { names: { '/repo': 'repo-graph' }, indexed: {} },
  ]) {
    const r = rig(t, { graphs, cbmBinary: '/opt/bin/cbm', cbm: quiet });
    await enable(r, SETTINGS);
    await action(r, { op: 'enqueue', keys: ['todo:t1'] });
    await until(() => jobsOf(r).some((one) => one.stage === 'pr-ready'), 'pr-ready');
    const run = r.shell.find((spec) => spec.binary === '/opt/bin/claude');
    assert.match(run.stdin, /There is no code graph of this repository/);
    assert.equal(run.args.includes('--mcp-config'), false);
  }
});

test("a folder that asks for the graph of each worktree has one made after the setup, by the app's CBM", async (t) => {
  const r = rig(t, {
    cbmBinary: '/opt/bin/cbm',
    graphs: { names: { '/repo': 'repo-graph' }, indexed: { '/repo': true } },
    cbm: (tool, args) => {
      if (tool === 'index_repository' && args.status === true) return { state: 'succeeded' };
      return tool === 'list_projects' ? { projects: [] } : {};
    },
  });
  await enable(r, { ...SETTINGS, folders: { '/repo': { ...SETTINGS.folders['/repo'], worktreeGraph: true } } });
  await action(r, { op: 'enqueue', keys: ['todo:t1'] });
  await until(() => r.cbm.some(([tool, args]) => tool === 'index_repository' && args.index_worktree === true), 'the graph of the worktree');
  const [, args] = r.cbm.find(([tool, one]) => tool === 'index_repository' && one.index_worktree === true);
  assert.equal(args.repo_path.startsWith(path.join(r.dataDir, 'factory', 'worktrees', 'p1')), true);
  assert.match(args.name, /^repo-graph-wt-job-/);
});

test('the first stage on Codex after the app started waits for the probe of Codex and runs, instead of failing with "Checking Codex."', async (t) => {
  const r = rig(t, { codex: process.execPath, codexRuns: [OUTPUTS.intake], runs: others, codexUsage: USAGE });
  await enable(r, { ...SETTINGS, providers: { intake: 'codex' } });
  r.store.saveSettings('p1', { ...r.store.settings('p1'), providerConsents: { codex: WHEN } });
  await action(r, { op: 'enqueue', keys: ['todo:t1'] });
  await until(() => cliRuns(r, 'codex').length > 0, 'a run of codex');
  await until(() => jobsOf(r).some((one) => one.stage === 'pr-ready'), 'pr-ready');
  assert.equal(
    jobsOf(r).some((one) => /Checking Codex/.test(one.error ?? '')),
    false,
  );
});

test('OpenCode is off until a project offers it: no opencode process, no program or version shown, no request to openrouter.ai, no model list, no key saved', async (t) => {
  const r = rig(t, { opencode: process.execPath, keychain: true, runs: Object.values(OUTPUTS) });
  const shown = (await state(r)).providers;
  assert.deepEqual([shown.opencode, shown.openrouterKey], [{ available: false, version: null }, false]);
  assert.deepEqual(await r.ipc.invoke('factory-models', 'openrouter', { refresh: true }), { error: 'OpenCode is not offered in any project.' });
  assert.deepEqual(await action(r, { op: 'provider-key', provider: 'openrouter', key: KEY }), { error: 'OpenCode is not offered in any project.' });
  assert.deepEqual(await action(r, { op: 'provider-consent', provider: 'opencode', on: true }), { error: 'Turn on "Offer OpenCode (experimental)" for this project first.' });
  await enable(r, { ...SETTINGS, ...OPENCODE_ON });
  assert.equal(r.store.settings('p1').providers, undefined, 'a stage cannot be given to OpenCode while it is off');
  await action(r, { op: 'enqueue', keys: ['todo:t1'] });
  await until(() => jobsOf(r).some((one) => one.stage === 'pr-ready'), 'pr-ready');
  await new Promise((resolve) => setTimeout(resolve, 30));
  assert.deepEqual([cliRuns(r, 'opencode'), openrouterCalls(r), r.fetched], [[], [], []]);
  assert.equal(r.keptSettings.size, 0);
});

test('stopping the offer takes the consent back, puts the stages on Claude Code and stops every use of OpenCode again', async (t) => {
  const r = await opencodeRig(t);
  assert.equal(r.store.settings('p1').providers.intake, 'opencode');
  assert.deepEqual(await action(r, { op: 'opencode-offered', on: false }), { ok: true });
  const settings = r.store.settings('p1');
  assert.deepEqual([settings.opencodeOffered, settings.providers, settings.providerConsents], [undefined, undefined, undefined]);
  assert.deepEqual((await state(r)).providers.opencode, { available: false, version: null });
  assert.deepEqual(await r.ipc.invoke('factory-models', 'openrouter', {}), { error: 'OpenCode is not offered in any project.' });
});

const CLAUDE_LIMIT = JSON.stringify({ type: 'result', subtype: 'success', is_error: true, result: "You've hit your limit \u00b7 resets 12pm", total_cost_usd: 0.02, session_id: 's' });

test('Claude Code that stops on its usage limit pauses Claude Code until the time it says, with no failed job, and goes on by itself when that time has passed', async (t) => {
  const r = rig(t, { runs: [CLAUDE_LIMIT, ...Object.values(OUTPUTS)] });
  await enable(r, SETTINGS);
  await action(r, { op: 'enqueue', keys: ['todo:t1'] });
  await until(() => r.sent.length > 0, 'the notice');
  const paused = await state(r);
  assert.equal(paused.providerPause.claude.until, '2026-12-18T12:00:00.000Z');
  assert.match(paused.providerPause.claude.reason, /^Quota used up: The intake stage failed: .*hit your limit/);
  assert.equal(jobsOf(r)[0].stage, 'intake');
  assert.equal(r.store.settings('p1').failedInARow, undefined, 'the breaker did not hear of it');
  assert.match(r.sent[0][0].body ?? JSON.stringify(r.sent[0]), /Claude Code is paused: its quota is used up/);
  await quiet();
  assert.equal(r.shell.filter((spec) => spec.cli === 'claude').length, 1, 'no new run while the pause lasts');
  r.advance(2 * 60 * 60 * 1000 + 1000);
  assert.equal((await state(r)).providerPause, undefined, 'the pause is over');
  await action(r, { op: 'pause', on: false });
  await until(() => jobsOf(r).some((one) => one.stage === 'pr-ready'), 'pr-ready');
  assert.equal((await state(r)).providerPause, undefined, 'the pause lifted by itself');
});

test("a builder on Codex is denied the app's data folder but for factory/, which holds its worktree", async (t) => {
  const layout = (args) => (args.includes('--git-common-dir') ? { code: 0, stdout: '/repo/.git\n/repo/.git/worktrees/001\n', stderr: '' } : undefined);
  const r = rig(t, { codex: process.execPath, codexRuns: [OUTPUTS.build], runs: Object.values(OUTPUTS).slice(0, 2), codexUsage: USAGE, git: layout });
  await enable(r, { ...SETTINGS, providers: { build: 'codex' } });
  await untilAsync(async () => (await state(r)).providers?.codex.supported === true, 'the probe of Codex');
  assert.deepEqual(await action(r, { op: 'provider-consent', provider: 'codex', on: true }), { ok: true });
  await action(r, { op: 'enqueue', keys: ['todo:t1'] });
  await until(() => cliRuns(r, 'codex').length > 0, 'the build on Codex');
  const filesystem = cliRuns(r, 'codex')[0].args.find((arg) => arg.startsWith('permissions.builder.filesystem='));
  const data = fs.realpathSync(r.dataDir);
  assert.ok(filesystem.endsWith(`"${data}"="none", "${data}/factory"="read"}`), filesystem);
});
