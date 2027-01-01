// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What must have passed before a change lands (src/main/agents/quality/landing.ts, with what store.ts keeps): a pass
// for that commit with nothing uncommitted, the user's own "Merge anyway", and every rule when git cannot tell.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { agent, qualityWorld, runGit, git, branchRepo, commit, ownGitConfig, head } = require('./helpers/agent-quality-world');
const paths = require('../testing/paths');

const landing = require(paths.file('src/main/agents/quality/landing.ts'));
const { createQualityTables, deleteQualityOfAgent, QUALITY_OF_PROJECT } = require(paths.file('src/main/agents/quality/schema.ts'));

ownGitConfig();

function world({ profiles, rules = [{ pattern: '', profileId: 'a' }] } = {}) {
  const base = qualityWorld(profiles);
  const repo = branchRepo();
  commit(repo.root, Object.fromEntries([['src/auth/é.ts', 'x\n']]));
  base.store.setRules('p1', rules);
  const deps = { store: base.store, git: runGit, profile: base.profile, now: base.now, newId: base.newId };
  const asked = () => ({ projectId: 'p1', folder: repo.root, commit: head(repo.root) });
  const verdict = (value, more = {}) => base.store.addReview({ id: base.newId(), projectId: 'p1', folder: repo.root, branch: 'work', commit: head(repo.root), dirty: '', profileId: 'a', profileName: 'Agent a', cli: 'claude', verdict: value, summary: '', findings: [], at: base.now(), ...more });
  return { ...base, repo, deps, asked, verdict };
}

const refusal = (w, more = {}) => landing.landingRefusal(w.deps, { ...w.asked(), ...more });

test('a project with no rule asks nothing', async () => {
  const w = world({ rules: [] });
  assert.equal(await refusal(w), null);
});

test('a commit with no pass is refused with its short id and who is asked', async () => {
  const w = world({
    rules: [
      { pattern: '', profileId: 'a' },
      { pattern: 'src/', profileId: 'b' },
    ],
  });
  const said = await refusal(w);
  assert.ok(said.includes(`commit ${head(w.repo.root).slice(0, 12)} has no pass from Agent a and Agent b`), said);
  assert.match(said, /Commit everything, then the user can ask the review/);
});

test('only a pass of that agent on that commit with nothing uncommitted counts, and the last word wins', async () => {
  const w = world();
  w.verdict('pass', { dirty: 'abc' });
  w.verdict('pass', { profileId: 'b' });
  w.verdict('pass', { commit: 'f'.repeat(40) });
  w.verdict('pass', { projectId: 'other' });
  assert.match(await refusal(w), /no pass from Agent a/);
  w.verdict('pass');
  assert.equal(await refusal(w), null);
  w.verdict('issues', { at: '2026-03-02T00:00:00.000Z' });
  assert.match(await refusal(w), /no pass/);
});

test('a rule of a path holds only for a change under it, the old name of a rename included', async () => {
  const w = world({ rules: [{ pattern: 'docs/', profileId: 'a' }] });
  assert.equal(await refusal(w), null);
  commit(w.repo.root, { 'docs/guide.md': 'one\ntwo\nthree\n' });
  assert.match(await refusal(w), /no pass/);
  git(w.repo.root, 'switch', '--quiet', 'main');
  git(w.repo.root, 'switch', '--quiet', '-c', 'moved');
  commit(w.repo.root, { 'docs/guide.md': 'one\ntwo\nthree\n' });
  git(w.repo.root, 'push', '--quiet', 'origin', 'moved:main');
  git(w.repo.root, 'switch', '--quiet', '-c', 'renamed');
  git(w.repo.root, 'mv', 'docs/guide.md', 'guide.md');
  git(w.repo.root, 'commit', '--quiet', '-m', 'move');
  assert.match(await refusal(w), /no pass/);
});

