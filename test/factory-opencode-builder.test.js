// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The OpenCode builder over a fake `opencode`: its rules and environment, the conversation kept between the rounds of a job (also
// after a restart and a killed run), the proxy that keeps the key, and what goes when the job ends.
const srcPaths = require('../testing/paths');
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const http = require('node:http');
const os = require('node:os');
const path = require('node:path');

const { runOpenCodeStage } = require(srcPaths.file('factory/opencode-runner'));
const { leaseKey } = require(srcPaths.file('factory/opencode-proxy'));
const { linkGitConfig, openState } = require(srcPaths.file('factory/opencode-folder'));
const { builderStateDir, createJobFiles } = require(srcPaths.file('factory/job-files'));
const { createOpenCodeService } = require(srcPaths.file('app/factory-opencode'));

const KEY = 'sk-or-v1-BUILDER-SENTINEL-0123456789';
const SCHEMA = JSON.stringify({ type: 'object', properties: { status: { type: 'string', enum: ['READY', 'BLOCKED'] } }, required: ['status'], additionalProperties: false });
const temp = (name) => fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), name)));
const line = (object) => `${JSON.stringify(object)}\n`;
const answer = (value, cost = 0.01) => line({ type: 'step_start', part: {} }) + line({ type: 'text', part: { text: value } })
  + line({ type: 'step_finish', part: { reason: 'stop', cost, tokens: { input: 1, output: 1 } } });
const DENIED = line({ type: 'tool_use', part: { tool: 'shell', state: { status: 'error', error: 'Permission denied: shell', input: { command: 'git push' } } } });

/**
 * A fake `opencode run`: it keeps what it was told in OPENCODE_DB, by session, as the real one does, and answers with what it
 * remembers. A missing database is an empty conversation, with no error.
 */
function fakeOpenCode({ reply, killed = false, seen = [] } = {}) {
  return async (spec) => {
    const db = spec.env.OPENCODE_DB;
    const session = spec.args[spec.args.indexOf('--session') + 1];
    const all = fs.existsSync(db) ? JSON.parse(fs.readFileSync(db, 'utf8')) : {};
    const told = all[session] ?? [];
    all[session] = [...told, spec.stdin];
    fs.writeFileSync(db, JSON.stringify(all));
    seen.push({ spec, session, told, config: JSON.parse(spec.env.OPENCODE_CONFIG_CONTENT), runDir: path.dirname(spec.env.XDG_CONFIG_HOME) });
    if (killed) return { code: -1, stdout: '', stderr: '', timedOut: false, cancelled: true };
    const stdout = DENIED + answer(reply ? reply(told) : '{"status":"READY"}');
    spec.onStdout(stdout);
    return { code: 0, stdout, stderr: '', timedOut: false, cancelled: false };
  };
}

function setup() {
  const data = temp('oc-builder-');
  const jobDir = path.join(data, 'factory', 'jobs', 'p1', 'j1');
  const home = temp('oc-home-');
  fs.mkdirSync(path.join(home, '.config', 'git'), { recursive: true });
  fs.writeFileSync(path.join(home, '.config', 'git', 'config'), '[user]\n\tname = Someone\n');
  const logs = [];
  const revoked = [];
  const spec = {
    provider: 'opencode', mode: 'builder', cwd: temp('oc-tree-'), prompt: 'BUILD THIS', model: 'openrouter/a/b', jsonSchema: SCHEMA,
    maxBudgetUsd: 5, addDirs: [jobDir], env: { PATH: '/bin', HOME: home, GH_TOKEN: 'x' }, launch: null, timeoutMs: 60_000, logFile: path.join(jobDir, 'build.log'),
  };
  let scratch = 0;
  const run = (more, fake, deps = {}) => {
    let n = 0;
    return runOpenCodeStage({ ...spec, ...more }, {
      run: fake, binary: () => 'opencode', apiKey: async () => KEY, appendLog: (file, text) => logs.push([file, text]),
      inspect: () => ({ links: [], secrets: [], tooBig: true }),
      scratch: { make: () => { scratch += 1; const dir = path.join(data, `run${scratch}`); fs.mkdirSync(dir); return dir; }, remove: (dir) => fs.rmSync(dir, { recursive: true, force: true }) },
      lease: async (key) => { n += 1; return { url: `http://127.0.0.1:1/tok${n}/v1`, token: `tok${n}`, revoke: () => revoked.push(key) }; },
      newId: () => 'fresh', now: () => 1, ...deps,
    });
  };
  return { data, jobDir, home, logs, revoked, spec, run };
}

