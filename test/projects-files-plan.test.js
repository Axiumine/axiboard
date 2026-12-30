// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// projects.ts: the project instructions, the files added to a project and its plan.
const srcPaths = require('../testing/paths');
const { haveGit, tmpDir, rm, gitIn, makeRepo } = require('./helpers/projects-rig');
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const { setup } = require('../testing/projects-fixture');

const projects = require(srcPaths.file('projects'));

// What a list of recent files never holds.
const LEFT_OUT = [/^(linked-notes|repos|node_modules|\.)/, /too-deep/, /CLAUDE\.md$/];

test('project instructions stay in the project root and leave worktree instructions and ignore rules untouched', { skip: !haveGit && 'git not installed' }, async () => {
  const t = setup();
  const repo = makeRepo();
  const other = makeRepo('axiboard-repo-other-');
  try {
    const plain = tmpDir('axiboard-plain-');
    try {
      assert.match((await projects.createProject({ name: 'Plain', folders: [{ path: plain, mode: 'worktree' }] })).errors[0], /not inside a git repository/);
    } finally {
      rm(plain);
    }

    fs.writeFileSync(path.join(repo, 'AGENTS.md'), '# Repo rules\nBe tidy.\n');
    // nosemgrep: ajinabraham.njsscan.generic.hardcoded_secrets.node_username -- the text of a made-up AGENTS.override.md, not a user name
    const userOverride = '# User override\nKeep these instructions.\n';
    fs.writeFileSync(path.join(repo, 'AGENTS.override.md'), userOverride);
    gitIn(repo, 'add', 'AGENTS.md', 'AGENTS.override.md');
    gitIn(repo, 'commit', '-q', '-m', 'agents');
    const excludeBefore = fs.readFileSync(path.join(repo, '.git', 'info', 'exclude'), 'utf8');

    const created = await projects.createProject({
      name: 'Feature X',
      folders: [
        { path: repo, mode: 'worktree' },
        { path: other, mode: 'worktree' },
      ],
    });
    assert.equal(created.ok, true);
    assert.deepEqual(created.errors, []);
    const project = created.project;
    assert.equal(project.folders.length, 2);
    const [wt, wt2] = project.folders;
    assert.equal(wt.mode, 'worktree');
    assert.equal(wt.branch, 'feature-x', 'shared branch defaults to the slug');
    assert.equal(wt2.branch, 'feature-x', 'same branch in every repo');
    assert.equal(wt.sourcePath, path.resolve(repo));
    assert.equal(wt.path, path.join(project.root, 'repos', path.basename(repo)));
    assert.ok(fs.existsSync(path.join(wt.path, 'README.md')), 'checkout populated');
    assert.equal(gitIn(wt.path, 'rev-parse', '--abbrev-ref', 'HEAD'), 'feature-x');
    assert.equal(gitIn(repo, 'rev-parse', '--abbrev-ref', 'HEAD'), 'main', 'source repo untouched');

    // Only the project root gets the generated brief.
    const brief = fs.readFileSync(path.join(project.root, 'CLAUDE.md'), 'utf8');
    assert.ok(brief.includes(`- ${wt.path}`));
    assert.equal(fs.readFileSync(path.join(project.root, 'AGENTS.md'), 'utf8'), brief);
    assert.equal(fs.readFileSync(path.join(wt.path, 'AGENTS.override.md'), 'utf8'), userOverride);
    assert.ok(!fs.existsSync(path.join(wt2.path, 'AGENTS.override.md')), 'no generated override in a worktree');
    for (const file of ['CLAUDE.md', 'AGENTS.md']) {
      assert.ok(!fs.existsSync(path.join(wt2.path, file)), 'no generated instructions in a worktree');
    }
    await projects.saveBrief(project.id, '# Updated project brief\n');
    await projects.syncAllProjectBriefs();
    assert.equal(fs.readFileSync(path.join(wt.path, 'AGENTS.override.md'), 'utf8'), userOverride, 'saving and startup preserve overrides');
    assert.equal(fs.readFileSync(path.join(wt.path, 'AGENTS.md'), 'utf8'), '# Repo rules\nBe tidy.\n');
    assert.ok(!fs.existsSync(path.join(wt2.path, 'AGENTS.override.md')));
    assert.equal(fs.readFileSync(path.join(repo, '.git', 'info', 'exclude'), 'utf8'), excludeBefore);
    assert.equal(gitIn(wt.path, 'status', '--porcelain'), '', 'the worktree remains clean');
    assert.equal(gitIn(repo, 'status', '--porcelain'), '', 'the source checkout remains clean');

    assert.match((await projects.attachFolder(project.id, { path: repo, mode: 'worktree' })).error, /already attached/);

    // A session in the worktree: project folder and the other worktree are added.
    const ctx = projects.launchContext(project.id, wt.path);
    assert.equal(ctx.worktree, true);
    assert.deepEqual(ctx.addDirs, [project.root, wt2.path]);
    assert.equal(projects.worktreeParentFor(wt.path), path.resolve(repo));
    assert.equal(projects.worktreeParentFor(repo), null);

    // Dirty worktree: refused without force, removed with it.
    fs.writeFileSync(path.join(wt.path, 'scratch.txt'), 'wip\n');
    const refused = await projects.detachFolder(project.id, wt.path, { removeWorktree: true });
    assert.equal(refused.dirty, true);
    assert.ok(fs.existsSync(wt.path));
    const forced = await projects.detachFolder(project.id, wt.path, { removeWorktree: true, force: true });
    assert.equal(forced.ok, true);
    assert.equal(forced.worktreeRemoved, true);
    assert.ok(!fs.existsSync(wt.path), 'checkout removed');
    assert.equal(gitIn(repo, 'rev-parse', '--verify', 'refs/heads/feature-x').length, 40, 'branch kept');

    // Marking done leaves worktrees alone; detaching without removal keeps it on disk.
    const done = projects.updateProject(project.id, { status: 'done' });
    assert.equal(done.project.status, 'done');
    assert.ok(fs.existsSync(wt2.path), 'marking done keeps the worktree');
    fs.writeFileSync(path.join(wt2.path, 'AGENTS.override.md'), userOverride);
    const kept = await projects.detachFolder(project.id, wt2.path, {});
    assert.equal(kept.worktreeRemoved, false);
    assert.ok(fs.existsSync(wt2.path), 'kept on disk');
    assert.equal(fs.readFileSync(path.join(wt2.path, 'AGENTS.override.md'), 'utf8'), userOverride, 'detaching preserves user files');
    gitIn(other, 'worktree', 'remove', '--force', wt2.path);
  } finally {
    t.cleanup();
    rm(repo);
    rm(other);
  }
});

