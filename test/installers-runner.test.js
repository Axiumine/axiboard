// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// An install in the background (src/main/installers/runner.ts): the CLI run once
// and out of sight with every permission given, one install at a time, and how
// it ended kept. The CLI is a stand-in here: what it was started with, and what
// it answers when the test says so.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const paths = require('../testing/paths');
const { memoryDatabase } = require('../testing/memory-sqlite');

const { InstallerStore } = require(paths.file('src/main/installers/store'));
const { InstallerRunner } = require(paths.file('src/main/installers/runner'));
const { DEFAULT_SETTINGS } = require(paths.file('src/common/installers/prompt'));

const ONE = { url: 'https://github.com/app/one', description: 'One.', category: 'Design' };
const TWO = { url: 'https://github.com/app/two', description: 'Two.', category: 'Tools' };
const ID = 'default:github.com/app/one';
const ID_TWO = 'default:github.com/app/two';
const settled = () =>
  new Promise((resolve) => {
    setImmediate(resolve);
  });

function harness(t, { settings = {}, context = {}, disabled = [], now = true } = {}) {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ax-installers-'));
  t.after(() => fs.rmSync(tmpDir, { recursive: true, force: true }));
  const store = new InstallerStore(memoryDatabase(), { defaults: [ONE, TWO] });
  const runs = [];
  const state = { clock: 100, changes: 0, ended: [], hidden: [], warnings: [] };
  const runner = new InstallerRunner({
    store,
    settings: () => ({ ...DEFAULT_SETTINGS, ...settings }),
    contextOf: async (sessionId, cli) => {
      if (context instanceof Error) throw context;
      return { runtime: cli, projectPath: `/work/${sessionId}`, env: { KEY: 'v' }, launch: { shell: '/bin/zsh' }, ...context };
    },
    isCliEnabled: (cli) => !disabled.includes(cli),
    run: (spec) =>
      new Promise((resolve) => {
        const call = { spec, answer: (out) => resolve({ code: 0, stdout: '', stderr: '', timedOut: false, cancelled: false, ...out }) };
        runs.push(call);
        spec.onKill?.(() => call.answer({ code: -1, cancelled: true }));
      }),
    changed: () => {
      state.changes += 1;
    },
    ended: (...args) => state.ended.push(args),
    newOpencodeId: () => 'ses_helper',
    hideSession: (id) => state.hidden.push(id),
    log: { warn: (...args) => state.warnings.push(args.join(' ')) },
    tmpDir,
    ...(now && { now: () => ++state.clock }),
  });
  const claudeSays = (text) => ({ stdout: JSON.stringify({ type: 'result', subtype: 'success', result: text }) });
  return { store, runner, runs, state, tmpDir, claudeSays, runOf: (id) => store.runs()[id] };
}

test('Claude Code runs once in the folder of the session, with every permission and no session left', async (t) => {
  const h = harness(t);
  assert.deepEqual(await h.runner.start(ID, { sessionId: 's1', cli: 'claude' }), { ok: true });
  await settled();
  const { spec } = h.runs[0];
  assert.equal(spec.binary, 'claude');
  assert.deepEqual(spec.args, ['-p', '--output-format', 'json', '--no-session-persistence', '--dangerously-skip-permissions']);
  assert.equal(spec.cwd, '/work/s1');
  assert.deepEqual(spec.env, { KEY: 'v', NO_COLOR: '1' });
  assert.deepEqual(spec.launch, { shell: '/bin/zsh' });
  assert.equal(spec.timeoutMs, 15 * 60 * 1000);
  assert.match(spec.stdin, /^Install one for the coding agent of this session \(Claude Code\)\./);
  assert.match(spec.stdin, /RESULT: not installed$/);
  assert.deepEqual(h.runOf(ID), { status: 'running', cli: 'claude', folder: '/work/s1', summary: '', startedAt: 102, endedAt: null });
  h.runs[0].answer(h.claudeSays('It is in ~/.claude.\nRESULT: installed'));
  await settled();
  assert.deepEqual(h.runOf(ID), { status: 'installed', cli: 'claude', folder: '/work/s1', summary: 'It is in ~/.claude.', startedAt: 102, endedAt: 103 });
  assert.equal(h.state.changes, 3, 'waiting, running, ended');
  assert.deepEqual(h.state.ended, [['s1', { id: ID, origin: 'default', ...ONE }, h.runOf(ID)]]);
});

test('Codex answers in a file, which goes afterwards', async (t) => {
  const h = harness(t);
  await h.runner.start(ID, { sessionId: 's1', cli: 'codex' });
  await settled();
  const { spec } = h.runs[0];
  const outFile = spec.args[spec.args.indexOf('-o') + 1];
  assert.equal(path.dirname(outFile), h.tmpDir);
  assert.deepEqual(
    spec.args.filter((arg) => arg !== outFile),
    ['exec', '--ephemeral', '--skip-git-repo-check', '--dangerously-bypass-approvals-and-sandbox', '-o', '-'],
  );
  assert.equal(spec.env.CODEX_INTERNAL_ORIGINATOR_OVERRIDE, 'axiboard_installer');
  fs.writeFileSync(outFile, 'Already in ~/.codex.\nRESULT: already installed\n');
  h.runs[0].answer({});
  await settled();
  assert.equal(h.runOf(ID).status, 'already');
  assert.equal(h.runOf(ID).summary, 'Already in ~/.codex.');
  assert.deepEqual(fs.readdirSync(h.tmpDir), []);
});

