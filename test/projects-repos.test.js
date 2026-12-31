// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// projects.ts: plan-mode plans, templates, the Git repositories and the .env files of a project.
const srcPaths = require('../testing/paths');
const { haveGit, tmpDir, rm, gitIn, makeRepo } = require('./helpers/projects-rig');
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { makeFakeDb, setup } = require('../testing/projects-fixture');

const projects = require(srcPaths.file('projects'));

test("adoptPlan turns a plan-mode plan into phases with their items, added after the plan's own", async () => {
  const t = setup();
  const plans = tmpDir('axiboard-plans-');
  try {
    projects.init({ db: t.db, log: { info() {}, error() {} }, buildProjectsFromCache: () => [], notifyRendererProjectsChanged() {}, plansDir: plans });
    fs.writeFileSync(
      path.join(plans, 'big-idea.md'),
      ['# Big idea', '', 'Why we do it.', '', '- a loose step', '', '## Context', 'Some text, no list.', '', '## Step 1: Build', '1. Tables', '2. Store', '   - [x] a sub-step done', '', '```sh', '- not a step', '```', '', '### [x] Step 2: Ship', '* Release', ''].join('\n'),
    );
    const { project } = await projects.createProject({ name: 'Adopter' });
    projects.applyPlanOps(project.id, [{ op: 'add_phase', text: 'Own phase' }]);
    assert.match(projects.adoptPlan(project.id, 'missing.md').error, /no longer exists/);
    assert.deepEqual(projects.adoptPlan(project.id, '../big-idea.md'), { ok: true, phases: 3 }, 'basename only');
    assert.deepEqual(
      projects.readProjectPlan(project.id).plan.phases.map((p) => [p.title, p.headingDone, p.items.map((i) => [i.text, i.done])]),
      [
        ['Own phase', null, []],
        ['Big idea', null, [['a loose step', false]]],
        [
          'Step 1: Build',
          null,
          [
            ['Tables', false],
            ['Store', false],
            ['a sub-step done', true],
          ],
        ],
        ['Step 2: Ship', true, [['Release', false]]],
      ],
    );
    assert.equal(fs.existsSync(path.join(project.root, 'plan.md')), false, 'no file');
    fs.writeFileSync(path.join(plans, 'prose.md'), '# Prose\n\nOnly words.\n');
    assert.match(projects.adoptPlan(project.id, 'prose.md').error, /no steps/);
  } finally {
    rm(plans);
    t.cleanup();
  }
});

test('templates: listed from the bundled folder, applied with tokens, tracks created, rules appended', async () => {
  const t = setup();
  const bundled = path.join(__dirname, '..', 'templates');
  try {
    projects.init({
      db: t.db,
      log: { info() {}, error() {} },
      buildProjectsFromCache: () => [],
      notifyRendererProjectsChanged() {},
      templatesDir: bundled,
      isHarnessId: (id) => id === 'claude' || id === 'codex',
    });
    const listed = projects.listTemplates();
    assert.equal(listed.dir, bundled);
    assert.deepEqual(
      listed.templates.map((x) => x.kind),
      ['customer', 'feature', 'research'],
    );
    assert.deepEqual(
      listed.templates.find((x) => x.kind === 'feature').tracks.map((x) => x.name),
      ['Plan', 'Build', 'Review'],
    );

    assert.match((await projects.createProject({ name: 'x', template: 'nope' })).error, /Unknown template/);
    assert.match((await projects.createProject({ name: 'x', template: '../etc' })).error, /Unknown template/);

    const { project } = await projects.createProject({ name: 'Onboarding flow', template: 'customer' });
    assert.deepEqual(
      project.tracks.map((x) => x.name),
      ['Discovery', 'Proposal', 'Build'],
    );
    assert.deepEqual(
      project.tracks.map((x) => x.cwd),
      [null, null, null],
      'template tracks start in the project folder',
    );
    const brief = fs.readFileSync(path.join(project.root, 'CLAUDE.md'), 'utf8');
    assert.ok(brief.startsWith('<!-- axiboard:managed -->'), 'the managed block leads');
    assert.ok(brief.includes('\n# Onboarding flow\n'), 'title from the project name');
    assert.ok(brief.includes('## How this project works'), 'template text kept');
    assert.ok(brief.includes(`Project folder: ${project.root}`), 'root token filled in');
    assert.ok(!brief.includes('{{'), 'no tokens left');
    assert.ok(brief.includes('## Working rules'), 'rules still appended');
    assert.ok(brief.includes('## Attached folders'), 'folder list still there');
    assert.equal(fs.readFileSync(path.join(project.root, 'AGENTS.md'), 'utf8'), brief);
    assert.ok(fs.readFileSync(path.join(project.root, 'contacts.md'), 'utf8').startsWith('# Contacts for Onboarding flow'));
    assert.ok(fs.existsSync(path.join(project.root, 'proposals', 'README.md')));
    assert.ok(!fs.existsSync(path.join(project.root, 'template.json')), 'metadata not copied');
    assert.ok(!fs.existsSync(path.join(project.root, 'plan.md')), 'still no plan until a session writes one');
  } finally {
    t.cleanup();
  }
});

