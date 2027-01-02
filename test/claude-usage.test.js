// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// src/main/claude-usage.ts: how much of a Claude plan is used, asked of the Claude Code of the user with /usage. The first
// tests run a program named `claude` in a real shell; what it answers is made up.
const paths = require('../testing/paths');
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const { claudeStillOpen, readClaudeUsage } = require(paths.file('src/main/claude-usage'));
const { transformUsageResponse } = require(paths.file('src/main/claude-auth'));
const { NotThisTime, NoUsage } = require(paths.file('src/main/usage-source'));

const WEEK = { kind: 'weekly_all', group: 'weekly', percent: 12.5, resets_at: '2100-01-08T10:00:00Z', scope: null, severity: 'normal', is_active: true };
const SESSION = { kind: 'session', group: 'session', percent: 40, resets_at: '2100-01-02T10:00:00Z', scope: null, severity: 'warning', is_active: false };
const MODEL = { kind: 'weekly_scoped', group: 'weekly', percent: 3, resets_at: '2100-01-08T10:00:00Z', scope: { model: { display_name: 'Opus' }, surface: null }, severity: 'normal', is_active: false };

const lines = (...messages) => messages.map((message) => JSON.stringify(message)).join('\n');
const init = (version) => ({ type: 'system', subtype: 'init', claude_code_version: version });
const said = (report) => ({ type: 'assistant', message: { content: [{ type: 'text', text: 'person@example.com has used 12%' }] }, ...(report === undefined ? {} : { usage_report: report }) });
const report = (limits) => said({ session: { total_cost_usd: 0 }, rate_limits: { limits, extra_usage: null } });
const END = { type: 'result', subtype: 'success', num_turns: 0 };

const skip = process.platform === 'win32' ? 'a POSIX shell' : false;

/** A home whose shell finds a `claude` that answers with what it was given, and sets what a user's own files may set. */
function home(t) {
  const dir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'claude-usage-')));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const bin = path.join(dir, 'bin');
  fs.mkdirSync(bin);
  const program = `#!${process.execPath}
const seen = { args: process.argv.slice(2), stdin: require('node:fs').readFileSync(0, 'utf8'), cwd: process.cwd(), env: process.env };
require('node:fs').writeFileSync(${JSON.stringify(path.join(dir, 'seen.json'))}, JSON.stringify(seen));
console.log(${JSON.stringify(lines(init('2.1.358'), report([SESSION, WEEK]), END))});
`;
  fs.writeFileSync(path.join(bin, 'claude'), program, { mode: 0o755 });
  const profile = ['echo Welcome back', `export PATH='${bin}':"$PATH"`, 'export ANTHROPIC_API_KEY=from-the-profile', 'export CLAUDE_CODE_OAUTH_TOKEN=from-the-profile', 'export CLAUDE_CONFIG_DIR=/from/the/profile'];
  fs.writeFileSync(path.join(dir, '.profile'), `${profile.join('\n')}\n`);
  return { dir, seen: () => JSON.parse(fs.readFileSync(path.join(dir, 'seen.json'), 'utf8')) };
}

const sourceOf = (dir) => ({ launch: () => ({ shell: '/bin/sh', extraArgs: [] }), env: { PATH: process.env.PATH, HOME: dir, ANTHROPIC_AUTH_TOKEN: 'from-the-app', ANTHROPIC_MODEL: 'kept' }, version: '1', onKill() {} });

test('/usage is asked of Claude Code with no tools, no session kept and nothing of the user loaded, and its rows are the answer', { skip }, async (t) => {
  const { dir, seen } = home(t);
  const usage = await readClaudeUsage(null, sourceOf(dir), { home: dir });
  assert.deepEqual(usage, { limits: [SESSION, WEEK] });
  const { args, stdin, cwd } = seen();
  assert.equal(stdin, '/usage');
  assert.deepEqual(args, ['-p', '--safe-mode', '--setting-sources', 'user', '--output-format', 'stream-json', '--verbose', '--no-session-persistence', '--tools', '', '--strict-mcp-config']);
  assert.equal(cwd, dir);
});