test('Codex that wrote no file failed, with what it printed', async (t) => {
  const h = harness(t);
  await h.runner.start(ID, { sessionId: 's1', cli: 'codex' });
  await settled();
  h.runs[0].answer({ code: 1, stderr: 'ERROR: not logged in' });
  await settled();
  assert.deepEqual([h.runOf(ID).status, h.runOf(ID).summary], ['failed', 'Codex: not logged in']);
});

test("OpenCode's session is hidden, only its last words count, and it is deleted", async (t) => {
  const h = harness(t);
  await h.runner.start(ID, { sessionId: 's1', cli: 'opencode' });
  await settled();
  assert.deepEqual(h.runs[0].spec.args, ['run', '--session', 'ses_helper', '--format', 'json', '--auto']);
  assert.deepEqual(h.state.hidden, ['ses_helper']);
  const say = (text) => JSON.stringify({ type: 'text', part: { text } });
  h.runs[0].answer({ stdout: `${say('Reading the docs.')}\n${say('Done.\nRESULT: installed')}\n` });
  await settled();
  assert.deepEqual([h.runOf(ID).status, h.runOf(ID).summary], ['installed', 'Done.']);
  assert.deepEqual(h.runs[1].spec.args, ['session', 'delete', 'ses_helper']);
  assert.equal(h.runs[1].spec.cwd, '/work/s1');
  h.runs[1].answer({ code: 1, stderr: 'not found' });
  await settled();
  assert.match(h.state.warnings.join(), /ses_helper/);
  assert.equal(h.runOf(ID).status, 'installed');
});

test('an answer without its last line is not an install', async (t) => {
  const h = harness(t);
  await h.runner.start(ID, { sessionId: 's1', cli: 'claude' });
  await settled();
  h.runs[0].answer(h.claudeSays('I think it is fine.'));
  await settled();
  assert.deepEqual([h.runOf(ID).status, h.runOf(ID).summary], ['failed', 'I think it is fine.']);
});

test('a CLI that is not there, or takes too long, says what to do', async (t) => {
  const h = harness(t, { settings: { timeoutMin: 2 } });
  await h.runner.start(ID, { sessionId: 's1', cli: 'claude' });
  await settled();
  assert.equal(h.runs[0].spec.timeoutMs, 120000);
  h.runs[0].answer({ code: -1, timedOut: true });
  await settled();
  assert.equal(h.runOf(ID).summary, 'Claude Code took longer than 2 minutes and was stopped. You can raise the limit in Settings → Installers.');
  await h.runner.start(ID, { sessionId: 's1', cli: 'claude' });
  await settled();
  h.runs[1].answer({ code: 127, stderr: 'zsh: command not found: claude' });
  await settled();
  assert.equal(h.runOf(ID).summary, 'Claude Code was not found in your login shell. Install it, or pick another CLI in Settings → Installers.');
});

test('installs wait for each other, and one that goes wrong does not hold the next', async (t) => {
  const h = harness(t);
  await h.runner.start(ID, { sessionId: 's1', cli: 'claude' });
  await h.runner.start(ID_TWO, { sessionId: 's2', cli: 'claude' });
  await settled();
  assert.equal(h.runs.length, 1);
  assert.equal(h.runOf(ID_TWO).status, 'waiting');
  h.runs[0].answer({ code: 1, stderr: 'boom' });
  await settled();
  assert.equal(h.runs.length, 2);
  assert.equal(h.runOf(ID).status, 'failed');
  assert.equal(h.runOf(ID_TWO).status, 'running');
});

test('the same entry is not installed twice at once', async (t) => {
  const h = harness(t);
  const both = await Promise.all([h.runner.start(ID, { sessionId: 's1', cli: 'claude' }), h.runner.start(ID, { sessionId: 's1', cli: 'claude' })]);
  assert.deepEqual(both, [{ ok: true }, { ok: false, error: 'This is being installed already.' }]);
});

test('one can be cancelled while it runs, and while it waits', async (t) => {
  const h = harness(t);
  await h.runner.start(ID, { sessionId: 's1', cli: 'claude' });
  await h.runner.start(ID_TWO, { sessionId: 's1', cli: 'claude' });
  await settled();
  assert.equal(h.runner.cancel(ID_TWO), true);
  assert.equal(h.runOf(ID_TWO).status, 'cancelled', 'at once: it had not started');
  assert.equal(h.runner.cancel(ID), true);
  await settled();
  assert.equal(h.runOf(ID).status, 'cancelled');
  assert.equal(h.runs.length, 1, 'the one that waited never ran');
  assert.equal(h.runner.cancel(ID), false);
  assert.deepEqual(h.state.ended, [], 'nobody needs telling');
  assert.deepEqual(await h.runner.start(ID_TWO, { sessionId: 's1', cli: 'claude' }), { ok: true }, 'and it can start again');
});

