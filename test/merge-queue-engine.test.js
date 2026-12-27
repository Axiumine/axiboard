// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The merge queue engine (src/main/merge-queue/git-mq-engine.ts): the command each operation runs, what it makes of
// the answers recorded in test/fixtures/merge-queue, and the errors it gives.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const { createGitMqEngine } = require('../src/main/merge-queue/git-mq-engine');
const { QueueError, queueUnsupportedReason } = require('../src/main/merge-queue/engine');

const text = (name) => fs.readFileSync(path.join(__dirname, 'fixtures', 'merge-queue', name), 'utf8');
const ok = (name) => ({ stdout: text(name), stderr: '', code: 0 });
const json = (value, code = 0) => ({ stdout: JSON.stringify(value), stderr: '', code });
const exit1 = (name) => ({ stdout: text(name), stderr: '', code: 1 });
const stderr = (said) => ({ stdout: '', stderr: `error: ${said}\n`, code: 1 });

/** What git says in a clean worktree at commit `abc`; a test changes what it needs. */
const GIT = { diff: '', status: '', 'rev-parse --path-format=absolute --git-common-dir': { code: 1 }, 'rev-parse --verify HEAD': 'abc\n', 'rev-parse --verify refs/remotes/origin/main': 'def\n', 'rev-parse --verify refs/heads/main': 'def\n', 'rev-list': '0\n', fetch: '', merge: '' };

/** An engine over answers given by command: `doctor` says the queue is set up unless the test says otherwise. */
function engineOf(answers, { platform = 'linux', gitSays = {} } = {}) {
  const asked = [];
  const gitAsked = [];
  const run = async (args, request) => {
    asked.push({ args, ...request });
    const answer = answers[args[0]] ?? { doctor: ok('doctor.json'), status: json({}) }[args[0]];
    assert.ok(answer, `no answer for ${args[0]}`);
    return answer;
  };
  const git = async (args, folder) => {
    gitAsked.push(args.join(' '));
    assert.equal(folder, '/repo');
    const table = args[0] in gitSays ? gitSays : { ...GIT, ...gitSays };
    const said = table[args.join(' ')] ?? table[args[0]];
    assert.notEqual(said, undefined, `no answer for git ${args.join(' ')}`);
    return typeof said === 'string' ? { code: 0, stdout: said, stderr: '' } : { stdout: '', stderr: '', ...said };
  };
  const commands = () => asked.map(({ args }) => args.slice(0, -1).join(' ')).filter((command) => command !== 'doctor');
  return { engine: createGitMqEngine({ run, git, platform }), asked, commands, gitAsked };
}
const WHO = { session: 'axiboard://session/s1', owner: 'me' };
const fixture = (name) => JSON.parse(text(name));

const fails =
  (code, extra = {}) =>
  (error) => {
    assert.ok(error instanceof QueueError, String(error));
    assert.equal(error.code, code, error.message);
    assert.doesNotMatch(error.message, /git mq/);
    for (const [name, value] of Object.entries(extra)) assert.deepEqual(error[name], value);
    return true;
  };

test('status, pause, resume and failures', async () => {
  const { engine, asked, commands } = engineOf({ status: ok('status.json'), pause: ok('pause.json'), resume: ok('resume.json'), failures: ok('failures.json') });
  assert.equal((await engine.status('/repo')).entries.length, 4);
  assert.deepEqual(await engine.pause('/repo'), { paused: true });
  assert.deepEqual(await engine.resume('/repo'), { paused: false });
  assert.equal((await engine.failures('/repo'))[0].gate, 'verify');
  await engine.failures('/repo', { entryId: 'a', all: true });
  assert.deepEqual(commands(), ['status', 'pause', 'resume', 'failures', 'failures --id a --all']);
  assert.deepEqual(asked[0], { args: ['status', '--json'], cwd: '/repo', timeoutMs: 60000 });
});

test('one failure card comes as a card, not a list', async () => {
  const { engine } = engineOf({ failures: json(fixture('failures.json')[0]) });
  assert.equal((await engine.failures('/repo', { entryId: 'x' })).length, 1);
});