test('per-repo branch names when the shared branch is off', { skip: !haveGit && 'git not installed' }, async () => {
  const t = setup();
  const repo = makeRepo();
  try {
    const { project } = await projects.createProject({ name: 'Split', sharedBranch: false });
    const attached = await projects.attachFolder(project.id, { path: repo, mode: 'worktree', branch: 'my/branch' });
    assert.equal(attached.ok, true, attached.error);
    assert.equal(attached.folder.branch, 'my/branch');
    assert.equal(gitIn(attached.folder.path, 'rev-parse', '--abbrev-ref', 'HEAD'), 'my/branch');
    assert.match((await projects.attachFolder(project.id, { path: repo, mode: 'worktree', branch: '-x' })).error, /Invalid branch name/);
    assert.match((await projects.attachFolder(project.id, { path: repo, mode: 'worktree', branch: 'again' })).error, /already attached/);
    await projects.detachFolder(project.id, attached.folder.path, { removeWorktree: true });
    assert.ok(!fs.existsSync(attached.folder.path));
  } finally {
    t.cleanup();
    rm(repo);
  }
});

test('saveBrief writes CLAUDE.md and AGENTS.md alike and restores the folder block', async () => {
  const t = setup();
  try {
    const repo = tmpDir('axiboard-repo-');
    try {
      const { project } = await projects.createProject({ name: 'Brief', folders: [{ path: repo }] });
      assert.equal((await projects.saveBrief('nope', 'x')).error, 'Project not found');
      assert.match((await projects.saveBrief(project.id, 42)).error, /text/);

      const saved = await projects.saveBrief(project.id, '# Brief\n\nShip the thing.');
      assert.equal(saved.ok, true);
      assert.ok(saved.content.startsWith('<!-- axiboard:managed -->'), 'managed block leads');
      assert.ok(saved.content.includes('# Brief\n\nShip the thing.\n'), 'user text kept, newline added');
      assert.ok(saved.content.includes(`- ${path.resolve(repo)}`), 'folder block put back');
      assert.equal(fs.readFileSync(path.join(project.root, 'CLAUDE.md'), 'utf8'), saved.content);
      assert.equal(fs.readFileSync(path.join(project.root, 'AGENTS.md'), 'utf8'), saved.content);
      assert.equal((saved.content.match(/<!-- axiboard:managed -->/g) || []).length, 1);
    } finally {
      rm(repo);
    }
  } finally {
    t.cleanup();
  }
});

