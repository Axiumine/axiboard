// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// projects.ts: tracks, the brief, local.sh and the environment files of folders.
const srcPaths = require('../testing/paths');
const { haveGit, tmpDir, rm, gitIn, makeRepo } = require('./helpers/projects-rig');
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { setup } = require('../testing/projects-fixture');

const projects = require(srcPaths.file('projects'));

test('updateTrack and deleteTrack; deleting keeps sessions in the project', async () => {
  const t = setup();
  try {
    const { project } = await projects.createProject({ name: 'Feature' });
    const { track } = projects.createTrack(project.id, { name: 'Build' });
    assert.equal(projects.updateTrack('nope', { name: 'x' }).error, 'Track not found');
    assert.match(projects.updateTrack(track.id, { name: ' ' }).error, /name/i);
    assert.match(projects.updateTrack(track.id, { cwd: os.tmpdir() }).error, /inside/);
    assert.equal(projects.updateTrack(track.id, { status: 'later' }).error, 'Unknown status: later');
    const updated = projects.updateTrack(track.id, { name: 'Build v2', status: 'done', cwd: project.root, cli: '' }).track;
    assert.equal(updated.name, 'Build v2');
    assert.equal(updated.status, 'done');
    assert.equal(updated.cwd, project.root);
    assert.equal(updated.cli, null);

    projects.assignSession('s1', project.id, track.id);
    projects.assignSession('s2', project.id, null);
    const removed = projects.deleteTrack(track.id);
    assert.equal(removed.ok, true);
    assert.equal(removed.projectId, project.id);
    assert.deepEqual(t.db.rows.meta.get('s1'), { projectId: project.id, trackId: null }, 'session stays in the project');
    assert.deepEqual(t.db.rows.meta.get('s2'), { projectId: project.id, trackId: null });
    assert.equal(projects.deleteTrack(track.id).error, 'Track not found');
  } finally {
    t.cleanup();
  }
});