test('submit says who sends the commit, and reports the overlaps', async () => {
  const { engine, commands, gitAsked } = engineOf({ submit: ok('submit-overlap.json') });
  assert.deepEqual(
    (await engine.submit('/repo', WHO)).overlaps.map((row) => row.files),
    [['a.txt']],
  );
  await engine.submit('/repo', { ...WHO, replaces: 'old', priority: 'high', after: ['a', 'b'] });
  const who = 'submit --session axiboard://session/s1 --owner me';
  assert.deepEqual(commands(), ['status', who, 'status', `${who} --replaces old --priority high --after a --after b`, 'status']);
  assert.deepEqual(gitAsked.slice(0, 2), ['status --porcelain -z --no-renames', 'rev-parse --verify HEAD']);
});

test('submit is refused without a session or an owner', async () => {
  const { engine, commands } = engineOf({});
  await assert.rejects(engine.submit('/repo', { session: '', owner: 'me' }), fails('refused'));
  await assert.rejects(engine.submit('/repo', { session: 's', owner: '' }), fails('refused'));
  assert.ok(!commands().some((command) => command.startsWith('submit')));
});

test('unsaved files are named, and nothing is sent', async () => {
  const dirty = engineOf({}, { gitSays: { status: ' M src/a.js\0?? new file.txt\0' } });
  await assert.rejects(dirty.engine.submit('/repo', WHO), fails('dirty', { files: ['src/a.js', 'new file.txt'] }));
  await assert.rejects(dirty.engine.sync('/repo'), fails('dirty', { files: ['src/a.js', 'new file.txt'] }));
  assert.deepEqual(dirty.commands(), []);
  for (const state of ['DD', 'AU', 'UD', 'UA', 'DU', 'AA', 'UU']) {
    const merging = engineOf({}, { gitSays: { status: `M  staged\0${state} both\0` } });
    await assert.rejects(merging.engine.submit('/repo', WHO), fails('conflict', { files: ['both'] }), state);
  }
});

test('a commit that has landed is not sent again', async () => {
  const landed = fixture('status.json').items[0];
  const { engine, commands } = engineOf({ status: ok('status.json') }, { gitSays: { 'rev-parse --verify HEAD': `${landed.sha}\n` } });
  await assert.rejects(engine.submit('/repo', WHO), fails('refused'));
  assert.deepEqual(commands(), ['status']);
});

test('a commit that conflicts is refused with the files', async () => {
  const { engine } = engineOf({ submit: exit1('submit-preflight.json') });
  await assert.rejects(engine.submit('/repo', WHO), fails('preflight-conflict', { files: ['a.txt'] }));
});

test("nothing that can land starts without the queue's configuration", async () => {
  const { engine, commands } = engineOf({ doctor: ok('doctor-unconfigured.json') });
  await assert.rejects(engine.submit('/repo', WHO), fails('not-configured'));
  await assert.rejects(engine.drain('/repo'), fails('not-configured'));
  await assert.rejects(engine.retry('/repo', 'a'), fails('not-configured'));
  assert.deepEqual(commands(), []);
});

test("claim: the failure, none to claim, or somebody else's", async () => {
  const taken = engineOf({ claim: ok('claim.json') });
  const claim = await taken.engine.claim('/repo', { owner: 'fixer', entryId: 'bad', session: 'axiboard://session/s2', ttlSeconds: 60 });
  assert.equal(claim.card.name, 'work-bad');
  assert.equal(claim.entryId, claim.card.entryId);
  assert.ok(claim.expiresAt > 0);
  assert.deepEqual(taken.commands(), ['claim bad --owner fixer --session axiboard://session/s2 --ttl 60']);
  const none = engineOf({ claim: exit1('claim-none.json') });
  assert.equal(await none.engine.claim('/repo', { owner: 'fixer' }), null);
  assert.deepEqual(none.commands(), ['claim --next --owner fixer']);
  await assert.rejects(engineOf({ claim: exit1('claim-busy.json') }).engine.claim('/repo', { owner: 'x', entryId: 'bad' }), fails('claimed', { message: 'This failure is with fixer.' }));
  const own = engineOf({ claim: json({ status: 'owned_by_submitter', lease: null }, 1) });
  await assert.rejects(own.engine.claim('/repo', { owner: 'x' }), fails('claimed', { message: 'This failure is with whoever submitted it.' }));
  await assert.rejects(engineOf({ claim: json({ status: 'claimed' }) }).engine.claim('/repo', { owner: 'x' }), fails('failed'));
});