test('addProjectFiles copies dropped files into added-files and preserves duplicate names', async () => {
  const t = setup();
  const sources = tmpDir('axiboard-added-files-');
  try {
    const { project } = await projects.createProject({ name: 'Context' });
    const firstSource = path.join(sources, 'brief.txt');
    const secondDir = path.join(sources, 'other');
    fs.mkdirSync(secondDir);
    const secondSource = path.join(secondDir, 'brief.txt');
    fs.writeFileSync(firstSource, 'first');
    fs.writeFileSync(secondSource, 'second');

    assert.deepEqual(project.addedFiles, []);
    assert.equal(projects.listAddedFiles('missing').error, 'Project not found');
    assert.equal((await projects.addProjectFiles(project.id, [])).error, 'No files were dropped');

    const added = await projects.addProjectFiles(project.id, [firstSource, firstSource, secondSource, sources, path.join(sources, 'missing.txt'), 'relative.txt']);
    assert.equal(added.ok, true);
    assert.deepEqual(added.added, ['brief.txt', 'brief (2).txt']);
    assert.equal(added.errors.length, 3, 'a directory, missing source and relative path are reported');
    assert.equal(fs.readFileSync(path.join(project.root, 'added-files', 'brief.txt'), 'utf8'), 'first');
    assert.equal(fs.readFileSync(path.join(project.root, 'added-files', 'brief (2).txt'), 'utf8'), 'second');
    assert.deepEqual(
      added.files.map((file) => [file.name, file.type]),
      [
        ['brief (2).txt', 'file'],
        ['brief.txt', 'file'],
      ],
    );

    const treeProject = projects.buildProjectTree(false).projects[0];
    assert.equal(treeProject.addedFilesPath, path.join(project.root, 'added-files'));
    assert.deepEqual(
      treeProject.addedFiles.map((file) => file.name),
      ['brief (2).txt', 'brief.txt'],
    );
  } finally {
    rm(sources);
    t.cleanup();
  }
});

