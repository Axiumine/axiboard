// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What the engine looks at after a build of the OpenCode builder, and the whole way of such a job through the engine: the
// session saved as it starts, resumed after a restart, and forgotten when the job ends.
const srcPaths = require('../testing/paths');
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { createRig } = require('../testing/factory-engine-rig');

const { gitFingerprint, remoteTouched } = require(srcPaths.file('factory/builder-guard'));

const write = (file, text) => {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, text);
};

/** A linked worktree as git lays it out, in a temporary folder. */
function tree() {
  const root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'oc-guard-')));
  const common = path.join(root, 'repo', '.git');
  const own = path.join(common, 'worktrees', 'wt');
  const worktree = path.join(root, 'wt');
  write(path.join(worktree, '.git'), `gitdir: ${own}\n`);
  write(path.join(own, 'commondir'), '../..\n');
  write(path.join(common, 'config'), '[core]\n\tbare = false\n');
  return { worktree, common, own };
}

test('the fingerprint changes with the config, the hooks, the attributes and the .git file; not with what the engine writes itself', () => {
  const { worktree, common, own } = tree();
  const before = gitFingerprint(worktree);
  fs.appendFileSync(path.join(common, 'config'), '[branch "job/1"]\n\tremote = origin\n[submodule "lib"]\n\turl = ../lib\n\tactive = true\n');
  assert.equal(gitFingerprint(worktree), before);
  const changes = [
    () => fs.appendFileSync(path.join(common, 'config'), '[core]\n\tfsmonitor = ./x\n'),
    () => fs.appendFileSync(path.join(common, 'config'), '[submodule "lib"]\n\tupdate = !x\n'),
    () => write(path.join(common, 'hooks', 'pre-push'), 'x'),
    () => write(path.join(common, 'hooks', 'post-commit'), 'y'),
    () => write(path.join(own, 'config.worktree'), '[core]\n'),
    () => write(path.join(common, 'info', 'attributes'), '* filter=x\n'),
    () => fs.writeFileSync(path.join(worktree, '.git'), 'gitdir: /elsewhere\n'),
  ];
  let last = before;
  for (const change of changes) {
    change();
    const now = gitFingerprint(worktree);
    assert.notEqual(now, last, change.toString());
    last = now;
  }
  assert.equal(gitFingerprint('/no/such/worktree'), gitFingerprint('/no/such/worktree'));
});

const WATCHED = { repoDir: '/repo', worktree: '/wt', branch: 'job/1', others: ['job/2'], baseBranch: 'main', baseRef: 'origin/main' };
const gitOf = (after, { merged = [], fails = false } = {}) => ({
  remoteRefs: async () => after,
  fetch: async () => { if (fails) throw new Error('offline'); },
  isAncestor: async (_dir, oid) => merged.includes(oid),
});

test('the job branch may not change on the remote, and no branch or tag may vanish unexplained', async () => {
  const before = { 'refs/heads/main': 'm', 'refs/heads/job/1': 'a', 'refs/heads/job/2': 'b', 'refs/heads/feature': 'f', 'refs/tags/v1': 't' };
  assert.equal(await remoteTouched(gitOf({ ...before, 'refs/heads/main': 'n' }), WATCHED, before), false);
  assert.equal(await remoteTouched(gitOf({ ...before, 'refs/heads/job/1': 'z' }), WATCHED, before), true);
  const without = (...refs) => Object.fromEntries(Object.entries(before).filter(([ref]) => !refs.includes(ref)));
  assert.equal(await remoteTouched(gitOf(without('refs/heads/job/1')), WATCHED, before), true);
  assert.equal(await remoteTouched(gitOf(without('refs/heads/job/2')), WATCHED, before), false);
  assert.equal(await remoteTouched(gitOf(without('refs/heads/feature'), { merged: ['f'] }), WATCHED, before), false);
  assert.equal(await remoteTouched(gitOf(without('refs/tags/v1')), WATCHED, before), true);
  assert.equal(await remoteTouched(gitOf(without('refs/heads/feature'), { fails: true }), WATCHED, before), true);
  assert.equal(await remoteTouched(gitOf({ 'refs/heads/main': 'm' }), WATCHED, { 'refs/heads/main': 'm' }), false);
});

const OPENCODE = { opencodeOffered: true, providers: { build: 'opencode' }, providerModels: { build: 'openrouter/a/b' }, providerConsents: { opencode: '2026-12-18T10:00:00.000Z' } };
const READY = { outcome: { stage: 'build', status: 'READY' }, output: { status: 'READY' }, costUsd: 1 };

test('an OpenCode build saves its session as it starts, is resumed by a later round, and keeps who built it', async () => {
  const h = createRig();
  h.enable(OPENCODE);
  const inputs = [];
  h.deps.stages.impl.build = async (job, input, hook) => {
    inputs.push(input);
    if (inputs.length === 1) {
      hook.onSession('ses_one');
      assert.equal(h.get('001-job').builderSessionId, 'ses_one');
    }
    return { ...READY, sessionId: 'ses_one' };
  };
  let reviews = 0;
  h.deps.stages.impl.review = async () => {
    reviews += 1;
    const changes = reviews === 1 ? ['code'] : [];
    return { outcome: { stage: 'review', changes }, outputs: { code: { verdict: changes.length > 0 ? 'CHANGES' : 'PASS' } }, costUsd: 0 };
  };
  h.job({ stage: 'build', round: 1, roundLimit: 3, worktree: '/wt/job', branch: 'job/001-job' });
  await h.settle();
  const agent = { provider: 'opencode', model: 'openrouter/a/b' };
  assert.deepEqual(inputs, [{ resume: false, agent }, { sessionId: 'ses_one', resume: true, agent }]);
  assert.equal(h.get('001-job').builderProvider, 'opencode');
  h.cleanup();
});

/** A build during which `meanwhile` happens; the job as the engine left it. */
async function buildWith(settings, meanwhile) {
  const h = createRig();
  h.enable(settings);
  const { worktree, common } = tree();
  const refs = { 'refs/heads/main': 'm', 'refs/heads/job/001-job': 'a' };
  h.deps.gitOps.remoteRefs = async () => ({ ...refs });
  h.deps.stages.impl.build = async () => {
    meanwhile({ refs, common });
    return { ...READY, sessionId: 's' };
  };
  h.job({ stage: 'build', round: 1, roundLimit: 3, worktree, branch: 'job/001-job' });
  await h.settle();
  const job = h.get('001-job');
  h.cleanup();
  return job;
}

test('a config or a remote branch touched during an OpenCode build stops the job for a person; on Claude Code nothing changes', async () => {
  const hooked = ({ common }) => write(path.join(common, 'hooks', 'pre-push'), 'x');
  const moved = ({ refs }) => { refs['refs/heads/job/001-job'] = 'z'; };
  const config = await buildWith(OPENCODE, hooked);
  assert.deepEqual([config.stage, config.humanReason], ['needs-human', 'safety']);
  assert.match(config.question, /git config or the hooks/);
  const remote = await buildWith(OPENCODE, moved);
  assert.match(remote.question, /the job branch changed/);
  assert.equal((await buildWith(OPENCODE, () => {})).stage, 'pr-ready');
  assert.equal((await buildWith({}, (world) => { hooked(world); moved(world); })).stage, 'pr-ready');
});