test('cancel and retry', async () => {
  const { engine, commands } = engineOf({ cancel: ok('cancel.json'), retry: ok('retry.json'), status: ok('status.json') });
  const cancelled = await engine.cancel('/repo', 'work-bad');
  assert.equal(cancelled.entry.reason, 'cancelled');
  assert.deepEqual(cancelled.cancelledToo, []);
  const [landed, , , rejected] = fixture('status.json').items.map((item) => item.id);
  assert.equal((await engine.retry('/repo', rejected)).state, 'queued');
  assert.equal((await engine.retry('/repo', 'not-listed')).state, 'queued');
  await assert.rejects(engine.retry('/repo', landed), fails('refused'));
  assert.deepEqual(commands(), ['cancel work-bad', 'status', `retry ${rejected}`, 'status', 'retry not-listed', 'status']);
});

test('a name that reads as an option is refused before anything runs', async () => {
  const { engine, commands } = engineOf({});
  await assert.rejects(engine.cancel('/repo', '--local-only'), fails('refused'));
  await assert.rejects(engine.retry('/repo', ''), fails('refused'));
  await assert.rejects(engine.submit('/repo', { ...WHO, after: ['-x'] }), fails('refused'));
  assert.deepEqual(
    commands().filter((command) => command !== 'status'),
    [],
  );
});

test('sync merges the target branch of the remote into the worktree', async () => {
  const behind = engineOf({}, { gitSays: { 'rev-list': '4\n' } });
  assert.deepEqual(await behind.engine.sync('/repo'), { targetBranch: 'main', targetCommit: 'def', headCommit: 'abc', behindBefore: 4 });
  assert.deepEqual(behind.gitAsked, [
    'status --porcelain -z --no-renames',
    'fetch --quiet -- origin +refs/heads/main:refs/remotes/origin/main',
    'rev-list --count HEAD..refs/remotes/origin/main',
    'diff --name-only --no-renames --diff-filter=A -z HEAD...refs/remotes/origin/main',
    'merge --no-edit --ff --no-overwrite-ignore refs/remotes/origin/main',
    'rev-parse --verify refs/remotes/origin/main',
    'rev-parse --verify HEAD',
  ]);
  const level = engineOf({});
  assert.equal((await level.engine.sync('/repo')).behindBefore, 0);
  assert.ok(!level.gitAsked.some((command) => command.startsWith('merge')));
});

test('sync of a repository without a remote merges its own target branch', async () => {
  const { engine, gitAsked } = engineOf({ doctor: json({ target_branch: 'main' }) }, { gitSays: { 'rev-list': '1\n' } });
  await engine.sync('/repo');
  assert.ok(gitAsked.includes('merge --no-edit --ff --no-overwrite-ignore refs/heads/main'));
  assert.ok(!gitAsked.some((command) => command.startsWith('fetch')));
});

test('a merge that conflicts is left to be solved, with its files', async () => {
  let merged = false;
  const gitSays = {
    'rev-list': '1\n',
    get status() {
      return merged ? 'UU a.txt\0M  b.txt\0' : '';
    },
    get merge() {
      merged = true;
      return { code: 1 };
    },
  };
  const { engine, gitAsked } = engineOf({}, { gitSays: Object.defineProperties({}, Object.getOwnPropertyDescriptors(gitSays)) });
  await assert.rejects(engine.sync('/repo'), fails('conflict', { files: ['a.txt'] }));
  assert.ok(!gitAsked.includes('merge --abort'));
});

test('a git command that fails says why', async () => {
  const no = { code: 1, stderr: 'fatal: no such remote\n' };
  await assert.rejects(engineOf({}, { gitSays: { fetch: no } }).engine.sync('/repo'), fails('failed', { message: 'git fetch failed: fatal: no such remote' }));
  const merge = { gitSays: { 'rev-list': '1\n', merge: no } };
  await assert.rejects(engineOf({}, merge).engine.sync('/repo'), fails('failed', { message: 'git merge failed: fatal: no such remote' }));
  await assert.rejects(engineOf({ doctor: json({}) }).engine.sync('/repo'), fails('failed'));
});