test('one cancelled while it waits can start again before its turn comes', async (t) => {
  const h = harness(t);
  await h.runner.start(ID, { sessionId: 's1', cli: 'claude' });
  await h.runner.start(ID_TWO, { sessionId: 's1', cli: 'claude' });
  h.runner.cancel(ID_TWO);
  await h.runner.start(ID_TWO, { sessionId: 's2', cli: 'claude' });
  await settled();
  h.runs[0].answer(h.claudeSays('RESULT: installed'));
  await settled();
  assert.equal(h.runs.length, 2);
  assert.deepEqual([h.runOf(ID_TWO).status, h.runOf(ID_TWO).folder], ['running', '/work/s2']);
});

test('one cancelled before it is in line never gets there', async (t) => {
  const h = harness(t);
  const starting = h.runner.start(ID, { sessionId: 's1', cli: 'claude' });
  assert.equal(h.runner.cancel(ID), true);
  assert.deepEqual(await starting, { ok: false, error: 'Cancelled.' });
  await settled();
  assert.equal(h.runs.length, 0);
  assert.equal(h.runOf(ID), undefined);
  assert.deepEqual(await h.runner.start(ID, { sessionId: 's1', cli: 'claude' }), { ok: true });
});

test('nothing is kept of the install of an entry deleted meanwhile', async (t) => {
  const h = harness(t);
  await h.runner.start(ID, { sessionId: 's1', cli: 'claude' });
  await settled();
  h.store.remove(ID);
  h.runner.cancel(ID);
  await settled();
  assert.deepEqual(h.store.runs(), {});
});

test('the CLI chosen in Settings runs it, when it is turned on', async (t) => {
  const h = harness(t, { settings: { engine: 'codex' } });
  await h.runner.start(ID, { sessionId: 's1', cli: 'claude' });
  await settled();
  assert.equal(h.runs[0].spec.binary, 'codex');
  assert.match(h.runs[0].spec.stdin, /\(Codex\)/);
  const off = harness(t, { disabled: ['claude'] });
  assert.deepEqual(await off.runner.start(ID, { sessionId: 's1', cli: 'claude' }), { ok: false, error: 'Claude Code is turned off in Settings → CLIs & sessions.' });
  assert.equal(off.runOf(ID), undefined);
});

test('what cannot start says why, and leaves nothing running', async (t) => {
  const h = harness(t);
  assert.match((await h.runner.start('own-9', { sessionId: 's1', cli: 'claude' })).error, /not in the list any more/);
  const lost = harness(t, { context: new Error('no shell') });
  assert.deepEqual(await lost.runner.start(ID, { sessionId: 's1', cli: 'claude' }), { ok: false, error: 'no shell' });
  assert.equal(lost.runner.cancel(ID), false);
});

test('an install that cannot be recorded is logged, and the next one in line still runs', async (t) => {
  const h = harness(t);
  const setRun = h.store.setRun.bind(h.store);
  let failed = false;
  h.store.setRun = (id, run) => {
    if (run.status === 'running' && !failed) {
      failed = true;
      throw new Error('database is full');
    }
    setRun(id, run);
  };
  assert.deepEqual(await h.runner.start(ID, { sessionId: 's1', cli: 'claude' }), { ok: true });
  await settled();
  assert.deepEqual(h.state.warnings, ['[installers] Error: database is full']);
  assert.equal(h.runs.length, 0, 'no CLI is started for it');
  await h.runner.start(ID_TWO, { sessionId: 's1', cli: 'claude' });
  await settled();
  assert.equal(h.runs.length, 1);
  h.runs[0].answer(h.claudeSays('RESULT: installed'));
  await settled();
  assert.equal(h.runOf(ID_TWO).status, 'installed');
});

test('when the app quits, what runs is stopped and nothing more is written', async (t) => {
  const h = harness(t);
  await h.runner.start(ID, { sessionId: 's1', cli: 'claude' });
  await h.runner.start(ID_TWO, { sessionId: 's1', cli: 'claude' });
  await settled();
  const { changes } = h.state;
  h.runner.stopAll();
  await settled();
  assert.equal(h.runs.length, 1);
  assert.deepEqual([h.runOf(ID).status, h.runOf(ID_TWO).status], ['running', 'waiting'], 'the next start marks them interrupted');
  assert.equal(h.state.changes, changes);
});

test('a session without a shell of its own, on the real clock', async (t) => {
  const h = harness(t, { context: { launch: undefined }, now: false });
  const before = Date.now();
  await h.runner.start(ID, { sessionId: 's1', cli: 'claude' });
  await settled();
  assert.equal(h.runs[0].spec.launch, null);
  assert.ok(h.runOf(ID).startedAt >= before);
});

test('a long summary is cut', async (t) => {
  const h = harness(t);
  await h.runner.start(ID, { sessionId: 's1', cli: 'claude' });
  await settled();
  h.runs[0].answer(h.claudeSays(`${'a'.repeat(20000)}\nRESULT: installed`));
  await settled();
  assert.equal(h.runOf(ID).summary.length, 8000);
});