test('templates are seeded once into a missing folder and never overwritten', () => {
  const dir = path.join(tmpDir('axiboard-tpl-'), 'templates');
  try {
    projects.init({ db: makeFakeDb(), log: { info() {}, error() {} }, buildProjectsFromCache: () => [], templatesDir: dir });
    const first = projects.listTemplates();
    assert.equal(first.templates.length, 3, 'seeded from the bundle');
    for (const name of ['agent-guide', 'agent-catalog']) assert.ok(!fs.existsSync(path.join(dir, name)), `${name} is not a template of a project`);
    fs.writeFileSync(path.join(dir, 'feature', 'CLAUDE.md'), '# {{name}}\n\nMine now.\n');
    fs.mkdirSync(path.join(dir, 'mine'));
    fs.writeFileSync(path.join(dir, 'mine', 'template.json'), JSON.stringify({ name: 'Mine', tracks: [{ name: 'Only', cli: 'codex' }] }));
    fs.mkdirSync(path.join(dir, 'broken'));
    fs.writeFileSync(path.join(dir, 'broken', 'template.json'), '{ not json');
    const second = projects.listTemplates();
    assert.deepEqual(
      second.templates.map((x) => x.name),
      ['Customer', 'Feature', 'Mine', 'Research'],
      'user template listed, broken one skipped',
    );
    assert.ok(fs.readFileSync(path.join(dir, 'feature', 'CLAUDE.md'), 'utf8').includes('Mine now.'), 'edit kept');
    assert.deepEqual(second.templates.find((x) => x.kind === 'mine').tracks, [{ name: 'Only', cli: 'codex' }]);
  } finally {
    rm(path.dirname(dir));
  }
});

test('projectsRoot expands ~ and falls back to ~/Axiboard', () => {
  const home = os.homedir();
  projects.init({ db: { getSetting: () => ({ projectsRoot: '~/Work/projects' }) }, buildProjectsFromCache: () => [] });
  assert.equal(projects.projectsRoot(), path.join(home, 'Work', 'projects'));
  projects.init({ db: { getSetting: () => ({}) }, buildProjectsFromCache: () => [] });
  assert.equal(projects.projectsRoot(), path.join(home, 'Axiboard'));
  projects.init({ db: { getSetting: () => null }, buildProjectsFromCache: () => [] });
  assert.equal(projects.projectsRoot(), path.join(home, 'Axiboard'));
});

test('folderGitStatus reads the live branch of an in-place repo and skips plain folders', { skip: !haveGit && 'git not installed' }, async () => {
  const t = setup();
  const repo = makeRepo();
  const plain = tmpDir('axiboard-plain-');
  try {
    const created = await projects.createProject({
      name: 'Live branch',
      folders: [
        { path: repo, mode: 'in-place' },
        { path: plain, mode: 'in-place' },
      ],
    });
    assert.equal(created.ok, true);

    const first = await projects.folderGitStatus(created.project.id);
    assert.equal(first.ok, true);
    assert.equal(first.byPath[repo].git, true);
    assert.equal(first.byPath[repo].branch, 'main');
    assert.equal(first.byPath[repo].dirty, false);
    assert.deepEqual(first.byPath[plain], { git: false });

    // The cache hides a change until it is forced or expires.
    gitIn(repo, 'checkout', '-q', '-b', 'topic');
    fs.writeFileSync(path.join(repo, 'notes.txt'), 'wip\n');
    assert.equal((await projects.folderGitStatus(created.project.id)).byPath[repo].branch, 'main');
    const forced = await projects.folderGitStatus(created.project.id, { force: true });
    assert.equal(forced.byPath[repo].branch, 'topic');
    assert.equal(forced.byPath[repo].dirty, true);

    await assert.rejects(projects.folderGitStatus('missing'), /not found/);
  } finally {
    rm(plain);
    rm(repo);
    t.cleanup();
  }
});