test('a pattern that names files is matched as a glob', async () => {
  assert.equal(await refusal(world({ rules: [{ pattern: '**/*.md', profileId: 'a' }] })), null);
  assert.match(await refusal(world({ rules: [{ pattern: 'src/**/é.ts', profileId: 'a' }] })), /no pass/);
});

test('when the files of the commit cannot be told every rule holds', async () => {
  const w = world({ rules: [{ pattern: 'docs/', profileId: 'a' }] });
  // A commit this folder does not have.
  assert.match(await refusal(w, { commit: 'e'.repeat(40) }), /no pass from Agent a/);
  // No commit at all: a merge that does not say which.
  assert.match(await refusal(w, { commit: '' }), /no pass/);
  // A repository with no main branch: nothing to measure the head from, so it shows no change.
  git(w.repo.root, 'branch', '--quiet', '-D', 'main');
  git(w.repo.root, 'remote', 'remove', 'origin');
  assert.match(await refusal(w), /no pass from Agent a/);
  // git that fails while listing them refuses too.
  w.deps.git = (args, folder) => (args.includes('--name-status') ? Promise.resolve({ code: -1, stdout: '', stderr: 'too long' }) : runGit(args, folder));
  await assert.rejects(refusal(w), /could not read/);
});

test('a rule of an agent that cannot review still holds, and says how to get past it', async () => {
  for (const state of [{ status: 'archived' }, { approved: false }]) {
    const w = world({ profiles: [agent('a', state)] });
    assert.match(await refusal(w), /Agent a cannot review, being archived or not approved: the user can change the rule/);
  }
});

test('a rule of an agent that is gone asks nothing', async () => {
  const w = world({ rules: [{ pattern: '', profileId: 'gone' }] });
  assert.equal(await refusal(w), null);
});

test('the user’s "Merge anyway" holds for that commit alone', async () => {
  const w = world();
  const { folder, projectId, commit: sha } = w.asked();
  landing.allowLanding(w.deps, { projectId, folderPath: folder, commit: sha });
  assert.equal(await refusal(w), null);
  const [kept] = w.store.reviewsOfCommit('p1', sha);
  assert.deepEqual([kept.verdict, kept.profileName, kept.dirty, kept.findings], ['override', 'You', '', []]);
  commit(w.repo.root, { 'more.txt': 'm\n' });
  assert.match(await refusal(w), /no pass/);
});

test('a window’s request must be a whole commit of a project', async () => {
  const w = world();
  const good = { projectId: 'p1', folderPath: w.repo.root, commit: head(w.repo.root) };
  for (const change of [{ projectId: 1 }, { folderPath: null }, { commit: undefined }, { commit: 'abc' }, { commit: `${'a'.repeat(40)}; rm` }]) {
    assert.throws(() => landing.allowLanding(w.deps, { ...good, ...change }), /not a commit of a project/);
  }
  assert.equal(w.store.reviewsOfCommit('p1', good.commit).length, 0);
  const folders = [];
  const folderOf = (id, folder) => {
    folders.push([id, folder]);
    return folder;
  };
  assert.deepEqual(await landing.checkLanding(w.deps, folderOf, good), { ok: false, reason: await refusal(w) });
  w.verdict('pass');
  assert.deepEqual(await landing.checkLanding(w.deps, folderOf, good), { ok: true });
  assert.deepEqual(folders, [
    ['p1', w.repo.root],
    ['p1', w.repo.root],
  ]);
  await assert.rejects(
    landing.checkLanding(
      w.deps,
      () => {
        throw new Error('not of the project');
      },
      good,
    ),
    /not of the project/,
  );
});

test('a merge that names no commit is asked for one only where a rule needs it', async () => {
  const gone = () => {
    throw new Error('not of the project');
  };
  const ruled = world();
  for (const commit of ['', undefined]) {
    const check = await landing.checkLanding(ruled.deps, gone, { projectId: 'p1', folderPath: ruled.repo.root, commit });
    assert.deepEqual(check, { ok: false, reason: 'The commit of this merge is not known.', needsCommit: true });
  }
  // With no rule nothing that cannot be read holds the merge.
  const free = world({ rules: [] });
  for (const commit of ['', 'abc', head(free.repo.root)]) {
    assert.deepEqual(await landing.checkLanding(free.deps, gone, { projectId: 'p1', folderPath: free.repo.root, commit }), { ok: true });
  }
});

