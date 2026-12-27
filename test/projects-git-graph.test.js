// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// projects.ts: the Git Graph of a project, worktree folders, deleted projects and the line-based plan calls.
const srcPaths = require('../testing/paths');
const { haveGit, tmpDir, rm, gitIn, makeRepo } = require('./helpers/projects-rig');
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const { setup } = require('../testing/projects-fixture');

const projects = require(srcPaths.file('projects'));

// --- Git Graph tab: boundary check + delegation into git-graph-service.js ---
const gitGraphService = require(srcPaths.file('git-graph-service'));
const realGit = require(srcPaths.file('git'));

function initGitGraphServiceFor(t) {
  gitGraphService.init({ db: t.db, log: { info() {}, error() {} }, git: realGit });
}

test('every Git Graph projects.js wrapper rejects a folderPath not attached to the project', { skip: !haveGit && 'git not installed' }, async () => {
  const t = setup();
  const repo = makeRepo();
  const other = makeRepo('axiboard-other-repo-');
  initGitGraphServiceFor(t);
  try {
    const created = await projects.createProject({ name: 'Git Graph boundary', folders: [{ path: repo, mode: 'in-place' }] });
    const id = created.project.id;

    const calls = [
      () => projects.projectGitGraph(id, other, {}),
      () => projects.projectGitGraphCommitDetail(id, other, 'deadbeef'),
      () => projects.projectGitGraphCompareDetail(id, other, 'deadbeef', 'beefdead'),
      () => projects.projectGitGraphFileAtRevision(id, other, 'HEAD', 'README.md'),
      () => projects.projectGitGraphFileDiffBetween(id, other, { fromRev: 'HEAD', toRevOrNull: null, filePath: 'README.md' }),
      () => projects.projectGitGraphRepoConfig(id, other),
      () => projects.setProjectGitGraphRepoConfig(id, other, { showTags: false }),
      () => projects.trustProjectGitGraphRepoConfig(id, other, true),
      () => projects.projectGitGraphRemotes(id, other),
      () => projects.projectGitGraphTagDetails(id, other, 'v1'),
      () => projects.projectGitGraphAvatarUrl(id, other, 'a@b.com'),
      () => projects.runProjectGitGraphAction(id, other, 'addTag', {}),
      async () => projects.cancelProjectGitGraphAction(id, other, 'addTag'), // sync throw; async wrapper turns it into a rejection
      () => projects.exportProjectGitGraphRepoConfig(id, other),
      () => projects.projectGitGraphUserDetails(id, other),
    ];
    for (const call of calls) {
      await assert.rejects(call(), /not attached/, `${call} should reject a folderPath not attached to the project`);
    }
  } finally {
    rm(other);
    rm(repo);
    t.cleanup();
  }
});

test('projectGitGraph delegates to git-graph-service for an attached repository and returns real commits', { skip: !haveGit && 'git not installed' }, async () => {
  const t = setup();
  const repo = makeRepo();
  initGitGraphServiceFor(t);
  try {
    const created = await projects.createProject({ name: 'Git Graph delegation', folders: [{ path: repo, mode: 'in-place' }] });
    const result = await projects.projectGitGraph(created.project.id, repo, { limit: 10 });
    assert.equal(result.ok, true);
    assert.ok(result.commits.some((c) => c.subject === 'init'));
  } finally {
    rm(repo);
    t.cleanup();
  }
});

test('projectGitGraphCommitDetail/CompareDetail/FileAtRevision/FileDiffBetween all delegate for an attached repository', { skip: !haveGit && 'git not installed' }, async () => {
  const t = setup();
  const repo = makeRepo();
  initGitGraphServiceFor(t);
  try {
    const created = await projects.createProject({ name: 'Git Graph reads', folders: [{ path: repo, mode: 'in-place' }] });
    const id = created.project.id;
    const head = (await realGit.logWithParents(repo, { limit: 1 }))[0].hash;

    const detail = await projects.projectGitGraphCommitDetail(id, repo, head);
    assert.equal(detail.ok, true);
    assert.equal(detail.commit.subject, 'init');

    const compare = await projects.projectGitGraphCompareDetail(id, repo, head, null);
    assert.equal(compare.ok, true);

    const atRevision = await projects.projectGitGraphFileAtRevision(id, repo, head, 'README.md');
    assert.equal(atRevision.ok, true);
    assert.match(atRevision.content, /hello/);

    const diffBetween = await projects.projectGitGraphFileDiffBetween(id, repo, { fromRev: head, toRevOrNull: null, filePath: 'README.md' });
    assert.equal(diffBetween.ok, true);
  } finally {
    rm(repo);
    t.cleanup();
  }
});