test('projectGitInfo and projectGitDiff expose read-only data for attached repositories only', { skip: !haveGit && 'git not installed' }, async () => {
  const t = setup();
  const repo = makeRepo();
  const other = makeRepo('axiboard-other-repo-');
  try {
    const created = await projects.createProject({
      name: 'Git details',
      folders: [{ path: repo, mode: 'in-place' }],
    });
    fs.writeFileSync(path.join(repo, 'README.md'), '# changed\n');

    const info = await projects.projectGitInfo(created.project.id);
    assert.equal(info.ok, true);
    assert.equal(info.repositories.length, 1);
    assert.equal(info.repositories[0].path, repo);
    assert.equal(info.repositories[0].changes[0].path, 'README.md');

    const diff = await projects.projectGitDiff(created.project.id, repo, 'README.md');
    assert.equal(diff.ok, true);
    assert.match(diff.diff, /[+]# changed/);

    await assert.rejects(projects.projectGitDiff(created.project.id, other, 'README.md'), /not attached/);
  } finally {
    rm(other);
    rm(repo);
    t.cleanup();
  }
});

test('the project folder is a Git repository only with a .git of its own, and then comes first as "project"', { skip: !haveGit && 'git not installed' }, async () => {
  const t = setup();
  const repo = makeRepo();
  try {
    const { project } = await projects.createProject({ name: 'Own repo', folders: [{ path: repo, mode: 'in-place' }] });
    // Not a repository yet: only the attached folder, and the project folder is refused.
    assert.equal(projects.projectFolderGit(project.id).git, false);
    let info = await projects.projectGitInfo(project.id);
    assert.deepEqual(
      info.repositories.map((r) => r.path),
      [repo],
    );
    assert.deepEqual(info.projectFolder, { path: project.root, git: false }, 'the History offers git init from this');
    assert.throws(() => projects.requireGitFolder(project.id, project.root), /not attached/);
    assert.equal(fs.existsSync(path.join(project.root, '.gitignore')), false, 'nothing is written while it is not a repository');

    const init = await projects.initProjectGit(project.id);
    assert.equal(init.ok, true);
    assert.equal(projects.projectFolderGit(project.id).git, true);
    assert.match((await projects.initProjectGit(project.id)).error, /already a Git repository/);

    info = await projects.projectGitInfo(project.id);
    assert.deepEqual(
      info.repositories.map((r) => r.path),
      [project.root, repo],
      'the project folder first, then the attached ones',
    );
    assert.deepEqual(info.projectFolder, { path: project.root, git: true });
    assert.equal(info.repositories[0].project, true);
    assert.equal(info.repositories[0].label, 'project');
    assert.equal(info.repositories[0].git, true);
    assert.equal(info.repositories[1].project, undefined);
    assert.equal(info.repositories[1].label, undefined);

    // Every Git call of the tab takes it: a diff of one of its files.
    assert.equal(projects.requireGitFolder(project.id, project.root).project, true);
    assert.throws(() => projects.requireAttachedFolder(project.id, project.root), /not attached/, 'the Knowledge tab boundary is unchanged');
    gitIn(project.root, 'config', 'user.email', 'test@example.com');
    gitIn(project.root, 'config', 'user.name', 'Test');
    gitIn(project.root, 'add', 'CLAUDE.md');
    gitIn(project.root, 'commit', '-q', '-m', 'brief');
    fs.appendFileSync(path.join(project.root, 'CLAUDE.md'), '\nchanged\n');
    const diff = await projects.projectGitDiff(project.id, project.root, 'CLAUDE.md');
    assert.equal(diff.ok, true);
    assert.match(diff.diff, /[+]changed/);
  } finally {
    rm(repo);
    t.cleanup();
  }
});

test('initProjectGit keeps a .gitignore block for local.sh, repos/ and the attached folders inside the project folder', { skip: !haveGit && 'git not installed' }, async () => {
  const t = setup();
  try {
    const { project } = await projects.createProject({ name: 'Ignored' });
    fs.writeFileSync(path.join(project.root, '.gitignore'), 'node_modules/\n!local.sh\n');
    assert.equal((await projects.initProjectGit(project.id)).ok, true);
    const first = fs.readFileSync(path.join(project.root, '.gitignore'), 'utf8');
    const lines = first.split('\n');
    assert.match(lines[0], /^# axiboard:managed start/);
    assert.ok(lines.includes('/local.sh'));
    assert.ok(lines.includes('/local.env.sh'));
    assert.ok(lines.includes('/repos/'));
    assert.ok(lines.includes('# axiboard:managed end'));
    assert.ok(first.endsWith('\nnode_modules/\n!local.sh\n'), "the user's rules stay, after the block, so they can take a file back");
    assert.equal(gitIn(project.root, 'check-ignore', 'local.sh', 'repos/x/file').split('\n').length, 1, 'repos/ is ignored, local.sh taken back by the user');

    // Read again: unchanged. A folder attached inside the project folder joins the block.
    await projects.projectGitInfo(project.id);
    assert.equal(fs.readFileSync(path.join(project.root, '.gitignore'), 'utf8'), first);
    const inner = path.join(project.root, 'code', 'app');
    fs.mkdirSync(inner, { recursive: true });
    gitIn(inner, 'init', '-q');
    t.db.upsertProjectFolder({ projectId: project.id, path: inner, mode: 'in-place', sortOrder: 1 });
    await projects.projectGitInfo(project.id);
    const second = fs.readFileSync(path.join(project.root, '.gitignore'), 'utf8');
    assert.ok(second.split('\n').includes('/code/app/'));
    assert.equal(second.split('# axiboard:managed start').length, 2, 'one block');
    assert.ok(second.endsWith('\nnode_modules/\n!local.sh\n'));
  } finally {
    t.cleanup();
  }
});

test("a project folder inside another repository is not one of the Git tab's repositories", { skip: !haveGit && 'git not installed' }, async () => {
  const t = setup();
  try {
    gitIn(t.root, 'init', '-q');
    const { project } = await projects.createProject({ name: 'Inside' });
    assert.equal(projects.projectFolderGit(project.id).git, false);
    assert.deepEqual((await projects.projectGitInfo(project.id)).repositories, []);
    assert.throws(() => projects.requireGitFolder(project.id, project.root), /not attached/);
    await assert.rejects(projects.projectGitDiff(project.id, project.root, 'CLAUDE.md'), /not attached/);
    // Put under Git of its own, it is one.
    assert.equal((await projects.initProjectGit(project.id)).ok, true);
    assert.deepEqual(
      (await projects.projectGitInfo(project.id)).repositories.map((r) => r.path),
      [project.root],
    );
  } finally {
    t.cleanup();
  }
});

test('a project folder also attached is listed once, as the attached folder', { skip: !haveGit && 'git not installed' }, async () => {
  const t = setup();
  try {
    const { project } = await projects.createProject({ name: 'Both' });
    gitIn(project.root, 'init', '-q');
    t.db.upsertProjectFolder({ projectId: project.id, path: project.root, mode: 'in-place', sortOrder: 0 });
    const info = await projects.projectGitInfo(project.id);
    assert.deepEqual(
      info.repositories.map((r) => [r.path, r.label]),
      [[project.root, 'project']],
    );
  } finally {
    t.cleanup();
  }
});

test('editPlanItem rewrites a todo and keeps its tick and its place', async () => {
  const t = setup();
  try {
    const { project } = await projects.createProject({ name: 'Edited' });
    assert.match(projects.editPlanItem(project.id, { kind: 'todos', lineNo: 0 }, 'x').error, /not a checkbox/);
    assert.equal(projects.appendPlanItem(project.id, 'todos', 'Call back').ok, true);
    assert.equal(projects.appendPlanItem(project.id, 'todos', 'Send invoice').ok, true);
    let read = projects.readProjectPlan(project.id);
    const first = read.todos[0];
    assert.equal(projects.setPlanItem(project.id, { kind: 'todos', lineNo: first.line }, true).ok, true);

    const edited = projects.editPlanItem(project.id, { kind: 'todos', lineNo: first.line }, '  Call the client back ');
    assert.equal(edited.ok, true);
    assert.equal(edited.text, 'Call the client back');
    assert.equal(edited.previous, 'Call back');
    read = projects.readProjectPlan(project.id);
    assert.deepEqual(
      read.todos.map((x) => [x.text, x.done]),
      [
        ['Call the client back', true],
        ['Send invoice', false],
      ],
      'text changes, tick and order stay',
    );

    assert.match(projects.editPlanItem(project.id, { kind: 'todos', lineNo: first.line }, '   ').error, /Nothing/);
    assert.match(projects.editPlanItem(project.id, { kind: 'notes', lineNo: 0 }, 'x').error, /Unknown file/);
  } finally {
    t.cleanup();
  }
});

test('listEnvFiles finds .env and .env.*, sorted, samples excluded from the default pick', () => {
  const dir = tmpDir('axiboard-env-');
  try {
    assert.deepEqual(projects.listEnvFiles(dir), [], 'a folder with no .env has none');
    fs.writeFileSync(path.join(dir, '.env'), 'A=1\n');
    fs.writeFileSync(path.join(dir, '.env.local'), 'B=2\n');
    fs.writeFileSync(path.join(dir, '.env.example'), 'A=\n');
    fs.writeFileSync(path.join(dir, 'env'), 'not one\n');
    fs.writeFileSync(path.join(dir, '.environment'), 'not one either\n');
    fs.mkdirSync(path.join(dir, '.env.d'));

    assert.deepEqual(projects.listEnvFiles(dir), ['.env', '.env.example', '.env.local'], 'files only, sorted, nothing that merely starts with .env');
    assert.deepEqual(projects.defaultEnvSelection(dir), ['.env', '.env.local'], 'a sample is listed but not ticked');
    assert.deepEqual(projects.listEnvFiles(path.join(dir, 'nope')), [], 'a missing folder has none');
  } finally {
    rm(dir);
  }
});

test('copyEnvFiles copies only the named files, never overwrites, ignores names the source lacks', () => {
  const source = tmpDir('axiboard-env-src-');
  const target = tmpDir('axiboard-env-dst-');
  try {
    fs.writeFileSync(path.join(source, '.env'), 'A=1\n');
    fs.writeFileSync(path.join(source, '.env.local'), 'B=2\n');
    fs.writeFileSync(path.join(source, '.env.test'), 'C=3\n');
    fs.writeFileSync(path.join(target, '.env.local'), 'KEEP=me\n');

    const result = projects.copyEnvFiles(source, target, ['.env', '.env.local', '../../secrets', '.env.missing']);
    assert.deepEqual(result.copied, ['.env']);
    assert.deepEqual(result.skipped, ['.env.local', '../../secrets', '.env.missing']);
    assert.equal(fs.readFileSync(path.join(target, '.env'), 'utf8'), 'A=1\n');
    assert.equal(fs.readFileSync(path.join(target, '.env.local'), 'utf8'), 'KEEP=me\n', 'an existing file is left alone');
    assert.equal(fs.existsSync(path.join(target, '.env.test')), false, 'a file that was not asked for is not copied');
    assert.deepEqual(projects.copyEnvFiles(source, target, []), { copied: [], skipped: [] });
  } finally {
    rm(source);
    rm(target);
  }
});

test('recursive env discovery and copying preserve paths and skip hidden directories, dependencies and symlinks', () => {
  const t = setup();
  const source = tmpDir('axiboard-env-src-');
  const target = tmpDir('axiboard-env-dst-');
  const outside = tmpDir('axiboard-env-outside-');
  const nested = path.join('apps', 'web', '.env');
  const sample = path.join('apps', 'web', '.env.example');
  try {
    for (const name of [nested, sample, 'node_modules/pkg/.env', 'apps/web/node_modules/pkg/.env', '.git/.env', '.claude/worktrees/feature/backend/.env', 'apps/web/.hidden/.env', 'vendor/pkg/.env', '.venv/.env', 'venv/.env']) {
      fs.mkdirSync(path.dirname(path.join(source, name)), { recursive: true });
      fs.writeFileSync(path.join(source, name), 'A=1\n');
    }
    fs.writeFileSync(path.join(outside, '.env'), 'KEEP=me\n');
    fs.symlinkSync(outside, path.join(source, 'linked'), 'dir');
    fs.symlinkSync(path.join(outside, '.env'), path.join(source, '.env.link'));
    assert.deepEqual(projects.listEnvFiles(source), [nested, sample]);
    assert.deepEqual(projects.defaultEnvSelection(source), [nested]);
    const hiddenEnv = path.join('.claude', 'worktrees', 'feature', 'backend', '.env');
    assert.deepEqual(projects.copyEnvFiles(source, target, [hiddenEnv]), { copied: [], skipped: [hiddenEnv] });
    assert.equal(fs.existsSync(path.join(target, '.claude')), false);
    assert.deepEqual(projects.copyEnvFiles(source, target, [nested]), { copied: [nested], skipped: [] });
    assert.equal(fs.readFileSync(path.join(target, nested), 'utf8'), 'A=1\n');
    assert.equal(fs.existsSync(path.join(target, sample)), false);
    assert.deepEqual(projects.copyEnvFiles(source, target, [nested]), { copied: [], skipped: [nested] });

    fs.rmSync(path.join(target, 'apps'), { recursive: true });
    fs.symlinkSync(outside, path.join(target, 'apps'), 'dir');
    assert.deepEqual(projects.copyEnvFiles(source, target, [nested]), { copied: [], skipped: [nested] });
    assert.equal(fs.existsSync(path.join(outside, 'web')), false);
    assert.equal(fs.readFileSync(path.join(outside, '.env'), 'utf8'), 'KEEP=me\n');
  } finally {
    rm(source);
    rm(target);
    rm(outside);
    t.cleanup();
  }
});

test('a new worktree gets the .env files the caller picked', { skip: !haveGit && 'git not installed' }, async () => {
  const t = setup();
  const repo = makeRepo('axiboard-repo-env-');
  try {
    fs.writeFileSync(path.join(repo, '.env'), 'TOKEN=abc\n');
    fs.writeFileSync(path.join(repo, '.env.local'), 'PORT=3000\n');
    fs.writeFileSync(path.join(repo, '.env.example'), 'TOKEN=\n');
    const nestedEnv = path.join('apps', 'web', '.env');
    fs.mkdirSync(path.dirname(path.join(repo, nestedEnv)), { recursive: true });
    fs.writeFileSync(path.join(repo, nestedEnv), 'NESTED=1\n');

    const created = await projects.createProject({
      name: 'Env Feature',
      folders: [{ path: repo, mode: 'worktree', copyEnv: ['.env', '.env.local', nestedEnv] }],
    });
    assert.equal(created.ok, true);
    assert.deepEqual(created.errors, []);
    const wt = created.project.folders[0];
    assert.equal(fs.readFileSync(path.join(wt.path, '.env'), 'utf8'), 'TOKEN=abc\n');
    assert.equal(fs.readFileSync(path.join(wt.path, '.env.local'), 'utf8'), 'PORT=3000\n');
    assert.equal(fs.readFileSync(path.join(wt.path, nestedEnv), 'utf8'), 'NESTED=1\n');
    assert.equal(fs.existsSync(path.join(wt.path, '.env.example')), false, 'an unticked file stays behind');

    // Attaching a second repo without copyEnv leaves its .env behind.
    const other = makeRepo('axiboard-repo-env2-');
    try {
      fs.writeFileSync(path.join(other, '.env'), 'X=1\n');
      const attached = await projects.attachFolder(created.project.id, { path: other, mode: 'worktree' });
      assert.equal(attached.ok, true);
      const wt2 = attached.project.folders.find((f) => f.sourcePath === path.resolve(other));
      assert.equal(fs.existsSync(path.join(wt2.path, '.env')), false, 'nothing is copied unless it was asked for');
      gitIn(other, 'worktree', 'remove', '--force', wt2.path);
    } finally {
      rm(other);
    }

    gitIn(repo, 'worktree', 'remove', '--force', wt.path);
  } finally {
    rm(repo);
    t.cleanup();
  }
});