test('addProjectFileBytes puts uploaded bytes in added-files, never over an existing file', async () => {
  const t = setup();
  try {
    const { project } = await projects.createProject({ name: 'Uploads' });
    const dir = path.join(project.root, 'added-files');
    const before = t.notifications();

    const first = await projects.addProjectFileBytes(project.id, 'photo.png', Buffer.from([1, 2, 3]));
    assert.equal(first.ok, true);
    assert.deepEqual(first.added, ['photo.png']);
    assert.deepEqual(first.errors, []);
    assert.deepEqual([...fs.readFileSync(path.join(dir, 'photo.png'))], [1, 2, 3]);
    assert.equal(t.notifications(), before + 1, 'the window hears of the new file');

    // The same name again keeps the first file, as dropping a file twice does.
    const second = await projects.addProjectFileBytes(project.id, 'photo.png', Buffer.from([9]));
    assert.deepEqual(second.added, ['photo (2).png']);
    assert.deepEqual([...fs.readFileSync(path.join(dir, 'photo.png'))], [1, 2, 3]);
    assert.deepEqual([...fs.readFileSync(path.join(dir, 'photo (2).png'))], [9]);

    for (const name of ['../x', 'a/b', 'a\\b', '.', '..', '', '/etc/passwd', 'x\0y']) {
      const refused = await projects.addProjectFileBytes(project.id, name, Buffer.from('x'));
      assert.ok(refused.error || refused.errors?.length, JSON.stringify(name));
      assert.deepEqual(refused.added || [], [], JSON.stringify(name));
    }
    assert.ok(!fs.existsSync(path.join(project.root, 'x')));
    assert.deepEqual(fs.readdirSync(dir).sort(), ['photo (2).png', 'photo.png']);

    assert.equal((await projects.addProjectFileBytes('missing', 'a.txt', Buffer.from('x'))).error, 'Project not found');
    assert.ok((await projects.addProjectFileBytes(project.id, 'a.txt', 'not a buffer')).error);
  } finally {
    t.cleanup();
  }
});

test('addProjectFileBytes does not follow an added-files link out of the project', async () => {
  const t = setup();
  const outside = tmpDir('axiboard-outside-');
  try {
    const { project } = await projects.createProject({ name: 'Linked' });
    fs.symlinkSync(outside, path.join(project.root, 'added-files'));
    const result = await projects.addProjectFileBytes(project.id, 'a.txt', Buffer.from('x'));
    assert.deepEqual(result.added, []);
    assert.equal(result.errors.length, 1);
    assert.deepEqual(fs.readdirSync(outside), []);
  } finally {
    rm(outside);
    t.cleanup();
  }
});

test('the remote check for an upload refuses text that is not base64 and bytes over the limit', async () => {
  const { createRemoteApi, MAX_PHONE_UPLOAD_BYTES } = require(srcPaths.file('remote-api'));
  const seen = [];
  const api = createRemoteApi({
    getHandler: () => null,
    localMethods: {
      'add-project-file-bytes': (_c, ...args) => {
        seen.push(args);
        return { ok: true };
      },
    },
  });
  assert.equal(MAX_PHONE_UPLOAD_BYTES, 8 * 1024 * 1024);
  assert.deepEqual(await api.call('add-project-file-bytes', ['p1', 'a.bin', Buffer.from('hello').toString('base64')]), { result: { ok: true } });
  assert.deepEqual(await api.call('add-project-file-bytes', ['p1', 'a.bin', '']), { result: { ok: true } });
  for (const bad of ['not base64!', 'abc\ndef', 'data:image/png;base64,AAAA', 7]) {
    assert.match((await api.call('add-project-file-bytes', ['p1', 'a.bin', bad])).error, /Wrong parameter 3/);
  }
  const limit = Math.ceil(MAX_PHONE_UPLOAD_BYTES / 3) * 4;
  assert.deepEqual(await api.call('add-project-file-bytes', ['p1', 'a.bin', 'A'.repeat(limit)]), { result: { ok: true } });
  assert.match((await api.call('add-project-file-bytes', ['p1', 'a.bin', 'A'.repeat(limit + 4)])).error, /Wrong parameter 3/);
  assert.match((await api.call('add-project-file-bytes', ['p1', 'x'.repeat(256), 'AAAA'])).error, /Wrong parameter 2/);
  assert.equal(seen.length, 3);
});