test('projectGitGraphRepoConfig/setProjectGitGraphRepoConfig persist through the same db as the rest of projects.js', { skip: !haveGit && 'git not installed' }, async () => {
  const t = setup();
  const repo = makeRepo();
  initGitGraphServiceFor(t);
  try {
    const created = await projects.createProject({ name: 'Git Graph config', folders: [{ path: repo, mode: 'in-place' }] });
    const id = created.project.id;
    const before = await projects.projectGitGraphRepoConfig(id, repo);
    assert.equal(before.config.customDisplayName, null);

    await projects.setProjectGitGraphRepoConfig(id, repo, { customDisplayName: 'My repo' });
    const after = await projects.projectGitGraphRepoConfig(id, repo);
    assert.equal(after.config.customDisplayName, 'My repo');
  } finally {
    rm(repo);
    t.cleanup();
  }
});

test("setProjectGitGraphRepoConfig propagates git-graph-service's unknown-field rejection through the boundary wrapper", { skip: !haveGit && 'git not installed' }, async () => {
  const t = setup();
  const repo = makeRepo();
  initGitGraphServiceFor(t);
  try {
    const created = await projects.createProject({ name: 'Git Graph unknown field', folders: [{ path: repo, mode: 'in-place' }] });
    await assert.rejects(projects.setProjectGitGraphRepoConfig(created.project.id, repo, { thisFieldDoesNotExist: true }), /Unknown Git Graph repository setting/);
  } finally {
    rm(repo);
    t.cleanup();
  }
});

test("exportProjectGitGraphRepoConfig writes .axiboard-git-graph.json at the attached repo's root", { skip: !haveGit && 'git not installed' }, async () => {
  const t = setup();
  const repo = makeRepo();
  initGitGraphServiceFor(t);
  try {
    const created = await projects.createProject({ name: 'Git Graph export', folders: [{ path: repo, mode: 'in-place' }] });
    const id = created.project.id;
    await projects.setProjectGitGraphRepoConfig(id, repo, { customDisplayName: 'Exported repo' });

    const { ok, path: written } = await projects.exportProjectGitGraphRepoConfig(id, repo);
    assert.equal(ok, true);
    assert.equal(written, path.join(repo, '.axiboard-git-graph.json'));
    const onDisk = JSON.parse(fs.readFileSync(written, 'utf8'));
    assert.equal(onDisk.customDisplayName, 'Exported repo');
  } finally {
    rm(repo);
    t.cleanup();
  }
});

test("projectGitGraphUserDetails reads the attached repo's local git identity", { skip: !haveGit && 'git not installed' }, async () => {
  const t = setup();
  const repo = makeRepo();
  initGitGraphServiceFor(t);
  try {
    const created = await projects.createProject({ name: 'Git Graph user details', folders: [{ path: repo, mode: 'in-place' }] });
    const { ok, details } = await projects.projectGitGraphUserDetails(created.project.id, repo);
    assert.equal(ok, true);
    assert.deepEqual(details.local, { name: 'Test', email: 'test@example.com' });
  } finally {
    rm(repo);
    t.cleanup();
  }
});

test('runProjectGitGraphAction dispatches through git-graph-service to a stubbed whitelisted action', { skip: !haveGit && 'git not installed' }, async () => {
  const t = setup();
  const repo = makeRepo();
  gitGraphService.init({
    db: t.db,
    log: { info() {}, error() {} },
    git: realGit,
    gitActions: { ACTIONS: { noop: { run: async (dir, params) => ({ echoedDir: dir, echoedParams: params }) } } },
  });
  try {
    const created = await projects.createProject({ name: 'Git Graph action', folders: [{ path: repo, mode: 'in-place' }] });
    const result = await projects.runProjectGitGraphAction(created.project.id, repo, 'noop', { hello: 'world' });
    assert.equal(result.ok, true);
    assert.equal(result.echoedDir, repo);
    assert.deepEqual(result.echoedParams, { hello: 'world' });
  } finally {
    rm(repo);
    t.cleanup();
  }
});

test('other modules add sections to the managed block, inside its markers', () => {
  const withSection = projects.managedBlock('Shop', '/work/shop', ['/work/api'], '## Code graph (codebase-memory-mcp)\nA table.');
  const end = withSection.indexOf('<!-- /axiboard:managed -->');
  assert.ok(withSection.indexOf('## Code graph') > withSection.indexOf('## Attached folders'));
  assert.ok(withSection.indexOf('A table.\n') < end);
  assert.equal(projects.managedBlock('Shop', '/work/shop', ['/work/api']), projects.managedBlock('Shop', '/work/shop', ['/work/api'], ''), 'no section, no change');
});

test('two repositories of the same name get a worktree folder each', { skip: !haveGit && 'git not installed' }, async () => {
  const t = setup();
  const base = tmpDir('axiboard-same-name-');
  try {
    const sources = ['a', 'b'].map((side) => {
      const dir = path.join(base, side, 'core');
      fs.mkdirSync(path.dirname(dir), { recursive: true });
      fs.renameSync(makeRepo(), dir);
      return dir;
    });
    const { project, errors } = await projects.createProject({ name: 'Twins', folders: sources.map((p) => ({ path: p, mode: 'worktree' })) });
    assert.deepEqual(errors, []);
    assert.deepEqual(
      project.folders.map((f) => [path.relative(project.root, f.path), f.sourcePath]),
      [
        [path.join('repos', 'core'), sources[0]],
        [path.join('repos', 'core-2'), sources[1]],
      ],
    );
  } finally {
    rm(base);
    t.cleanup();
  }
});

