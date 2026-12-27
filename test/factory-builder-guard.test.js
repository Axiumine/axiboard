// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What the engine looks at after a build of the OpenCode builder, and the whole way of such a job through the engine: the
// session saved as it starts, resumed after a restart, and forgotten when the job ends.
const srcPaths = require('../testing/paths');
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const { execFileSync } = require('node:child_process');
const os = require('node:os');
const path = require('node:path');
const { createRig } = require('../testing/factory-engine-rig');

const { configChanged, gitFingerprint, remoteTouched } = require(srcPaths.file('factory/builder-guard'));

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

/** Whether the fingerprint of a fresh worktree changes when `change` is made to it. */
function noticed(change, prepare = () => {}) {
  const world = tree();
  prepare(world);
  const before = gitFingerprint(world.worktree);
  change(world);
  return gitFingerprint(world.worktree) !== before;
}

const addConfig =
  (text) =>
  ({ common }) =>
    fs.appendFileSync(path.join(common, 'config'), text);

test('a header on the line of a branch or submodule header hides nothing', () => {
  for (const text of ['[branch "z"] [core] hooksPath = /tmp/evil\n', '[branch "z"] [core]\n\tfsmonitor = /tmp/evil.sh\n', '[submodule "z"] [core] fsmonitor = /tmp/evil.sh\n', '[branch "z"]\n\tremote = origin\n\t[core] hooksPath = /tmp/evil\n', '[branch "z"]\n\tfsmonitor = /tmp/evil.sh\n'])
    assert.ok(noticed(addConfig(text)), text);
  // A value that goes on to the next line takes a header for a part of it.
  assert.ok(noticed(addConfig('[branch "z"]\n\tremote = x\n'), addConfig('[core]\n\tpager = a \\\n')));
  assert.ok(!noticed(addConfig('[branch "a \\"b\\""]\r\n\tremote = origin\n\tmerge = refs/heads/x\n\tgh-merge-base = main\n\tvscode-merge-base = origin/main\n')));
});

test('the hooks of core.hooksPath are part of it: in the worktree, in the home folder, in the global config', () => {
  const hooks = (value) => addConfig(`[core]\n\thooksPath = ${value}\n`);
  const writes =
    (...parts) =>
    ({ worktree }) =>
      write(path.join(worktree, ...parts), 'x');
  assert.ok(noticed(writes('.githooks', 'pre-push'), hooks('.githooks')));
  assert.ok(!noticed(writes('pre-push'), hooks('')), 'an empty value names no folder');
  assert.ok(noticed(writes('.git hooks#1', 'pre-push'), hooks('".git hooks#1" # why')));
  assert.ok(noticed(writes('.husky', '_', 'pre-push'), hooks('.husky/_')));
  assert.ok(noticed(writes('.husky', 'pre-push'), hooks('.husky/_')), 'what husky runs from there');
  const elsewhere = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'oc-hooks-')));
  const saved = { HOME: process.env.HOME, GIT_CONFIG_GLOBAL: process.env.GIT_CONFIG_GLOBAL, XDG_CONFIG_HOME: process.env.XDG_CONFIG_HOME };
  try {
    process.env.HOME = elsewhere;
    delete process.env.GIT_CONFIG_GLOBAL;
    delete process.env.XDG_CONFIG_HOME;
    assert.ok(noticed(() => write(path.join(elsewhere, 'mine', 'pre-push'), '1'), hooks('~/mine')));
    assert.ok(noticed(() => write(path.join(elsewhere, '.gitconfig'), '[core]\n\thooksPath = /tmp/h\n')));
    assert.ok(noticed(() => write(path.join(elsewhere, '.config', 'git', 'config'), '[core] hooksPath = /tmp/h\n')));
    process.env.XDG_CONFIG_HOME = path.join(elsewhere, 'xdg');
    assert.ok(noticed(() => write(path.join(elsewhere, 'xdg', 'git', 'config'), '[Core]\n\tHooksPath = /tmp/h\n')));
    process.env.GIT_CONFIG_GLOBAL = path.join(elsewhere, 'global');
    assert.ok(noticed(() => write(path.join(elsewhere, 'global'), '[core]\n\thooksPath = /tmp/h\n')));
  } finally {
    for (const [name, value] of Object.entries(saved)) {
      if (value === undefined) delete process.env[name];
      else process.env[name] = value;
    }
  }
});

