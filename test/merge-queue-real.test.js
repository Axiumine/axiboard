// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The merge queue engine with the real git-mq, only when asked:
//   AXIBOARD_TEST_GIT_MQ=1 node testing/run-node-tests.mjs test/merge-queue-real.test.js
// It uses the git-mq found on this computer, on a throwaway repository with a local bare remote and a HOME of its own,
// and checks that what the engine reads from it is still there.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { execFileSync } = require('node:child_process');

const { createGitMqEngine } = require('../src/main/merge-queue/git-mq-engine');
const { createRunner, locateGitMq } = require('../src/main/merge-queue/git-mq-program');

const asked = process.env.AXIBOARD_TEST_GIT_MQ === '1';
const found = asked ? locateGitMq() : null;
let skip = false;
if (!asked) skip = 'set AXIBOARD_TEST_GIT_MQ=1 to run against the real git-mq';
else if (!found) skip = 'no git-mq on this computer';

const CONFIG = '[queue]\nauto_drain = false\ncoalesce_secs = 0\nstrategy = "merge"\n\n[[gates]]\nname = "verify"\nrun = "sh check.sh"\n\n[worktrees]\npool_size = 0\n';
const CHECK = 'if [ -f SLOW ]; then sleep 29.37; fi\nif [ -f BREAK ]; then echo "not ok 1 - adds numbers"; exit 1; fi\n';

function repository(t) {
  const root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'ax-mq-real-')));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const home = path.join(root, 'home');
  const repo = path.join(root, 'repo');
  fs.mkdirSync(home);
  // The engine runs git itself too, with the environment of the process.
  const before = { ...process.env };
  t.after(() => {
    process.env = before;
  });
  Object.assign(process.env, { AXIBOARD_GIT_MQ: found, HOME: home, GIT_CONFIG_NOSYSTEM: '1', GIT_CONFIG_GLOBAL: path.join(home, '.gitconfig') });
  const env = { ...process.env };
  // eslint-disable-next-line sonarjs/no-os-command-from-path -- the git of the computer that runs the test
  const git = (cwd, ...args) => execFileSync('git', args, { cwd, env, stdio: 'pipe', encoding: 'utf8' }).trim();
  git(root, 'config', '--global', 'user.name', 'tester');
  git(root, 'config', '--global', 'user.email', 'tester@example.invalid');
  git(root, 'init', '-q', '--bare', '-b', 'main', 'origin.git');
  git(root, 'clone', '-q', 'origin.git', 'repo');
  const commit = (folder, file, content) => {
    fs.writeFileSync(path.join(folder, file), content);
    git(folder, 'add', '-A');
    git(folder, 'commit', '-qm', `feat: ${file}`);
  };
  commit(repo, 'check.sh', CHECK);
  git(repo, 'push', '-q', 'origin', 'HEAD:main');
  /** A session's own worktree, with a commit that writes `file`. */
  const work = (name, file, content = `${name}\n`) => {
    const folder = path.join(root, name);
    git(repo, 'worktree', 'add', '-q', '-b', `work/${name}`, folder, 'main');
    commit(folder, file, content);
    return folder;
  };
  return { repo, commit, git, work, engine: createGitMqEngine({ run: createRunner({ env, graceMs: 500 }) }) };
}

const by = (session) => ({ owner: 'agent', session: `axiboard://session/${session}` });