test('listRecentProjectFiles: newest added first, without the briefs, repos, hidden, dependency or too-deep folders', async () => {
  const t = setup();
  try {
    const { project } = await projects.createProject({ name: 'Recent' });
    assert.equal((await projects.listRecentProjectFiles('missing')).error, 'Project not found');
    assert.deepEqual((await projects.listRecentProjectFiles(project.id)).files, [], 'a new project has only its briefs');
    const root = project.root;
    const write = async (rel) => {
      fs.mkdirSync(path.dirname(path.join(root, rel)), { recursive: true });
      fs.writeFileSync(path.join(root, rel), rel);
      await new Promise((resolve) => setTimeout(resolve, 15));
    };
    // Oldest to newest. Everything after five.md is newer and must still not show.
    for (const rel of ['one.md', 'notes/two.md', 'added-files/three.pdf', 'four.md', 'notes/five.md', 'repos/app/src/index.js', '.hidden/secret.md', '.env', 'node_modules/pkg/index.js', 'deep/a/b/c/d/e/f/too-deep.md']) {
      await write(rel);
    }
    fs.symlinkSync(path.join(root, 'notes'), path.join(root, 'linked-notes'));
    fs.rmSync(path.join(root, 'CLAUDE.md'));
    await write('CLAUDE.md');
    await write('six.md');

    const recent = await projects.listRecentProjectFiles(project.id);
    assert.equal(recent.ok, true);
    assert.deepEqual(
      recent.files.map((f) => f.relativePath),
      ['six.md', path.join('notes', 'five.md'), 'four.md', path.join('added-files', 'three.pdf'), path.join('notes', 'two.md')],
    );
    assert.equal(recent.files[1].name, 'five.md');
    assert.ok(Date.parse(recent.files[0].added) >= Date.parse(recent.files[1].added));
    assert.equal((await projects.listRecentProjectFiles(project.id, 2)).files.length, 2);
    assert.ok(!(await projects.listRecentProjectFiles(project.id, 50)).files.some((f) => LEFT_OUT.some((out) => out.test(f.relativePath))));
  } finally {
    t.cleanup();
  }
});