test('the account is the one of the folder asked for, whatever keys and folders the shell sets', { skip }, async (t) => {
  const { dir, seen } = home(t);
  const keys = ['ANTHROPIC_API_KEY', 'ANTHROPIC_AUTH_TOKEN', 'CLAUDE_CODE_OAUTH_TOKEN'];
  await readClaudeUsage('/home/me/.claude-work/', sourceOf(dir), { home: dir });
  const other = seen().env;
  assert.equal(other.CLAUDE_CONFIG_DIR, '/home/me/.claude-work/', 'as it was written: the sign-in is kept under that text');
  assert.deepEqual(
    keys.filter((name) => name in other),
    [],
  );
  assert.equal(other.ANTHROPIC_MODEL, 'kept');
  await readClaudeUsage(null, sourceOf(dir), { home: dir });
  const own = seen().env;
  assert.equal('CLAUDE_CONFIG_DIR' in own, false, 'the account of ~/.claude is the one with no folder named');
  assert.deepEqual(
    keys.filter((name) => name in own),
    [],
  );
});

test('on Windows, where there is no env, a shell as Git Bash puts the account after its own files too', { skip }, async (t) => {
  const { dir, seen } = home(t);
  const windows = { home: dir, platform: 'win32' };
  await readClaudeUsage('/home/me/it is work', sourceOf(dir), windows);
  const other = seen();
  assert.equal(other.env.CLAUDE_CONFIG_DIR, '/home/me/it is work');
  await readClaudeUsage(null, sourceOf(dir), windows);
  const own = seen().env;
  for (const name of ['CLAUDE_CONFIG_DIR', 'ANTHROPIC_API_KEY', 'ANTHROPIC_AUTH_TOKEN', 'CLAUDE_CODE_OAUTH_TOKEN']) assert.equal(name in own, false, name);
  assert.equal('CLAUDE_CODE_OAUTH_TOKEN' in other.env, false);
});

test('the app can end the reading that runs: a Claude Code that does not answer does not outlive it', { skip }, async (t) => {
  const { dir } = home(t);
  const pid = path.join(dir, 'pid');
  fs.writeFileSync(path.join(dir, 'bin', 'claude'), `#!${process.execPath}\nrequire('node:fs').writeFileSync(${JSON.stringify(pid)}, String(process.pid));\nsetInterval(() => {}, 1000);\n`, { mode: 0o755 });
  let kill;
  const answered = readClaudeUsage(null, { ...sourceOf(dir), onKill: (end) => (kill = end) }, { home: dir });
  while (!fs.existsSync(pid) || !fs.readFileSync(pid, 'utf8')) await new Promise((resolve) => setTimeout(resolve, 20));
  const program = Number(fs.readFileSync(pid, 'utf8'));
  t.after(() => {
    try {
      process.kill(program, 'SIGKILL');
    } catch {
      // It ended, as it should.
    }
  });
  kill();
  await assert.rejects(answered, NoUsage);
  assert.throws(() => process.kill(program, 0), { code: 'ESRCH' });
});

/** A reading with a program that gave `result`, and what it was started with. */
function answered(result, over = {}) {
  const world = {};
  const usage = readClaudeUsage(over.configDir ?? null, sourceOf('/home/me'), {
    run: async (spec) => {
      world.spec = spec;
      return { code: 0, stdout: '', stderr: '', timedOut: false, cancelled: false, ...result };
    },
    platform: over.platform ?? 'linux',
  });
  return { world, usage };
}

test('on Windows, which has no env, the variables are those of the process', async () => {
  const { world, usage } = answered({ stdout: lines(report([WEEK])) }, { platform: 'win32', configDir: 'C:\\work' });
  await usage;
  const { binary, env, stdin, timeoutMs } = world.spec;
  assert.deepEqual([binary, stdin, timeoutMs], ['claude', '/usage', 45_000]);
  assert.equal(env.CLAUDE_CONFIG_DIR, 'C:\\work');
  assert.equal('ANTHROPIC_AUTH_TOKEN' in env, false);
});