test('the builder gets its rules, a proxy in place of the key, a kept database and a folder of its own; its result keeps the session and the denials', async () => {
  const { data, run, logs, revoked, home } = setup();
  const seen = [];
  const named = [];
  const result = await run({ onSession: (id) => named.push(id) }, fakeOpenCode({ seen }));
  assert.equal(result.ok, true, result.error);
  assert.deepEqual(result.structured, { status: 'READY' });
  assert.equal(result.sessionId, 'ses_fresh');
  assert.deepEqual(named, ['ses_fresh']);
  assert.deepEqual(result.denials, ['shell: git push']);
  const [{ spec, config, runDir }] = seen;
  assert.ok(!spec.args.includes('--archived') && !spec.args.includes('--auto'));
  assert.equal(config.providers.openrouter.settings.baseURL, 'http://127.0.0.1:1/tok1/v1');
  assert.equal(config.agent.build.permission.edit['*'], 'allow');
  // nosemgrep: ajinabraham.njsscan.generic.hardcoded_secrets.node_api_key -- a made-up value of a test
  assert.equal(spec.env.OPENROUTER_API_KEY, 'tok1');
  assert.ok(!JSON.stringify(spec.env).includes(KEY));
  assert.equal(spec.env.GIT_ALLOW_PROTOCOL, 'none');
  assert.equal(spec.env.OPENCODE_DB, path.join(data, 'factory', 'opencode', 'p1', 'j1', 'oc.db'));
  assert.deepEqual(revoked, [KEY]);
  assert.ok(!fs.existsSync(runDir), 'the folder of the run is gone');
  assert.ok(fs.existsSync(path.join(home, '.config', 'git', 'config')), 'the linked git folder of the user stays');
  assert.deepEqual(logs.filter(([, text]) => text.includes('earlier conversation')), []);
});

test('the next round resumes the same conversation from the kept database, with new config and data folders, also after a killed run', async () => {
  const { run } = setup();
  const seen = [];
  const remembers = (told) => JSON.stringify({ status: told.join('').includes('ZEBRA-77') ? 'READY' : 'BLOCKED' });
  const first = await run({ prompt: 'The word is ZEBRA-77.' }, fakeOpenCode({ seen }));
  // The app restarted: nothing is left in memory, only the session id saved on the job and the database.
  const killed = await run({ resume: first.sessionId, prompt: 'Go on.' }, fakeOpenCode({ seen, killed: true }));
  assert.equal(killed.cancelled, true);
  assert.equal(killed.sessionId, first.sessionId);
  const third = await run({ resume: first.sessionId, prompt: 'Which word?' }, fakeOpenCode({ seen, reply: remembers }));
  assert.deepEqual(third.structured, { status: 'READY' });
  assert.equal(new Set(seen.map((one) => one.runDir)).size, 3);
  assert.equal(new Set(seen.map((one) => one.spec.env.OPENCODE_DB)).size, 1);
});

test('a database that is gone starts an empty conversation, and the log says so', async () => {
  const { run, logs, data } = setup();
  const seen = [];
  await run({ resume: 'ses_old' }, fakeOpenCode({ seen }));
  assert.equal(seen[0].session, 'ses_old');
  assert.ok(logs.some(([, text]) => text.includes('The earlier conversation of this builder is gone')));
  fs.rmSync(path.join(data, 'factory'), { recursive: true });
  await run({ resume: 'ses_old', logFile: undefined }, fakeOpenCode({ seen }));
  await run({ sessionId: 'ses_named' }, fakeOpenCode({ seen }));
  assert.equal(seen[2].session, 'ses_named');
});