test('readProjectPlan, setPlanItem, appendPlanItem, editPlanItem and links work on the plan in the database', async () => {
  const t = setup();
  try {
    const { project } = await projects.createProject({ name: 'Tracked' });
    let read = projects.readProjectPlan(project.id);
    assert.equal(read.ok, true);
    assert.deepEqual([read.hasPlan, read.hasTracker, read.hasTodos], [false, false, false], 'nothing up front');
    assert.equal(read.plan.total, 0);
    assert.deepEqual([read.store, read.migrationError, read.backupDir], ['db', null, null]);
    assert.equal('revision' in read || 'straggler' in read, false, 'the plan has no text');
    assert.equal(read.planPath, path.join(project.root, 'plan.md'));

    assert.match(projects.setPlanItem(project.id, { kind: 'plan', lineNo: 0 }, true).error, /not a checkbox/);
    assert.match(projects.setPlanItem(project.id, { kind: 'notes', lineNo: 0 }, true).error, /Unknown file/);

    // The tracker's first item, as "- [ ] text" appended to an empty tracker was: a phase of its own.
    assert.equal(projects.appendPlanItem(project.id, 'plan', 'Phase 1: Start').ok, true);
    const ops = projects.applyPlanOps(project.id, [
      { op: 'add_item', phase: projects.readProjectPlan(project.id).plan.phases[0].id, text: 'one' },
      { op: 'add_item', phase: projects.readProjectPlan(project.id).plan.phases[0].id, text: 'two' },
      { op: 'add_phase', text: 'Phase 2: Finish', ref: 'b' },
      { op: 'add_item', phase: 'b', text: 'three' },
    ]);
    assert.equal(ops.ok, true);
    assert.equal(ops.plan.plan.total, 2);
    read = projects.readProjectPlan(project.id);
    assert.equal(read.plan.next.title, 'Phase 1: Start');
    assert.equal(read.hasTracker, true);
    // Lines as the Markdown of the tracker has them: "## [ ] Phase 1: Start", "- [ ] one", "- [ ] two", "", "## Phase 2: Finish"...
    assert.deepEqual(
      read.plan.phases.map((p) => [p.line, p.items.map((i) => i.line)]),
      [
        [0, [1, 2]],
        [4, [5]],
      ],
    );
    assert.ok(read.plan.phases.every((p) => typeof p.id === 'string' && p.items.every((i) => typeof i.id === 'string')));

    const ticked = projects.setPlanItem(project.id, { kind: 'plan', lineNo: 1 }, true);
    assert.deepEqual(ticked, { ok: true, text: 'one' });
    assert.equal(projects.readProjectPlan(project.id).plan.phases[0].ticked, 1);
    assert.match(projects.setPlanItem(project.id, { kind: 'plan', lineNo: 3 }, true).error, /not a checkbox/, 'a blank line');
    assert.deepEqual(projects.setPlanItem(project.id, { kind: 'plan', lineNo: 4 }, true), { ok: true, text: 'Phase 2: Finish' }, "a phase's heading");
    assert.equal(projects.readProjectPlan(project.id).plan.phases[1].done, true);

    assert.match(projects.appendPlanItem(project.id, 'todos', '   ').error, /Nothing/);
    assert.equal(projects.appendPlanItem(project.id, 'todos', 'Call back').ok, true);
    read = projects.readProjectPlan(project.id);
    assert.equal(read.hasTodos, true);
    assert.deepEqual(
      read.todos.map((x) => [x.text, x.done, x.line]),
      [['Call back', false, 0]],
    );
    assert.equal(projects.appendPlanItem(project.id, 'plan', 'four').ok, true);
    // Phase 2 is done, so in the archive: the item goes into the last phase that is active.
    assert.deepEqual(
      projects.readProjectPlan(project.id).plan.phases.map((p) => p.items.map((i) => i.text)),
      [['one', 'two', 'four'], ['three']],
      'into the last active phase',
    );
    for (const name of ['plan.md', 'plan-tracker.md', 'todos.md']) assert.equal(fs.existsSync(path.join(project.root, name)), false, `no ${name}`);

    const edited = projects.editPlanItem(project.id, { kind: 'todos', lineNo: 0 }, '  Call the client back ');
    assert.deepEqual(edited, { ok: true, text: 'Call the client back', previous: 'Call back' });
    assert.match(projects.editPlanItem(project.id, { kind: 'todos', lineNo: 0 }, '   ').error, /Nothing/);
    assert.match(projects.editPlanItem(project.id, { kind: 'todos', lineNo: 5 }, 'x').error, /not a checkbox/);
    assert.match(projects.editPlanItem(project.id, { kind: 'notes', lineNo: 0 }, 'x').error, /Unknown file/);

    assert.equal(projects.recordPlanLink(project.id, { kind: 'plan', itemText: 'Phase 1: Start', sessionId: 'sess-1', linkKind: 'started' }), true);
    assert.equal(projects.recordPlanLink(project.id, { kind: 'plan', itemText: '', sessionId: 'sess-1', linkKind: 'started' }), false);
    read = projects.readProjectPlan(project.id);
    assert.deepEqual(
      read.links.map((l) => [l.file, l.itemText, l.sessionId, l.kind]),
      [['plan', 'Phase 1: Start', 'sess-1', 'started']],
    );
    assert.equal(projects.readProjectPlan('nope').error, 'Project not found');
  } finally {
    t.cleanup();
  }
});

test('the plan has no text: its tools and channels for one are gone, and hasPlan says it has phases', async () => {
  const t = setup();
  try {
    const { project } = await projects.createProject({ name: 'Texted' });
    for (const name of ['getPlanText', 'savePlanText', 'resolvePlanStraggler']) assert.equal(projects[name], undefined, name);
    assert.equal(projects.readProjectPlan(project.id).hasPlan, false);
    projects.applyPlanOps(project.id, [{ op: 'add_phase', text: 'Phase 1' }]);
    assert.equal(projects.readProjectPlan(project.id).hasPlan, true);
    const tools = projects.planTools();
    assert.deepEqual(Object.keys(tools).sort(), ['applyOps', 'read']);
    assert.deepEqual(Object.keys(tools.read(project.id)).sort(), ['ok', 'phases', 'todos']);
  } finally {
    t.cleanup();
  }
});