test('the brief uses absolute paths and keeps its attached-folder list current', async () => {
  const t = setup();
  try {
    const a = tmpDir('axiboard-repo-a-');
    const b = tmpDir('axiboard-repo-b-');
    try {
      const { project } = await projects.createProject({ name: 'Feature', folders: [{ path: a }] });
      const claudeMd = path.join(project.root, 'CLAUDE.md');
      const agentsMd = path.join(project.root, 'AGENTS.md');
      let brief = fs.readFileSync(claudeMd, 'utf8');
      assert.ok(brief.includes(`Project folder: ${project.root}`));
      assert.ok(brief.includes(path.join(project.root, 'note.md')), 'note path is absolute');
      assert.ok(!brief.includes('./'), 'no relative paths');
      assert.match(brief, /read_plan reads them/, 'the plan is read with the tools');
      assert.doesNotMatch(brief, /edit_plan/, 'the plan has no text to edit');
      assert.match(brief, /update_plan adds, ticks, edits, moves and deletes/);
      assert.match(brief, /The plan has no free text/);
      assert.match(brief, /Never create or edit plan\.md, plan-tracker\.md or todos\.md/, 'the old files are not written');
      assert.match(brief, /Without\n?\s*Axiboard's tools/, 'and not without the tools either');
      assert.match(brief, /only when the user brings up the plan/, 'not read unprompted');
      assert.match(brief, /not again before each task/, 'not re-read every turn');
      assert.ok(brief.includes(path.join(project.root, 'memory.md')), 'memory file named');
      assert.match(brief, /does not belong in the todos as well/, 'plan items are not duplicated as todos');
      assert.match(brief, /create it when you first need it/);
      assert.ok(brief.includes(`- ${path.resolve(a)}`), 'attached folder listed');
      assert.ok(brief.includes('read its own instructions'), "tells the agent to read the folder's own md");
      assert.equal(fs.readFileSync(agentsMd, 'utf8'), brief);

      // The user's own edits outside the managed block survive a resync.
      fs.writeFileSync(claudeMd, '# My own heading\nMy notes.\n\n' + brief, 'utf8');
      await projects.attachFolder(project.id, { path: b });
      brief = fs.readFileSync(claudeMd, 'utf8');
      assert.ok(brief.startsWith('# My own heading\nMy notes.'), 'user text kept');
      assert.ok(brief.includes(`- ${path.resolve(a)}`) && brief.includes(`- ${path.resolve(b)}`), 'both folders listed');
      assert.equal((brief.match(/<!-- axiboard:managed -->/g) || []).length, 1, 'one managed block');

      await projects.detachFolder(project.id, path.resolve(a));
      brief = fs.readFileSync(claudeMd, 'utf8');
      assert.ok(!brief.includes(`- ${path.resolve(a)}`));
      assert.ok(brief.includes(`- ${path.resolve(b)}`));

      // A brief whose block was deleted gets it back at the top, the user's
      // own text kept below it.
      fs.writeFileSync(agentsMd, '# Rewritten by hand\n', 'utf8');
      await projects.detachFolder(project.id, path.resolve(b));
      const agents = fs.readFileSync(agentsMd, 'utf8');
      assert.ok(agents.startsWith('<!-- axiboard:managed -->'), 'block restored at the top');
      assert.ok(agents.includes('No folders are attached yet'));
      assert.ok(agents.includes('# Rewritten by hand'), 'hand-written text kept');
    } finally {
      rm(a);
      rm(b);
    }
  } finally {
    t.cleanup();
  }
});

test('brief sync removes duplicates without losing user notes', async () => {
  const t = setup();
  try {
    const { project } = await projects.createProject({ name: 'Current title' });
    const current = projects.defaultBrief(project.name, project.root);
    for (const original of [current, current + current, current + 'My notes between blocks.\n' + current, current.replace(/\n/g, '\r\n')]) {
      for (const file of ['CLAUDE.md', 'AGENTS.md']) {
        fs.writeFileSync(path.join(project.root, file), 'My leading notes.\n' + original + 'My trailing notes.\n');
      }
      await projects.syncProjectBrief(project.id);
      for (const file of ['CLAUDE.md', 'AGENTS.md']) {
        const result = fs.readFileSync(path.join(project.root, file), 'utf8');
        assert.equal((result.match(/<!-- axiboard:managed -->/g) || []).length, 1);
        assert.equal((result.match(/<!-- \/axiboard:managed -->/g) || []).length, 1);
        assert.ok(result.includes(current));
        assert.ok(result.startsWith('My leading notes.\n'));
        assert.ok(result.includes('My trailing notes.'));
        if (original.includes('My notes between blocks.')) assert.ok(result.includes('My notes between blocks.'));
        await projects.syncProjectBrief(project.id);
        assert.equal(fs.readFileSync(path.join(project.root, file), 'utf8'), result, 'repeat sync is unchanged');
      }
    }
  } finally {
    t.cleanup();
  }
});

test('defaultCwd is validated, and detaching a folder resets cwds that pointed into it', async () => {
  const t = setup();
  try {
    const repo = tmpDir('axiboard-repo-');
    try {
      const { project } = await projects.createProject({ name: 'Feature', folders: [{ path: repo }] });
      assert.equal(project.defaultCwd, null, 'sessions start in the project folder by default');
      assert.match(projects.updateProject(project.id, { defaultCwd: os.tmpdir() }).error, /inside/);
      assert.equal(projects.updateProject(project.id, { defaultCwd: path.resolve(repo) }).project.defaultCwd, path.resolve(repo));
      assert.equal(projects.updateProject(project.id, { defaultCwd: '' }).project.defaultCwd, null);
      projects.updateProject(project.id, { defaultCwd: path.resolve(repo) });
      const { track } = projects.createTrack(project.id, { name: 'Build', cwd: path.resolve(repo) });
      const after = (await projects.detachFolder(project.id, path.resolve(repo))).project;
      assert.equal(after.defaultCwd, null, 'project default falls back to the project folder');
      assert.equal(after.tracks.find((x) => x.id === track.id).cwd, null, 'track falls back too');
    } finally {
      rm(repo);
    }
  } finally {
    t.cleanup();
  }
});

test('launchContext adds the project folder and every attached folder the cwd is not in', async () => {
  const t = setup();
  try {
    const a = tmpDir('axiboard-repo-a-');
    const b = tmpDir('axiboard-repo-b-');
    try {
      const { project } = await projects.createProject({ name: 'Feature', folders: [{ path: a }, { path: b }] });
      const A = path.resolve(a),
        B = path.resolve(b),
        R = project.root;
      assert.deepEqual(projects.launchContext(project.id, R).addDirs, [A, B], 'from the project folder: every repo');
      assert.deepEqual(projects.launchContext(project.id, A).addDirs, [R, B], 'from a repo: the project folder and the other repo');
      assert.deepEqual(projects.launchContext(project.id, path.join(A, 'sub', 'dir')).addDirs, [R, A, B], 'from inside a repo: the repo itself too, so the whole repo is editable');
      assert.deepEqual(projects.launchContext(project.id, '/somewhere/else').addDirs, [R, A, B]);
      assert.deepEqual(projects.launchContext(project.id, R).env, { CLAUDE_CODE_ADDITIONAL_DIRECTORIES_CLAUDE_MD: '1' });
      assert.equal(projects.launchContext(project.id, R).worktree, false);
      assert.equal(projects.launchContext('nope', R), null);

      const { project: bare } = await projects.createProject({ name: 'Bare' });
      assert.deepEqual(projects.launchContext(bare.id, bare.root), { addDirs: [], env: {}, worktree: false });

      assert.equal(projects.mergeAddDirs('', [A]), A);
      assert.equal(projects.mergeAddDirs(' /x , ' + A, [A, B]), `/x,${A},${B}`);
      assert.equal(projects.mergeAddDirs(undefined, []), '');
    } finally {
      rm(a);
      rm(b);
    }
  } finally {
    t.cleanup();
  }
});

test("a new project starts with local.sh; a template's own one is kept", async () => {
  const t = setup();
  const tplRoot = tmpDir('axiboard-tpl-');
  try {
    const { project } = await projects.createProject({ name: 'Env basics' });
    const text = fs.readFileSync(path.join(project.root, 'local.sh'), 'utf8');
    assert.equal(text, '#!/bin/bash\n\n\n');
    assert.equal(text.split('\n')[0], '#!/bin/bash', 'the shebang is the first line');

    fs.mkdirSync(path.join(tplRoot, 'withenv'));
    fs.writeFileSync(path.join(tplRoot, 'withenv', 'template.json'), JSON.stringify({ name: 'With env', tracks: [] }));
    fs.writeFileSync(path.join(tplRoot, 'withenv', 'local.sh'), '#!/bin/bash\nexport FROM_TEMPLATE=1\n');
    projects.init({ db: t.db, log: { info() {}, error() {} }, buildProjectsFromCache: () => [], notifyRendererProjectsChanged() {}, templatesDir: tplRoot });
    const { project: fromTemplate } = await projects.createProject({ name: 'Templated', template: 'withenv' });
    assert.equal(fs.readFileSync(path.join(fromTemplate.root, 'local.sh'), 'utf8'), '#!/bin/bash\nexport FROM_TEMPLATE=1\n');
  } finally {
    rm(tplRoot);
    t.cleanup();
  }
});

test('the startup pass gives an older project its local.sh and leaves an edited one alone', async () => {
  const t = setup();
  try {
    const { project: older } = await projects.createProject({ name: 'Older' });
    const { project: edited } = await projects.createProject({ name: 'Edited' });
    fs.rmSync(path.join(older.root, 'local.sh'));
    fs.writeFileSync(path.join(edited.root, 'local.sh'), '#!/bin/bash\nexport MINE=1\n');
    t.db.rows.projects.push({ id: 'gone', name: 'Gone', slug: 'gone', root: path.join(t.root, 'not-on-disk') });
    await projects.syncAllProjectBriefs();
    assert.equal(fs.readFileSync(path.join(older.root, 'local.sh'), 'utf8'), '#!/bin/bash\n\n\n');
    assert.equal(fs.readFileSync(path.join(edited.root, 'local.sh'), 'utf8'), '#!/bin/bash\nexport MINE=1\n');
    assert.ok(!fs.existsSync(path.join(t.root, 'not-on-disk')), 'a missing project folder is not made');
  } finally {
    t.cleanup();
  }
});

test("envFilesFor: the project folder loads only its own file, an attached folder the project's and then its own", async () => {
  const t = setup();
  const a = tmpDir('axiboard-repo-a-');
  const b = tmpDir('axiboard-repo-b-');
  const c = tmpDir('axiboard-repo-c-');
  try {
    const { project } = await projects.createProject({ name: 'Layers', folders: [{ path: a }, { path: b }, { path: c }] });
    const R = project.root;
    const env = (dir) => path.join(dir, 'local.sh');
    for (const dir of [a, b]) fs.writeFileSync(env(dir), '#!/bin/bash\n');
    fs.mkdirSync(path.join(R, 'notes'));
    fs.mkdirSync(path.join(a, 'src', 'deep'), { recursive: true });

    assert.deepEqual(await projects.envFilesFor(project.id, R), [env(R)], 'the project folder: only the project, even with three folders that have one');
    assert.deepEqual(await projects.envFilesFor(project.id, path.join(R, 'notes')), [env(R)], 'a plain folder inside the project folder');
    assert.deepEqual(await projects.envFilesFor(project.id, null), [env(R)], 'no cwd is the project folder');
    assert.deepEqual(await projects.envFilesFor(project.id, a), [env(R), env(a)], 'a folder: the project, then the folder');
    assert.deepEqual(await projects.envFilesFor(project.id, path.join(a, 'src', 'deep')), [env(R), env(a)], 'inside a folder');
    assert.deepEqual(await projects.envFilesFor(project.id, b), [env(R), env(b)]);
    assert.deepEqual(await projects.envFilesFor(project.id, c), [env(R)], 'a folder without a file: only the project');

    fs.rmSync(env(R));
    assert.deepEqual(await projects.envFilesFor(project.id, a), [env(a)], 'only the files that exist');
    assert.deepEqual(await projects.envFilesFor(project.id, R), []);
    assert.deepEqual(await projects.envFilesFor('nope', R), []);
  } finally {
    rm(a);
    rm(b);
    rm(c);
    t.cleanup();
  }
});

test("envFilesFor: a worktree under repos/ is a folder of its own; one made outside the repository uses the repository's file", { skip: !haveGit && 'git not installed' }, async () => {
  const t = setup();
  const repo = makeRepo();
  const source = makeRepo('axiboard-repo-src-');
  const outside = path.join(tmpDir('axiboard-wt-'), 'feature');
  try {
    const { project } = await projects.createProject({ name: 'Trees', folders: [{ path: repo }] });
    const { project: withWorktree } = await projects.createProject({ name: 'Checked out', folders: [{ path: source, mode: 'worktree' }] });
    const env = (dir) => path.join(dir, 'local.sh');
    fs.writeFileSync(env(repo), '#!/bin/bash\n');
    gitIn(repo, 'worktree', 'add', '-q', '-b', 'feature', outside);
    assert.deepEqual(await projects.envFilesFor(project.id, outside), [env(project.root), env(repo)], 'a worktree next to the repository');
    assert.deepEqual(await projects.envFilesFor(project.id, path.join(os.tmpdir(), 'axiboard-nowhere')), [env(project.root)], 'somewhere else: only the project');

    const wt = withWorktree.folders[0].path;
    assert.ok(wt.startsWith(path.join(withWorktree.root, 'repos')), 'checked out inside the project folder');
    fs.writeFileSync(env(wt), '#!/bin/bash\n');
    assert.deepEqual(await projects.envFilesFor(withWorktree.id, wt), [env(withWorktree.root), env(wt)]);
    assert.deepEqual(await projects.envFilesFor(withWorktree.id, withWorktree.root), [env(withWorktree.root)]);
  } finally {
    rm(path.dirname(outside));
    rm(repo);
    rm(source);
    t.cleanup();
  }
});

test("the Env tab's list, making a file with + and keeping it out of Git in this clone", { skip: !haveGit && 'git not installed' }, async () => {
  const t = setup();
  const repo = makeRepo();
  const plain = tmpDir('axiboard-plain-');
  try {
    const { project } = await projects.createProject({ name: 'Env tab', folders: [{ path: repo }, { path: plain }] });
    let state = await projects.envFilesState(project.id);
    assert.equal(state.fileName, 'local.sh');
    assert.deepEqual(
      state.entries.map((e) => [e.path, e.kind, e.exists, e.gitIgnored]),
      [
        [project.root, 'project', true, null],
        [repo, 'folder', false, false],
        [plain, 'folder', false, null],
      ],
    );

    const made = projects.createEnvFile(project.id, repo);
    assert.equal(made.ok, true);
    assert.equal(fs.readFileSync(made.filePath, 'utf8'), '#!/bin/bash\n\n\n');
    assert.match(projects.createEnvFile(project.id, repo).error, /already exists/);
    assert.match(projects.createEnvFile(project.id, os.tmpdir()).error, /Not the project folder/);
    assert.match(projects.createEnvFile('nope', repo).error, /Project not found/);

    const excluded = await projects.excludeEnvFile(project.id, repo);
    assert.equal(excluded.pattern, '/local.sh');
    await projects.excludeEnvFile(project.id, repo);
    const exclude = fs.readFileSync(path.join(repo, '.git', 'info', 'exclude'), 'utf8');
    assert.equal(exclude.split('\n').filter((line) => line === '/local.sh').length, 1, 'never twice');
    assert.equal(gitIn(repo, 'status', '--porcelain'), '', 'nothing to commit');
    state = await projects.envFilesState(project.id);
    assert.deepEqual(state.entries[1].exists, true);
    assert.deepEqual(state.entries[1].gitIgnored, true);
    assert.match((await projects.excludeEnvFile(project.id, '/elsewhere')).error, /Not the project folder/);
  } finally {
    rm(repo);
    rm(plain);
    t.cleanup();
  }
});

test('a local.env.sh (the old name) becomes local.sh, still out of Git, and an older phone still reads it', { skip: !haveGit && 'git not installed' }, async () => {
  const t = setup();
  const repo = makeRepo();
  try {
    const { project } = await projects.createProject({ name: 'Old env', folders: [{ path: repo }] });
    fs.rmSync(path.join(project.root, 'local.sh'));
    fs.writeFileSync(path.join(project.root, 'local.env.sh'), 'export A=project\n');
    fs.writeFileSync(path.join(repo, 'local.env.sh'), 'export A=repo\n');
    fs.appendFileSync(path.join(repo, '.git', 'info', 'exclude'), '/local.env.sh\n');

    await projects.syncAllProjectBriefs();
    assert.equal(fs.readFileSync(path.join(project.root, 'local.sh'), 'utf8'), 'export A=project\n');
    assert.equal(fs.readFileSync(path.join(repo, 'local.sh'), 'utf8'), 'export A=repo\n');
    assert.ok(!fs.existsSync(path.join(project.root, 'local.env.sh')) && !fs.existsSync(path.join(repo, 'local.env.sh')));
    assert.equal(gitIn(repo, 'status', '--porcelain'), '', 'still out of Git');
    assert.equal(projects.phoneEnvFilePath(repo, 'local.env.sh'), 'local.sh');
    assert.equal(projects.phoneEnvFilePath(repo, 'notes.md'), 'notes.md');

    fs.writeFileSync(path.join(repo, 'local.env.sh'), 'export A=again\n');
    await projects.syncAllProjectBriefs();
    assert.equal(fs.readFileSync(path.join(repo, 'local.sh'), 'utf8'), 'export A=repo\n', 'never over the new one');
    assert.equal(projects.phoneEnvFilePath(repo, 'local.env.sh'), 'local.env.sh', 'a real local.env.sh is that file');
  } finally {
    rm(repo);
    t.cleanup();
  }
});