test('the builder has one repair round, stops over its budget, and needs the job folder', async () => {
  const { run, revoked } = setup();
  const seen = [];
  const repaired = await run({}, fakeOpenCode({ seen, reply: (told) => (told.length === 0 ? 'nope' : '{"status":"READY"}') }));
  assert.equal(repaired.ok, true);
  assert.equal(seen.length, 2);
  assert.match(seen[1].spec.stdin, /cannot be used/);
  const costly = await run({ maxBudgetUsd: 0.001 }, fakeOpenCode({}));
  assert.match(costly.error, /over its budget/);
  assert.equal(costly.sessionId, 'ses_fresh');
  assert.equal(revoked.length, 2, 'every proxy is closed');
  const none = await run({ addDirs: [] }, fakeOpenCode({}));
  assert.match(none.error, /needs the job folder/);
});

test('the service leases a real proxy for the builder and closes it', async () => {
  const { spec } = setup();
  const data = path.join(temp('oc-service-'), 'data');
  const settings = {};
  const storage = { isAsyncEncryptionAvailable: async () => true, encryptStringAsync: async (text) => Buffer.from(text), decryptStringAsync: async (buffer) => ({ result: buffer.toString(), shouldReEncrypt: false }) };
  const seen = [];
  const { systemSecrets } = require('../testing/system-secrets');
  const service = createOpenCodeService({
    dataDir: data, offered: () => true, getSetting: (key) => settings[key], setSetting: (key, value) => { settings[key] = value; }, secrets: systemSecrets(() => storage),
    fetch: async () => ({ ok: false, status: 500, json: async () => ({}) }), runShell: fakeOpenCode({ seen }), findBinary: () => '/usr/bin/opencode',
    env: {}, home: '/home/u', now: () => new Date(0), newId: () => 'abc', appendLog: () => {}, log: { warn: () => {} },
  });
  await service.setKey(KEY);
  const result = await service.runner({ ...spec, env: {}, addDirs: [path.join(data, 'factory', 'jobs', 'p1', 'j9')] });
  assert.equal(result.ok, true, result.error);
  const url = seen[0].config.providers.openrouter.settings.baseURL;
  assert.match(url, /^http:\/\/127\.0\.0\.1:\d+\/[0-9a-f]{48}\/v1$/);
  await assert.rejects(fetch(`${url}/chat/completions`, { method: 'POST' }), 'the proxy is closed with the run');
});

test('the proxy takes chat requests on its own address only, puts the real key on them and streams the answer', async () => {
  const calls = [];
  const lease = await leaseKey(KEY, async (url, init) => {
    calls.push({ url, init });
    return new Response('data: one\n\n', { status: 201, headers: { 'content-type': 'text/event-stream', 'retry-after': '7', 'x-secret': 'no' } });
  });
  try {
    const good = await fetch(`${lease.url}/chat/completions`, { method: 'POST', headers: { authorization: 'Bearer other', 'content-type': 'application/json', 'x-title': 't', cookie: 'c' }, body: '{"model":"a/b"}' });
    assert.equal(good.status, 201);
    assert.equal(await good.text(), 'data: one\n\n');
    assert.equal(good.headers.get('retry-after'), '7');
    assert.equal(good.headers.get('x-secret'), null);
    assert.equal(calls[0].url, 'https://openrouter.ai/api/v1/chat/completions');
    assert.equal(calls[0].init.headers.authorization, `Bearer ${KEY}`);
    assert.equal(calls[0].init.headers['x-title'], 't');
    assert.equal(calls[0].init.headers.cookie, undefined);
    assert.equal(Buffer.from(calls[0].init.body).toString(), '{"model":"a/b"}');
    for (const [url, method] of [[`${lease.url}/chat/completions`, 'GET'], [`${lease.url}/models`, 'POST'], [lease.url.replace(lease.token, 'x'), 'POST']]) {
      assert.equal((await fetch(url, { method })).status, 404, url);
    }
    assert.equal(calls.length, 1);
  } finally {
    lease.revoke();
  }
});