test('a row without a percent is left out, and one of a new kind is shown', async () => {
  const added = { kind: 'something_new', percent: 7 };
  const { usage } = answered({ stdout: lines(init('2.1.400'), report([{ ...WEEK, percent: null }, { kind: 'session' }, { ...SESSION, percent: 'most' }, 'x', null, added, MODEL]), END) });
  const read = await usage;
  assert.deepEqual(read, { limits: [added, MODEL] });
  assert.deepEqual(
    transformUsageResponse(read).limits.map(({ label, percent }) => [label, percent]),
    [
      ['Week', 7],
      ['Week (Opus)', 3],
    ],
  );
});

test('why there is no usage is said in words of ours, never in those of Claude Code', async () => {
  const UPDATE = /Update Claude Code to see the usage of your plan/;
  const NONE = /gave no usage of a plan for this sign-in/;
  const SILENT = /did not say how much of your plan is used/;
  const cases = [
    [{ stdout: lines(init('2.1.272'), said(), END) }, UPDATE],
    [{ stdout: `\u001b]1337;ShellIntegrationVersion=14;shell=zsh\u0007${lines(init('2.1.272'), said(), END)}` }, UPDATE],
    [{ stdout: lines(init('2.1.273'), said(), END) }, NONE],
    [{ stdout: lines(said(), END) }, NONE],
    [{ stdout: lines(init('2.1.358'), report([]), END) }, NONE],
    [{ stdout: lines(init('2.1.358'), report([{ kind: 'session' }]), END) }, NONE],
    [{ stdout: 'person@example.com is not JSON\n{"half":' }, SILENT],
    [{ code: 127, stderr: 'claude: command not found' }, SILENT],
    [{ code: 1, stderr: "error: unknown option '--safe-mode'" }, SILENT],
    [{ code: -1, timedOut: true, stdout: lines(init('2.1.358')) }, /Claude Code did not answer in time/],
  ];
  for (const [result, words] of cases) {
    await assert.rejects(answered(result).usage, (thrown) => {
      assert.match(thrown.message, words);
      assert.doesNotMatch(thrown.message, /example\.com/);
      assert.equal(thrown instanceof NoUsage, true);
      assert.equal(thrown instanceof NotThisTime, false);
      return true;
    });
  }
});

test('a report without the limits says nothing of the sign-in: Claude Code may have them a little later', async () => {
  for (const rates of [{ limits: null, extra_usage: { is_enabled: false, monthly_limit: null } }, null])
    await assert.rejects(answered({ stdout: lines(init('2.1.358'), said({ session: {}, rate_limits: rates }), END) }).usage, (thrown) => {
      assert.ok(thrown instanceof NotThisTime);
      assert.equal(thrown.message, 'Claude Code gave no limits this time. It is asked again in a few minutes.');
      return true;
    });
});

test('a reading that came before its time was up counts, also when the program then hung', async () => {
  const { usage } = answered({ code: -1, timedOut: true, stdout: lines(init('2.1.358'), report([WEEK])) });
  assert.deepEqual(await usage, { limits: [WEEK] });
});

test('a window that started again since it was read is left out; with none left there is nothing to say', () => {
  const usage = { limits: [SESSION, WEEK, { kind: 'x', percent: 1 }, { kind: 'y', percent: 1, resets_at: 'soon' }] };
  const reset = Date.parse(SESSION.resets_at);
  assert.deepEqual(claudeStillOpen(usage, reset - 1).limits.length, 4);
  assert.deepEqual(claudeStillOpen(usage, reset).limits, usage.limits.slice(1));
  assert.equal(claudeStillOpen({ limits: [SESSION] }, reset), null);
});