test('the whole round with the real program', { skip, timeout: 120000 }, async (t) => {
  const { engine, repo, commit, git, work } = repository(t);
  const early = work('early', 'early');
  await assert.rejects(engine.submit(early, by('s0')), { code: 'not-configured' });
  commit(repo, '.mq.toml', CONFIG);
  git(repo, 'push', '-q', 'origin', 'HEAD:main');

  const good = work('good', 'good');
  const bad = work('bad', 'BREAK');
  const first = await engine.submit(good, by('s1'));
  commit(good, 'more', 'more\n');
  const again = await engine.submit(good, by('s1'));
  const second = await engine.submit(bad, by('s2'));
  const waiting = (await engine.status(repo)).entries;
  assert.deepEqual(
    waiting.map((entry) => [entry.state, entry.submittedBy]),
    [
      ['queued', 'agent'],
      ['queued', 'agent'],
      ['queued', 'agent'],
    ],
  );
  assert.deepEqual(await engine.pause(repo), { paused: true });
  assert.equal((await engine.drain(repo)).paused, true);
  assert.deepEqual(await engine.resume(repo), { paused: false });
  const drained = await engine.drain(repo);
  assert.deepEqual([drained.landed, drained.rejected], [[first.id, again.id], [second.id]]);
  assert.ok(fs.existsSync(path.join(good, 'more')), 'the worktree stays');
  await assert.rejects(engine.submit(good, by('s1')), { code: 'refused' });

  const [card] = await engine.failures(repo);
  assert.deepEqual([card.entryId, card.reason, card.gate, card.exitCode, card.failedTest], [second.id, 'check-failed', 'verify', 1, 'adds numbers']);
  assert.equal(card.session, 'axiboard://session/s2');
  await assert.rejects(engine.retry(repo, first.id), { code: 'refused' });
  const claim = await engine.claim(repo, { owner: 'fixer', entryId: second.id });
  assert.equal(claim.card.entryId, second.id);
  await assert.rejects(engine.claim(repo, { owner: 'other', entryId: second.id }), { code: 'claimed' });
  assert.equal((await engine.retry(repo, second.id)).state, 'queued');
  assert.equal((await engine.cancel(repo, second.id)).entry.reason, 'cancelled');
  assert.equal(await engine.claim(repo, { owner: 'fixer' }), null);
  await assert.rejects(engine.cancel(repo, 'nothing'), { code: 'not-found' });

  fs.writeFileSync(path.join(good, 'unsaved'), 'x');
  await assert.rejects(engine.submit(good, by('s1')), { code: 'dirty', files: ['unsaved'] });
  const synced = await engine.sync(repo);
  assert.equal(synced.targetBranch, 'main');
  assert.ok(synced.behindBefore > 0);
  assert.equal(synced.headCommit, synced.targetCommit);
  assert.ok(fs.existsSync(path.join(repo, 'more')));
  const kinds = new Set((await engine.events(repo)).map((event) => event.kind));
  for (const kind of ['submitted', 'landed', 'rejected', 'claimed', 'retried', 'cancelled']) assert.ok(kinds.has(kind), kind);
});

test('a conflict is solved with a merge of the target and sent again', { skip, timeout: 120000 }, async (t) => {
  const { engine, repo, commit, git, work } = repository(t);
  commit(repo, '.mq.toml', CONFIG);
  commit(repo, 'a', 'a\n');
  git(repo, 'push', '-q', 'origin', 'HEAD:main');
  const left = work('left', 'a', 'left\n');
  const right = work('right', 'a', 'right\n');
  const late = work('late', 'a', 'late\n');
  await engine.submit(left, by('s1'));
  const { id, overlaps } = await engine.submit(right, by('s2'));
  assert.deepEqual(
    overlaps.map((row) => row.files),
    [['a']],
  );
  assert.deepEqual((await engine.drain(repo)).rejected, [id]);
  await assert.rejects(engine.submit(late, by('s3')), { code: 'preflight-conflict', files: ['a'] });

  await assert.rejects(engine.sync(right), { code: 'conflict', files: ['a'] });
  await assert.rejects(engine.submit(right, by('s2')), { code: 'conflict', files: ['a'] });
  commit(right, 'a', 'left and right\n');
  const sent = await engine.submit(right, { ...by('s2'), replaces: id });
  const drained = await engine.drain(repo);
  assert.deepEqual([drained.landed, drained.rejected], [[sent.id], []]);
  assert.deepEqual(await engine.failures(repo), []);
  git(repo, 'fetch', '-q');
  assert.equal(git(repo, 'show', 'origin/main:a'), 'left and right');
});

test('a drain that is stopped ends its check too', { skip, timeout: 120000 }, async (t) => {
  const { engine, repo, commit, git, work } = repository(t);
  commit(repo, '.mq.toml', CONFIG);
  git(repo, 'push', '-q', 'origin', 'HEAD:main');
  const { id } = await engine.submit(work('slow', 'SLOW'), by('s1'));
  const controller = new AbortController();
  const drain = assert.rejects(engine.drain(repo, { signal: controller.signal }), { code: 'stopped' });
  let batch = null;
  while (!batch) batch = (await engine.status(repo)).batch;
  assert.deepEqual(batch.entries, [id]);
  await assert.rejects(engine.drain(repo), { code: 'busy' });
  controller.abort();
  await drain;
  const orphans = execFileSync('/bin/ps', ['-A', '-o', 'command='], { encoding: 'utf8' })
    .split('\n')
    .filter((line) => line === 'sleep 29.37');
  assert.equal(orphans.length, 0);
});