test('the proxy says 502 with no detail when OpenRouter cannot be reached or the request is too big, and ends an empty answer', async () => {
  const failing = await leaseKey(KEY, async () => { throw new Error(`boom ${KEY}`); });
  const empty = await leaseKey(KEY, async () => new Response(null, { status: 204 }));
  const cut = await leaseKey(KEY, async () => new Response(new ReadableStream({ pull(controller) { controller.error(new Error('cut')); } }), { status: 200 }));
  try {
    const down = await fetch(`${failing.url}/chat/completions`, { method: 'POST', body: '{}' });
    assert.equal(down.status, 502);
    assert.equal(await down.text(), '');
    assert.equal((await fetch(`${empty.url}/chat/completions`, { method: 'POST', body: '{}' })).status, 204);
    await assert.rejects(fetch(`${cut.url}/chat/completions`, { method: 'POST', body: '{}' }).then((answered) => answered.text()));
    const big = await new Promise((resolve) => {
      const request = http.request(`${empty.url}/chat/completions`, { method: 'POST' }, (response) => resolve(response.statusCode));
      request.on('error', () => resolve('closed'));
      request.end(Buffer.alloc(33 * 1024 * 1024));
    });
    assert.ok(big === 502 || big === 'closed', String(big));
  } finally {
    for (const lease of [failing, empty, cut]) lease.revoke();
  }
});

test('the kept database is made beside the jobs; git finds the user\'s own config from the folder of the run', () => {
  const root = temp('oc-state-');
  const first = openState(path.join(root, 'a'));
  assert.equal(first.existed, false);
  fs.writeFileSync(first.dbFile, '');
  assert.equal(openState(path.join(root, 'a')).existed, true);

  const xdg = temp('oc-xdg-');
  fs.mkdirSync(path.join(xdg, 'git'));
  fs.writeFileSync(path.join(xdg, 'git', 'ignore'), '*.tmp\n');
  const run = temp('oc-run-');
  linkGitConfig({ XDG_CONFIG_HOME: xdg }, run);
  assert.equal(fs.readFileSync(path.join(run, 'config', 'git', 'ignore'), 'utf8'), '*.tmp\n');
  fs.rmSync(run, { recursive: true, force: true });
  assert.ok(fs.existsSync(path.join(xdg, 'git', 'ignore')));
  for (const env of [{}, { HOME: temp('oc-empty-') }, { USERPROFILE: temp('oc-win-') }]) {
    const dir = temp('oc-run-');
    linkGitConfig(env, dir);
    assert.deepEqual(fs.readdirSync(dir), []);
  }
});

test('the conversation of a job goes when the job ends, with its files, or with the project', () => {
  const root = path.join(temp('oc-files-'), 'factory', 'jobs');
  const files = createJobFiles(root);
  const keep = (projectId, jobId) => {
    files.write(projectId, jobId, 'spec.md', 'x');
    const dir = builderStateDir(files.dir(projectId, jobId));
    openState(dir);
    return dir;
  };
  const [one, two, other] = [keep('p1', 'j1'), keep('p1', 'j2'), keep('p2', 'j1')];
  assert.equal(one, path.join(root, '..', 'opencode', 'p1', 'j1'));
  files.forgetSession('p1', 'j1');
  assert.ok(!fs.existsSync(one) && fs.existsSync(files.dir('p1', 'j1')), 'the files of an ended job stay');
  files.remove('p1', 'j2');
  assert.ok(!fs.existsSync(two));
  files.remove('p2');
  assert.ok(!fs.existsSync(other) && !fs.existsSync(path.join(root, 'p2')));
  assert.ok(fs.existsSync(path.join(root, 'p1', 'j1')));
});
