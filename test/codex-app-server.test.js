// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// src/main/codex-app-server.ts: how much of a ChatGPT plan is used, asked of the Codex of the user with a real process that
// speaks as `codex app-server` does, one JSON message a line.
const paths = require('../testing/paths');
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { spawn } = require('node:child_process');
const { EventEmitter } = require('node:events');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { PassThrough } = require('node:stream');

const { codexStillOpen, readCodexUsage } = require(paths.file('src/main/codex-app-server'));
const { transformUsageResponse } = require(paths.file('src/main/codex-auth'));
const { NoUsage } = require(paths.file('src/main/usage-source'));

/** The app-server: it answers only after the handshake, and says in `heard` what it was sent when it is asked to. */
const SERVER = `
const answer = JSON.parse(process.env.ANSWER);
const heard = [];
const say = (message) => process.stdout.write(JSON.stringify(message) + '\\n');
process.stdout.write(answer.greeting || 'Welcome back, this is what the shell prints first\\n');
require('node:readline').createInterface({ input: process.stdin }).on('line', (line) => {
  const message = JSON.parse(line);
  heard.push(message);
  if (message.method === 'initialize') {
    if (!answer.greeting) say({ method: 'account/updated', params: { authMode: 'chatgpt' } });
    if (answer.initialize) return say({ id: message.id, ...answer.initialize });
    return say({ id: message.id, result: { userAgent: 'axiboard' } });
  }
  if (message.method !== 'account/rateLimits/read') return;
  process.stderr.write(JSON.stringify(heard));
  if (answer.exit !== undefined) process.exit(answer.exit);
  if (!answer.silent) say({ id: message.id, ...answer.read });
});
`;

/** One reading with the server above in the place of Codex. */
function reading(answer, over = {}) {
  const world = { heard: '', children: [], commands: [] };
  const answered = readCodexUsage(
    { launch: () => ({ shell: '/bin/zsh', extraArgs: [] }), env: { PATH: process.env.PATH, ANSWER: JSON.stringify(answer) }, version: '9.8.7', onKill: (kill) => (world.kill = kill) },
    {
      spawn: (file, args, options) => {
        world.commands.push([file, args]);
        world.options = options;
        // Its stderr is for the test alone: the app leaves it out.
        const child = spawn(process.execPath, ['-e', SERVER], { ...options, stdio: 'pipe' });
        child.stderr.on('data', (text) => (world.heard += text));
        world.children.push(child);
        return child;
      },
      ...over,
    },
  );
  return { world, answered };
}

/** What the `codex` of a home is started with, when the files of the shell have a name of their own for it. */
function started(t, more = {}) {
  const home = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'codex-usage-')));
  t.after(() => fs.rmSync(home, { recursive: true, force: true }));
  const seen = path.join(home, 'seen.json');
  const program = `#!${process.execPath}\nrequire('node:fs').writeFileSync(${JSON.stringify(seen)}, JSON.stringify({ args: process.argv.slice(2), cwd: process.cwd(), env: process.env }));\n${SERVER}`;
  fs.writeFileSync(path.join(home, 'codex'), program, { mode: 0o755 });
  fs.writeFileSync(path.join(home, '.profile'), `export PATH='${home}':"$PATH" CODEX_INTERNAL_ORIGINATOR_OVERRIDE=from-the-profile\n`);
  const env = { PATH: process.env.PATH, HOME: home, ANSWER: JSON.stringify({ read: { result: FULL } }), CODEX_INTERNAL_ORIGINATOR_OVERRIDE: 'from-the-app' };
  const usage = readCodexUsage({ launch: () => ({ shell: '/bin/sh', extraArgs: [] }), env, version: '1', onKill() {} }, { home, ...more });
  return usage.then(() => ({ home, ...JSON.parse(fs.readFileSync(seen, 'utf8')) }));
}

test('Codex is told the name of Axiboard whatever the shell or the app was given, and starts in the home', { skip: process.platform === 'win32' ? 'a POSIX shell' : false }, async (t) => {
  const { home, args, cwd, env } = await started(t);
  assert.deepEqual([args, cwd, env.CODEX_INTERNAL_ORIGINATOR_OVERRIDE], [['app-server'], home, 'axiboard']);
});

const gone = (child) => (child.exitCode !== null || child.signalCode !== null ? Promise.resolve() : new Promise((resolve) => child.once('exit', resolve)));

const FULL = {
  rateLimits: {
    limitId: 'codex',
    limitName: null,
    primary: { usedPercent: 25, windowDurationMins: 300, resetsAt: 4_000_000_000 },
    secondary: { usedPercent: 60, windowDurationMins: 10_080, resetsAt: 4_000_500_000 },
    credits: { hasCredits: true, unlimited: false, balance: '12' },
    planType: 'plus',
    rateLimitReachedType: null,
  },
  rateLimitsByLimitId: {
    codex: { limitId: 'codex', primary: { usedPercent: 25, windowDurationMins: 300, resetsAt: 4_000_000_000 } },
    codex_other: { limitId: 'codex_other', limitName: 'Mini', primary: { usedPercent: 42, windowDurationMins: 60, resetsAt: 4_000_000_100 }, secondary: null },
  },
  rateLimitResetCredits: { availableCount: 2, credits: null },
};