test('drain', async () => {
  const { engine, asked, commands } = engineOf({ drain: ok('drain.json') });
  assert.equal((await engine.drain('/repo')).batch, 1);
  const { signal } = new AbortController();
  await engine.drain('/repo', { push: true, signal, timeoutMs: 5000 });
  assert.deepEqual(commands(), ['drain --once', 'drain --once --push']);
  const drains = asked.filter(({ args }) => args[0] === 'drain');
  assert.equal(drains[0].timeoutMs, 7200000);
  assert.equal(drains[1].timeoutMs, 5000);
  assert.equal(drains[1].signal, signal);
});

test("the events are the file in the repository's git folder", async (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ax-mq-events-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  fs.mkdirSync(path.join(dir, 'mq'));
  fs.writeFileSync(path.join(dir, 'mq', 'events.jsonl'), text('events.jsonl'));
  assert.ok((await engineOf({ doctor: json({ common_dir: dir }) }).engine.events('/repo')).length > 10);
  assert.deepEqual(await engineOf({ doctor: json({}) }).engine.events('/repo'), []);
});

test('what the program says when it refuses becomes a code', async () => {
  const said = {
    'not inside a git repository: git rev-parse failed': 'not-a-repo',
    'invalid .mq.toml in trusted target commit abc: TOML parse error': 'invalid-config',
    'invalid TOML in /repo/.mq.toml': 'invalid-config',
    'another git-mq drain process holds the lock': 'busy',
    "fatal: Unable to create '/repo/.git/index.lock': File exists.": 'busy',
    'working tree has uncommitted changes (commit first or pass --allow-dirty)': 'dirty',
    "item 'a' not found": 'not-found',
    "item 'a' already landed": 'refused',
    "item 'a' is currently testing in an active batch": 'refused',
    "item 'a' was cancelled; submit a new item instead of retrying": 'refused',
    "item 'a' is not an owned quarantined failure": 'refused',
  };
  for (const [words, code] of Object.entries(said)) await assert.rejects(engineOf({ status: stderr(words) }).engine.status('/repo'), fails(code), words);
  await assert.rejects(engineOf({ status: stderr('git mq broke') }).engine.status('/repo'), fails('failed', { message: 'the queue broke' }));
  await assert.rejects(engineOf({ status: { stdout: '', stderr: '', code: 2 } }).engine.status('/repo'), fails('failed', { message: 'The merge queue stopped with exit code 2.' }));
  await assert.rejects(engineOf({ status: { stdout: 'no JSON', stderr: '', code: 0 } }).engine.status('/repo'), fails('failed'));
  await assert.rejects(engineOf({ cancel: json({}) }).engine.cancel('/repo', 'a'), fails('failed'));
});

test('a system with no merge queue: every operation says so, and nothing runs', async () => {
  assert.equal(queueUnsupportedReason('darwin'), null);
  assert.equal(queueUnsupportedReason('linux'), null);
  assert.equal(queueUnsupportedReason('win32'), null);
  assert.match(queueUnsupportedReason('freebsd'), /not available on this system/);
  const { engine, asked, gitAsked } = engineOf({}, { platform: 'freebsd' });
  const operations = Object.keys(engine).filter((name) => name !== 'watched');
  for (const name of operations) await assert.rejects(engine[name]('/repo', 'a'), fails('unsupported'), name);
  assert.equal(operations.length, 11);
  assert.deepEqual(engine.watched, ['mq/state.json', 'mq/events.jsonl', 'mq/paused']);
  assert.deepEqual([asked, gitAsked], [[], []]);
});

test('an .mq.toml that is not committed is read in the main folder, and handed to the drain', async (t) => {
  const main = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'ax-mq-main-')));
  t.after(() => fs.rmSync(main, { recursive: true, force: true }));
  const commonDir = path.join(main, '.git');
  const asked = [];
  const run = async (args, request) => {
    asked.push({ args, cwd: request.cwd });
    if (args[0] === 'drain') return ok('drain.json');
    return json({ common_dir: commonDir, target_branch: request.cwd === main ? 'merge-queue' : 'main' });
  };
  const engine = createGitMqEngine({ run, platform: 'linux' });
  await assert.rejects(engine.drain('/repo'), fails('not-configured'));
  fs.writeFileSync(path.join(main, '.mq.toml'), '');
  await engine.drain('/repo');
  assert.deepEqual(asked.at(-1).args, ['drain', '--once', '--config', path.join(main, '.mq.toml'), '--json']);
  await engine.drain(main);
  assert.ok(asked.some(({ args, cwd }) => args[0] === 'doctor' && cwd === main));
});