test('a pipe, a device or a huge file among the hooks is noticed and never read to its end', { skip: process.platform === 'win32' }, () => {
  const hook = (common) => path.join(common, 'hooks', 'x');
  const prepare = ({ common }) => fs.mkdirSync(path.join(common, 'hooks'));
  assert.ok(noticed(({ common }) => execFileSync('/usr/bin/mkfifo', [hook(common)]), prepare));
  assert.ok(noticed(({ common }) => fs.symlinkSync('/dev/zero', hook(common)), prepare));
  assert.ok(noticed(({ common }) => fs.mkdirSync(hook(common)), prepare));
  assert.ok(noticed(({ common }) => fs.writeFileSync(hook(common), Buffer.alloc(3 * 1024 * 1024)), prepare));
  const linked = ({ common }) => {
    prepare({ common });
    write(path.join(common, 'a'), 'x');
    write(path.join(common, 'b'), 'x');
    fs.symlinkSync('../a', hook(common));
  };
  assert.ok(
    noticed(({ common }) => {
      fs.rmSync(hook(common));
      fs.symlinkSync('../b', hook(common));
    }, linked),
    'a link that points elsewhere',
  );
});

test('the config changed since a build began, for a job that has one noted', () => {
  const { worktree, common } = tree();
  const job = { worktree, builderBaseline: { config: gitFingerprint(worktree) } };
  assert.equal(configChanged(job), false);
  fs.appendFileSync(path.join(common, 'config'), '[core]\n');
  assert.equal(configChanged(job), true);
  assert.equal(configChanged({ worktree }), false);
  assert.equal(configChanged({ builderBaseline: job.builderBaseline }), false);
});

const WATCHED = { repoDir: '/repo', worktree: '/wt', branch: 'job/1', others: ['job/2'], baseBranch: 'main', baseRef: 'origin/main' };
const gitOf = (after, { merged = [], fails = false } = {}) => ({
  remoteRefs: async () => after,
  fetch: async () => {
    if (fails) throw new Error('offline');
  },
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

test('a branch whose pull request GitHub merged as one new commit may go; a tag may not, nor when GitHub does not answer', async () => {
  const before = { 'refs/heads/feature': 'f', 'refs/tags/v1': 't' };
  const asked = [];
  const watched = (answer) => ({
    ...WATCHED,
    mergedPr: async (branch, oid) => {
      asked.push([branch, oid]);
      return answer();
    },
  });
  const after = gitOf({ 'refs/tags/v1': 't' });
  assert.equal(
    await remoteTouched(
      after,
      watched(() => true),
      before,
    ),
    false,
  );
  assert.deepEqual(asked, [['feature', 'f']]);
  assert.equal(
    await remoteTouched(
      after,
      watched(() => false),
      before,
    ),
    true,
  );
  assert.equal(
    await remoteTouched(
      after,
      watched(() => {
        throw new Error('offline');
      }),
      before,
    ),
    true,
  );
  assert.equal(
    await remoteTouched(
      gitOf({ 'refs/heads/feature': 'f' }),
      watched(() => true),
      before,
    ),
    true,
  );
});

const OPENCODE = { opencodeOffered: true, providers: { build: 'opencode' }, providerModels: { build: 'openrouter/a/b' }, providerConsents: { opencode: '2026-12-18T10:00:00.000Z', opencodeBuilder: '2026-12-18T10:00:00.000Z' } };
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
  assert.deepEqual(inputs, [
    { resume: false, agent },
    { sessionId: 'ses_one', resume: true, agent },
  ]);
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
  const moved = ({ refs }) => {
    refs['refs/heads/job/001-job'] = 'z';
  };
  const config = await buildWith(OPENCODE, hooked);
  assert.deepEqual([config.stage, config.humanReason], ['needs-human', 'safety']);
  assert.match(config.question, /git config or the hooks/);
  const remote = await buildWith(OPENCODE, moved);
  assert.match(remote.question, /the job branch changed/);
  assert.equal((await buildWith(OPENCODE, () => {})).stage, 'pr-ready');
  assert.equal(
    (
      await buildWith({}, (world) => {
        hooked(world);
        moved(world);
      })
    ).stage,
    'pr-ready',
  );
});

/** A rig with an OpenCode builder in a worktree of its own, and the job ready to build. */
function ready(patch = {}) {
  const h = createRig();
  h.enable(OPENCODE);
  const world = tree();
  const refs = { 'refs/heads/main': 'm', 'refs/heads/job/001-job': 'a' };
  h.deps.gitOps.remoteRefs = async () => ({ ...refs });
  const builds = [];
  h.deps.stages.impl.build = async () => {
    builds.push(1);
    return { ...READY, sessionId: 's' };
  };
  const start = () => h.job({ stage: 'build', round: 1, roundLimit: 3, worktree: world.worktree, branch: 'job/001-job', ...patch });
  const plant = () => write(path.join(world.common, 'hooks', 'pre-push'), 'x');
  return { h, ...world, refs, builds, start, plant };
}

test('a build stopped by a person after it changed the hooks still asks for one, and does not build over it', async () => {
  const { h, start, plant } = ready();
  h.deps.stages.impl.build = async () => {
    plant();
    await h.engine.act('p1', '001-job', { op: 'stop' });
    throw new Error('Cancelled.');
  };
  start();
  await h.settle();
  const job = h.get('001-job');
  assert.deepEqual([job.stage, job.humanReason], ['needs-human', 'safety']);
  assert.match(job.question, /git config or the hooks/);
  assert.equal(job.builderBaseline.reported, true);
  h.cleanup();
});