test('Codex is asked after the handshake, under the name of Axiboard, and its answer is that of the account', async () => {
  const { world, answered } = reading({ read: { result: FULL } });
  const usage = await answered;
  assert.deepEqual(usage, {
    rate_limit: { limit_reached: false, primary_window: { used_percent: 25, limit_window_seconds: 18_000, reset_at: 4_000_000_000 }, secondary_window: { used_percent: 60, limit_window_seconds: 604_800, reset_at: 4_000_500_000 } },
    additional_rate_limits: [{ limit_name: 'Mini', metered_feature: 'codex_other', rate_limit: { limit_reached: false, primary_window: { used_percent: 42, limit_window_seconds: 3600, reset_at: 4_000_000_100 }, secondary_window: null } }],
    plan_type: 'plus',
    credits: { balance: '12', unlimited: false, has_credits: true },
    rate_limit_reset_credits: { available_count: 2 },
  });
  const shown = transformUsageResponse(usage);
  assert.deepEqual(
    shown.limits.map(({ label, percent, model }) => [label, percent, model]),
    [
      ['Codex 5h', 25, null],
      ['Codex 1wk', 60, null],
      ['Mini (1h)', 42, 'Mini'],
    ],
  );
  assert.deepEqual([shown.planType, shown.credits, shown.resetCredits, shown.limitReached], ['plus', { balance: '12', unlimited: false, hasCredits: true }, 2, false]);

  await gone(world.children[0]);
  const heard = JSON.parse(world.heard);
  assert.deepEqual(
    heard.map(({ method }) => method),
    ['initialize', 'initialized', 'account/rateLimits/read'],
  );
  assert.deepEqual(heard[0].params, { clientInfo: { name: 'axiboard', title: 'Axiboard', version: '9.8.7' } });
  assert.equal(world.commands.length, 1);
  assert.equal(world.commands[0][0], '/bin/zsh');
  assert.match(world.commands[0][1].at(-1), /^exec .*codex'? '?app-server'?$/);
  assert.equal(world.options.env.CODEX_INTERNAL_ORIGINATOR_OVERRIDE, 'axiboard');
  assert.equal(world.options.detached, process.platform !== 'win32');
});

test('a shell that prints without ending its line, as with the integration of iTerm2, hides no answer of Codex', async () => {
  const { answered } = reading({ greeting: '\u001b]1337;ShellIntegrationVersion=14;shell=zsh\u0007', read: { result: FULL } }, { timeoutMs: 3000 });
  assert.equal((await answered).rate_limit.primary_window.used_percent, 25);
});

test('nor does one that prints a brace', async () => {
  const { answered } = reading({ greeting: '{dev} ', read: { result: FULL } }, { timeoutMs: 3000 });
  assert.equal((await answered).rate_limit.primary_window.used_percent, 25);
});

test('a limit that is reached is said, and a window without its length or its reset still counts', async () => {
  const { answered } = reading({ read: { result: { rateLimits: { primary: { usedPercent: 100 }, rateLimitReachedType: 'rate_limit_reached' } } } });
  const usage = await answered;
  assert.deepEqual(usage.rate_limit, { limit_reached: true, primary_window: { used_percent: 100, limit_window_seconds: null, reset_at: null }, secondary_window: null });
  assert.deepEqual(usage.additional_rate_limits, []);
  assert.deepEqual(Object.keys(usage), ['rate_limit', 'additional_rate_limits']);
  assert.equal(transformUsageResponse(usage).limitReached, true);
});

test('a reached limit is an answer even with no window to show', async () => {
  const { answered } = reading({ read: { result: { rateLimits: { primary: { usedPercent: 'many' }, rateLimitReachedType: 'workspace_member_usage_limit_reached' } } } });
  assert.equal((await answered).rate_limit.limit_reached, true);
});

test('only a limit of its own is an answer too', async () => {
  const { answered } = reading({ read: { result: { rateLimits: {}, rateLimitsByLimitId: { codex: {}, other: { primary: { usedPercent: 1 } } } } } });
  assert.deepEqual(
    (await answered).additional_rate_limits.map(({ limit_name: name, metered_feature: feature }) => [name, feature]),
    [[null, 'other']],
  );
});

test('why there is no usage is said in words of ours, never in those of Codex', async () => {
  const error = (code, message) => ({ read: { error: { code, message } } });
  const cases = [
    [error(-32600, 'chatgpt authentication required to read rate limits'), /not signed in with a ChatGPT plan/],
    [error(-32600, 'codex account authentication required to read rate limits'), /not signed in with a ChatGPT plan/],
    [error(-32600, 'Invalid request: unknown variant `account/rateLimits/read`'), /Update Codex/],
    [error(-32601, 'no such method'), /Update Codex/],
    [error(-32603, 'failed for person@example.com'), /Codex could not read the usage of your plan/],
    [{ initialize: { error: { code: -32603, message: 'person@example.com' } } }, /Codex could not read the usage of your plan/],
    [{ read: { result: { rateLimits: { credits: { hasCredits: true, unlimited: true } } } } }, /Codex gave no limits/],
    [{ read: { result: null } }, /Codex gave no limits/],
    [{ exit: 3 }, /Codex did not say/],
  ];
  for (const [answer, said] of cases) {
    const { world, answered } = reading(answer);
    await assert.rejects(answered, (thrown) => {
      assert.ok(thrown instanceof NoUsage);
      assert.match(thrown.message, said);
      assert.doesNotMatch(thrown.message, /example\.com/);
      return true;
    });
    await gone(world.children[0]);
  }
});

test('one that does not answer is ended when its time is up', async () => {
  const { world, answered } = reading({ silent: true }, { timeoutMs: 1500 });
  await assert.rejects(answered, /Codex did not answer in time/);
  await gone(world.children[0]);
});

/** A child that is made by hand: for what a real process does too rarely. */
function madeChild() {
  const child = new EventEmitter();
  return Object.assign(child, { pid: undefined, stdin: new PassThrough(), stdout: new PassThrough(), kill: (signal) => (child.killed = signal) });
}

const where = { launch: () => ({ shell: '/bin/zsh', extraArgs: ['-f'] }), env: {}, version: '1', onKill() {} };

test('a program that cannot be started, at once or later, is one that did not say', async () => {
  const thrown = () => {
    throw new Error('EAGAIN');
  };
  await assert.rejects(readCodexUsage(where, { spawn: thrown }), /Codex did not say/);
  const child = madeChild();
  const answered = readCodexUsage(where, { spawn: () => child });
  child.stdin.emit('error', new Error('EPIPE'));
  child.emit('error', new Error('ENOENT'));
  child.emit('close', null);
  await assert.rejects(answered, /Codex did not say/);
});

test('one that gets no pipes, with too many files open, did not say either, and its error is heard', async () => {
  const child = Object.assign(new EventEmitter(), { pid: undefined, stdin: undefined, stdout: undefined });
  const answered = readCodexUsage(where, { spawn: () => child });
  child.emit('error', new Error('spawn /bin/zsh EMFILE'));
  await assert.rejects(answered, (thrown) => thrown instanceof NoUsage && /Codex did not say/.test(thrown.message));
});

test('the app can end the reading that runs', async () => {
  const { world, answered } = reading({ silent: true }, { timeoutMs: 20_000 });
  await new Promise((resolve) => setTimeout(resolve, 300));
  world.kill();
  await assert.rejects(answered, NoUsage);
  await gone(world.children[0]);
  world.kill();
});

test('an answer that comes in pieces is read whole, and the process is let go once it has answered', async () => {
  const child = madeChild();
  const answered = readCodexUsage(where, { spawn: () => child, platform: 'linux' });
  child.stdout.write('{"id":1,"result":{}}\n[1]\n{"id":9}\n{"id":2,"result":{"rateLimits":{"pri');
  child.stdout.write('mary":{"usedPercent":3}}}}\n');
  assert.equal((await answered).rate_limit.primary_window.used_percent, 3);
  assert.equal(child.stdin.writableEnded, true);
  assert.equal(child.killed, 'SIGTERM');
  child.emit('close', 0);
});

test('a window that started again since it was read is left out; with none left there is nothing to say', () => {
  const at = (seconds) => ({ used_percent: 50, limit_window_seconds: 18_000, reset_at: seconds });
  const usage = { rate_limit: { limit_reached: true, primary_window: at(100), secondary_window: at(900) }, additional_rate_limits: [{ limit_name: 'Mini', metered_feature: 'm', rate_limit: { limit_reached: false, primary_window: at(900), secondary_window: at(100) } }] };
  assert.equal(codexStillOpen(usage, 99_999), usage, 'all still open: as it was read');
  const later = codexStillOpen(usage, 100_000);
  assert.deepEqual([later.rate_limit.primary_window, later.rate_limit.secondary_window], [null, at(900)]);
  assert.equal(later.rate_limit.limit_reached, false, 'what was reached may be what started again');
  assert.deepEqual(later.additional_rate_limits[0].rate_limit, { limit_reached: false, primary_window: at(900), secondary_window: null });
  assert.equal(codexStillOpen(usage, 900_000), null);
  const unknown = { rate_limit: { limit_reached: true, primary_window: null, secondary_window: null }, additional_rate_limits: [] };
  assert.equal(codexStillOpen(unknown, 900_000), unknown, 'a limit reached with no window has nothing that ends');
});

test('a shell of Windows gets the command alone, as it has no exec', async () => {
  const started = [];
  const spawn = (file, args) => {
    started.push([file, args.join(' ')]);
    throw new Error('not here');
  };
  for (const shell of ['powershell.exe', '/bin/bash']) await assert.rejects(readCodexUsage({ ...where, launch: () => ({ shell, extraArgs: [] }) }, { spawn }), /did not say how much of your plan is used/);
  assert.match(started[0][1], /codex/);
  assert.doesNotMatch(started[0][1], /exec /);
  assert.match(started[1][1], /exec .*codex/);
});