test("a repository and its submodule each get a worktree on the project's branch", { skip: !haveGit && 'git not installed' }, async () => {
  const t = setup();
  const source = makeRepo();
  const app = makeRepo();
  try {
    gitIn(app, '-c', 'protocol.file.allow=always', 'submodule', 'add', '-q', source, 'libs/core');
    gitIn(app, 'commit', '-q', '-m', 'submodule');
    const sub = path.join(app, 'libs', 'core');
    const { project, errors } = await projects.createProject({
      name: 'With sub',
      folders: [
        { path: app, mode: 'worktree' },
        { path: sub, mode: 'worktree' },
      ],
    });
    assert.deepEqual(errors, []);
    assert.deepEqual(
      project.folders.map((f) => [path.basename(f.path), f.branch, f.sourcePath]),
      [
        [path.basename(app), 'with-sub', app],
        ['core', 'with-sub', sub],
      ],
    );
  } finally {
    rm(app);
    rm(source);
    t.cleanup();
  }
});

test('a deleted project keeps its plan as files: in its folder, else in the data folder, else it is not deleted', async () => {
  const t = setup();
  const data = tmpDir('axiboard-data-');
  const savedDataDir = process.env.AXIBOARD_DATA_DIR;
  process.env.AXIBOARD_DATA_DIR = data;
  try {
    const make = async (name) => {
      const { project } = await projects.createProject({ name });
      projects.applyPlanOps(project.id, [{ op: 'add_todo', text: `Todo of ${name}` }]);
      return project;
    };
    // The folder is gone: into <data dir>/plan-exports/<slug>-<time>/.
    const gone = await make('Gone');
    fs.rmSync(gone.root, { recursive: true, force: true });
    const removed = projects.deleteProject(gone.id);
    assert.equal(removed.ok, true);
    assert.equal(path.dirname(removed.planExport), path.join(data, 'plan-exports'));
    assert.match(path.basename(removed.planExport), /^gone-/);
    assert.equal(fs.readFileSync(path.join(removed.planExport, 'todos.md'), 'utf8'), '# Gone todos\n\n- [ ] Todo of Gone\n');
    // Neither the folder nor the data folder can take it: the project stays.
    const stuck = await make('Stuck');
    fs.rmSync(stuck.root, { recursive: true, force: true });
    fs.writeFileSync(path.join(data, 'plan-exports-blocker'), 'a file');
    process.env.AXIBOARD_DATA_DIR = path.join(data, 'plan-exports-blocker');
    const refused = projects.deleteProject(stuck.id);
    assert.match(refused.error, /was not removed: its plan could not be kept/);
    assert.ok(t.db.getProject(stuck.id), 'still there');
    assert.deepEqual(
      projects.readProjectPlan(stuck.id).todos.map((x) => x.text),
      ['Todo of Stuck'],
    );
    // A project with an empty plan needs nothing kept.
    const empty = (await projects.createProject({ name: 'Empty' })).project;
    fs.rmSync(empty.root, { recursive: true, force: true });
    assert.equal(projects.deleteProject(empty.id).ok, true);
  } finally {
    if (savedDataDir === undefined) delete process.env.AXIBOARD_DATA_DIR;
    else process.env.AXIBOARD_DATA_DIR = savedDataDir;
    rm(data);
    t.cleanup();
  }
});

test('the line-based calls change a line only while it holds the text the caller saw there', async () => {
  const t = setup();
  try {
    const { project } = await projects.createProject({ name: 'Lines' });
    projects.applyPlanOps(project.id, [
      { op: 'add_todo', text: 'First' },
      { op: 'add_todo', text: 'Second' },
    ]);
    // Another window adds a todo at the top: line 0 now holds "Zero".
    projects.applyPlanOps(project.id, [{ op: 'add_todo', text: 'Zero', after: null }]);
    assert.match(projects.setPlanItem(project.id, { kind: 'todos', lineNo: 0, expected: 'First' }, true).error, /changed meanwhile/);
    assert.match(projects.editPlanItem(project.id, { kind: 'todos', lineNo: 0, expected: 'First' }, 'Renamed').error, /changed meanwhile/);
    assert.deepEqual(
      projects.readProjectPlan(project.id).todos.map((x) => [x.text, x.done]),
      [
        ['Zero', false],
        ['First', false],
        ['Second', false],
      ],
    );
    assert.deepEqual(projects.setPlanItem(project.id, { kind: 'todos', lineNo: 1, expected: 'First' }, true), { ok: true, text: 'First' });
    assert.deepEqual(projects.editPlanItem(project.id, { kind: 'todos', lineNo: 2, expected: 'Second' }, 'Second one'), { ok: true, text: 'Second one', previous: 'Second' });
    // Without the text, as callers made before it.
    assert.equal(projects.setPlanItem(project.id, { kind: 'todos', lineNo: 0 }, true).ok, true);
  } finally {
    t.cleanup();
  }
});