test('what a build that was never checked changed is noticed when the app starts again, before anything runs', async () => {
  const world = ready();
  const config = gitFingerprint(world.worktree);
  world.plant();
  world.h.job({ stage: 'build', round: 1, roundLimit: 3, worktree: world.worktree, branch: 'job/001-job', builderBaseline: { config, branch: 'a' } });
  await world.h.settle();
  let job = world.h.get('001-job');
  assert.deepEqual([job.stage, job.humanReason, world.builds.length], ['needs-human', 'safety', 0]);
  assert.match(job.question, /git config or the hooks/);
  assert.equal(world.h.names('openMerge').length, 0);
  // The person read it and tells the builder to go on: that is what they accept.
  await world.h.engine.act('p1', '001-job', { op: 'feedback', text: 'go on' });
  await world.h.settle();
  job = world.h.get('001-job');
  assert.deepEqual([job.stage, job.builderBaseline, world.builds.length], ['pr-ready', undefined, 1]);
  world.h.cleanup();
});

test('the job branch moved on the remote while the app was closed stops the job too; an untouched one builds', async () => {
  for (const [branch, stage, gone] of [
    ['old', 'needs-human'],
    [null, 'needs-human'],
    ['a', 'pr-ready'],
    [null, 'pr-ready', 'gone'],
  ]) {
    const world = ready();
    if (gone) delete world.refs['refs/heads/job/001-job'];
    world.h.job({ stage: 'build', round: 1, roundLimit: 3, worktree: world.worktree, branch: 'job/001-job', builderBaseline: { config: gitFingerprint(world.worktree), branch } });
    await world.h.settle();
    assert.equal(world.h.get('001-job').stage, stage, String(branch));
    world.h.cleanup();
  }
});

test('while a build runs the job says how the repository was; a build that failed and changed nothing leaves no note', async () => {
  const world = ready();
  let during;
  world.h.deps.stages.impl.build = async () => {
    during = world.h.get('001-job').builderBaseline;
    throw new Error('boom');
  };
  world.start();
  await world.h.settle();
  assert.deepEqual(during, { config: gitFingerprint(world.worktree), branch: 'a' });
  assert.equal(world.h.get('001-job').builderBaseline, undefined);
  world.h.cleanup();
});

test('a job rejected over a changed config keeps its worktree: removing it would run what the config names', async () => {
  const world = ready();
  world.h.deps.stages.impl.build = async () => {
    world.plant();
    return { ...READY, sessionId: 's' };
  };
  world.start();
  await world.h.settle();
  await world.h.engine.act('p1', '001-job', { op: 'reject', reason: 'no' });
  await world.h.settle();
  assert.equal(world.h.get('001-job').stage, 'rejected');
  assert.equal(world.h.names('removeWorktree').length, 0);
  world.h.cleanup();
});

test('a note of an OpenCode build that was reported goes when another builder takes the job over', async () => {
  const world = ready();
  world.h.enable({ providers: {} });
  world.h.job({ stage: 'build', round: 1, roundLimit: 3, worktree: world.worktree, branch: 'job/001-job', builderBaseline: { config: 'old', reported: true } });
  await world.h.settle();
  assert.deepEqual([world.h.get('001-job').stage, world.h.get('001-job').builderBaseline], ['pr-ready', undefined]);
  world.h.cleanup();
});

test('a project with no remote notes the config alone', async () => {
  const world = ready();
  world.h.deps.repoOf = async () => null;
  let during;
  world.h.deps.stages.impl.build = async () => {
    during = world.h.get('001-job').builderBaseline;
    return { ...READY, sessionId: 's' };
  };
  world.start();
  await world.h.settle();
  assert.deepEqual(Object.keys(during), ['config']);
  world.h.cleanup();
  const again = ready();
  again.h.deps.repoOf = async () => null;
  again.h.job({ stage: 'build', round: 1, roundLimit: 3, worktree: again.worktree, branch: 'job/001-job', builderBaseline: { config: gitFingerprint(again.worktree) } });
  await again.h.settle();
  assert.equal(again.builds.length, 1);
  again.h.cleanup();
});

test('a hooks folder with very many files is read to a limit and by name after it', () => {
  const hooks = (common) => path.join(common, 'hooks');
  const fill = ({ common }) => {
    for (let at = 0; at < 210; at += 1) write(path.join(hooks(common), `h${String(at).padStart(3, '0')}`), 'x');
  };
  assert.ok(noticed(({ common }) => fs.writeFileSync(path.join(hooks(common), 'h000'), 'y'), fill));
  assert.ok(noticed(({ common }) => write(path.join(hooks(common), 'h999'), 'y'), fill));
  assert.ok(!noticed(({ common }) => fs.writeFileSync(path.join(hooks(common), 'h209'), 'y'), fill));
});