test('the rules a window sends are checked, and their patterns trimmed', () => {
  const { profile } = qualityWorld();
  assert.deepEqual(landing.readRules({ profile }, [{ pattern: '  src/ ', profileId: 'a', extra: 1 }]), [{ pattern: 'src/', profileId: 'a' }]);
  assert.throws(() => landing.readRules({ profile }, 'all'), /Too many rules/);
  assert.throws(
    () =>
      landing.readRules(
        { profile },
        Array.from({ length: 51 }, () => ({ pattern: '', profileId: 'a' })),
      ),
    /Too many/,
  );
  for (const rule of [null, { profileId: 'a' }, { pattern: 'x'.repeat(301), profileId: 'a' }, { pattern: '', profileId: 'none' }, { pattern: '', profileId: 3 }]) {
    assert.throws(() => landing.readRules({ profile }, [rule]), /not complete/);
  }
});

test('rules are replaced whole and without doubles, and go with the agent while its verdicts stay', () => {
  const { store, database } = qualityWorld();
  createQualityTables(database);
  store.setRules('p1', [
    { pattern: 'b', profileId: 'a' },
    { pattern: 'a', profileId: 'b' },
    { pattern: 'b', profileId: 'a' },
  ]);
  assert.deepEqual(
    store.rules('p1').map((rule) => ({ ...rule })),
    [
      { pattern: 'a', profileId: 'b' },
      { pattern: 'b', profileId: 'a' },
    ],
  );
  store.setRole('p1', 'fixer', 'a');
  store.setRole('p1', 'factory:code', 'b');
  store.setRole('p1', 'factory:code', 'a');
  assert.deepEqual(store.roles('p1'), { fixer: 'a', 'factory:code': 'a' });
  store.setRole('p1', 'fixer', null);
  assert.deepEqual(store.roles('p1'), { 'factory:code': 'a' });
  store.addReview({ id: 'r', projectId: 'p1', folder: '/f', branch: '', commit: 'c', dirty: '', profileId: 'a', profileName: 'Agent a', cli: 'claude', verdict: 'pass', summary: '', findings: [{ severity: 'low', file: 'f', line: 1, text: 't' }], at: 'now' });
  deleteQualityOfAgent(database, 'a');
  assert.deepEqual(
    store.rules('p1').map((rule) => rule.profileId),
    ['b'],
  );
  assert.deepEqual(store.roles('p1'), {});
  assert.equal(store.reviewsOfCommit('p1', 'c')[0].findings[0].text, 't');
  for (const table of QUALITY_OF_PROJECT) assert.ok(database.prepare(`SELECT projectId FROM ${table}`).all(), table);
});

test('a session that gets its real id keeps its goal, its note and its place in a try', () => {
  const { store } = qualityWorld();
  store.setGoal('new-1', 'p1', 'tests pass');
  store.setResumeNote('new-1', null, 'check the CI');
  store.addDuel({ id: 'd', projectId: 'p1', title: 't', kept: null, createdAt: 'now', runs: [{ slot: 0, profileName: 'Agent a', cli: 'claude', sessionId: 'new-1', worktreePath: '/w', branch: 'try/t-a' }] });
  store.rekey('new-1', 'real');
  assert.deepEqual([store.goal('real'), store.resumeNote('real'), store.duelOfSession('real').id], ['tests pass', 'check the CI', 'd']);
  assert.deepEqual([store.goal('new-1'), store.resumeNote('new-1'), store.duelOfSession('new-1'), store.duel('none')], [null, null, null, null]);
  store.dismissResumeNote('real');
  assert.equal(store.resumeNote('real'), null);
});
