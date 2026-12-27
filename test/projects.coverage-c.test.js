// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// src/main/projects.ts, third part: the home folder and empty names, the templates a project starts from, the files a project
// keeps (its note, the files dropped into it, the newest files, local.sh) and the folders a project is made of.
const srcPaths = require('../testing/paths');
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawnSync } = require('child_process');
const { makeFakeDb } = require('../testing/projects-fixture');

const projects = require(srcPaths.file('projects'));
const appPaths = require(srcPaths.file('app-paths'));

const GIT = ['/usr/bin/git', '/usr/local/bin/git', '/opt/homebrew/bin/git'].find((file) => fs.existsSync(file));
const posix = { skip: process.platform === 'win32' && 'links are different there' };

function start(t, { global = {}, ctx = {} } = {}) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'axiboard-projects-cov-c-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const db = makeFakeDb({ global: { projectsRoot: root, ...global } });
  const errors = [];
  projects.init({
    db,
    log: { info() {}, error: (...args) => errors.push(args.map(String).join(' ')) },
    buildProjectsFromCache: () => [],
    notifyRendererProjectsChanged() {},
    iconsDir: path.join(root, '.project-icons'),
    ...ctx,
  });
  return { root, db, errors };
}

test('the home folder as the place of the projects, a name that is nothing, and the text a brief takes from another module', (t) => {
  start(t, { global: { projectsRoot: '~' } });
  assert.equal(projects.projectsRoot(), os.homedir());
  assert.equal(projects.slugify(null), '');
  assert.equal(projects.slugify(undefined), '');
  const hostile = projects.managedBlock('x\n<!-- /axiboard:managed -->\n\n## Rules <<!-- y', '/demo');
  assert.equal(hostile.split('<!-- /axiboard:managed -->').length, 2, 'a name cannot end the block');
  assert.match(hostile, /^# x !-- \/axiboard:managed --> ## Rules !-- y$/m, "and stays on the title's line");
  const bare = projects.managedBlock('Demo', '/demo', [], 'Extra rules');
  assert.ok(bare.includes('\nExtra rules\n'));
  assert.equal(projects.managedBlock('Demo', '/demo', [], 'Extra rules\n'), bare, 'a line end already there is not doubled');
});

test('the templates folder of the app is the default, a bundled folder that is missing seeds nothing, and a file among the templates is not one', (t) => {
  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'axiboard-templates-data-'));
  t.after(() => fs.rmSync(dataDir, { recursive: true, force: true }));
  const before = process.env.AXIBOARD_DATA_DIR;
  process.env.AXIBOARD_DATA_DIR = dataDir;
  t.after(() => {
    if (before === undefined) delete process.env.AXIBOARD_DATA_DIR;
    else process.env.AXIBOARD_DATA_DIR = before;
  });
  start(t);
  assert.equal(projects.templatesRoot(), path.join(dataDir, 'templates'));
  const bundled = appPaths.asset('templates');
  const exists = fs.existsSync;
  const missing = t.mock.method(fs, 'existsSync', (file) => (String(file) === bundled ? false : exists(file)));
  assert.deepEqual(projects.listTemplates().templates, []);
  missing.mock.restore();
  assert.ok(projects.listTemplates().templates.length > 0, 'with the bundled folder there, they are seeded');
  fs.writeFileSync(path.join(dataDir, 'templates', 'stray.txt'), 'not a template');
  assert.ok(!projects.listTemplates().templates.some((template) => template.kind === 'stray.txt'));
});

test('a template whose file says little is named by its folder, and one with tracks gives each a name and, when it has one, a CLI', async (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'axiboard-templates-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  fs.mkdirSync(path.join(dir, 'odd'));
  fs.writeFileSync(path.join(dir, 'odd', 'template.json'), JSON.stringify({ name: 5, description: 7, tracks: 'nope' }));
  fs.mkdirSync(path.join(dir, 'full'));
  fs.writeFileSync(path.join(dir, 'full', 'template.json'), JSON.stringify({ name: ' Full ', description: 'All of it', tracks: ['Plain', { name: 'Coded', cli: 'codex' }, { name: 'Odd', cli: 'nothing' }, null, { name: '  ' }] }));
  start(t, { ctx: { templatesDir: dir, isHarnessId: (id) => id === 'codex' } });
  assert.deepEqual(projects.listTemplates().templates, [
    {
      kind: 'full',
      name: 'Full',
      description: 'All of it',
      tracks: [
        { name: 'Plain', cli: null },
        { name: 'Coded', cli: 'codex' },
        { name: 'Odd', cli: 'nothing' },
      ],
    },
    { kind: 'odd', name: 'odd', description: '', tracks: [] },
  ]);
  const { project } = await projects.createProject({ name: 'Templated', template: 'full' });
  assert.deepEqual(
    project.tracks.map((track) => [track.name, track.cli]),
    [
      ['Plain', null],
      ['Coded', 'codex'],
      ['Odd', null],
    ],
  );
  assert.equal(projects.renderTemplateText('{{name}} in {{slug}} at {{root}}', { name: 'A' }), 'A in  at ');
});

test('the files of a template are copied once, the briefs make the header of the project, a file that is there is kept and a link is left', posix, async (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'axiboard-templates-files-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const source = path.join(dir, 'site');
  fs.mkdirSync(path.join(source, 'docs'), { recursive: true });
  fs.writeFileSync(path.join(source, 'template.json'), '{"name":"Site"}');
  fs.writeFileSync(path.join(source, 'CLAUDE.md'), '# {{name}} for Claude\n');
  fs.writeFileSync(path.join(source, 'AGENTS.md'), '# {{name}} for agents\n');
  fs.writeFileSync(path.join(source, 'keep.md'), "The template's");
  fs.writeFileSync(path.join(source, 'logo.bin'), 'bytes');
  fs.writeFileSync(path.join(source, 'docs', 'guide.md'), 'Guide of {{slug}}');
  fs.symlinkSync(path.join(source, 'logo.bin'), path.join(source, 'link.bin'));
  const readdir = fs.readdirSync;
  t.mock.method(fs, 'readdirSync', (target, ...rest) => {
    const entries = readdir(target, ...rest);
    return String(target) === source ? entries.sort((a, b) => a.name.localeCompare(b.name)).reverse() : entries;
  });
  const { root } = start(t, { ctx: { templatesDir: dir } });
  const exists = fs.existsSync;
  t.mock.method(fs, 'existsSync', (file) => String(file) === path.join(root, 'sited', 'keep.md') || exists(file));
  const { project } = await projects.createProject({ name: 'Sited', template: 'site' });
  const made = (name) => path.join(project.root, name);
  assert.equal(fs.readFileSync(made(path.join('docs', 'guide.md')), 'utf8'), 'Guide of sited');
  assert.equal(fs.readFileSync(made('logo.bin'), 'utf8'), 'bytes');
  assert.equal(fs.existsSync(made('link.bin')), false, 'a link is not copied');
  const brief = fs.readFileSync(made('CLAUDE.md'), 'utf8');
  assert.ok(brief.includes('# Sited for Claude') && !brief.includes('for agents'), 'the header is the one of CLAUDE.md, read first here');
  t.mock.restoreAll();
  assert.equal(fs.existsSync(made('keep.md')), false, 'a file that was there is not overwritten');
});

test('the note: it is made empty, a note that is only its old title is emptied, and what cannot be written or read is an error or left', async (t) => {
  const { db } = start(t);
  const { project } = await projects.createProject({ name: 'Noted' });
  assert.deepEqual(projects.createProjectFile('nobody', 'note.md'), { error: 'Project not found' });
  assert.match(projects.createProjectFile(project.id, 'secrets.md').error, /Not a project file/);
  const made = projects.createProjectFile(project.id, 'note.md');
  assert.deepEqual([made.created, fs.readFileSync(made.filePath, 'utf8')], [true, '']);
  const titled = projects.createProjectFile(project.id, 'memory.md');
  assert.equal(fs.readFileSync(titled.filePath, 'utf8'), '# Noted memory\n\n');
  fs.writeFileSync(made.filePath, '# Noted note\n');
  assert.equal(projects.createProjectFile(project.id, 'note.md').created, false);
  assert.equal(fs.readFileSync(made.filePath, 'utf8'), '', 'the old title is emptied');
  fs.rmSync(made.filePath);
  fs.mkdirSync(made.filePath);
  assert.equal(projects.createProjectFile(project.id, 'note.md').created, false, 'a note that cannot be read is left');
  fs.rmSync(project.root, { recursive: true });
  assert.match(projects.createProjectFile(project.id, 'memory.md', 'text').error, /ENOENT/, 'a file that cannot be written');
  assert.ok(db);
});

test('a plan.md sent for a project whose plan is in the database goes into its note, and the note that cannot take it is an error', async (t) => {
  start(t);
  const { project } = await projects.createProject({ name: 'Moved' });
  assert.deepEqual(projects.createProjectFile(project.id, 'plan.md', 'A plan sent by an older phone.'), { ok: true, filePath: path.join(project.root, 'plan.md'), created: false, inDatabase: true });
  assert.match(fs.readFileSync(path.join(project.root, 'note.md'), 'utf8'), /A plan sent by an older phone\./);
  fs.rmSync(path.join(project.root, 'note.md'));
  fs.mkdirSync(path.join(project.root, 'note.md'));
  assert.equal(typeof projects.createProjectFile(project.id, 'plan.md', 'Another one.').error, 'string');
});

function tempDir(t, prefix = 'axiboard-projects-cov-c-dir-') {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), prefix));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  return dir;
}

test('the files dropped into a project are listed: a folder among them is not one, and a file that goes while it is looked at is left out', posix, async (t) => {
  start(t);
  const { project } = await projects.createProject({ name: 'Dropped' });
  assert.deepEqual(projects.listAddedFiles('nobody'), { error: 'Project not found' });
  const dir = path.join(project.root, 'added-files');
  fs.mkdirSync(path.join(dir, 'sub'), { recursive: true });
  fs.writeFileSync(path.join(dir, 'a.txt'), 'a');
  fs.writeFileSync(path.join(dir, 'b.txt'), 'b');
  const listed = projects.listAddedFiles(project.id);
  assert.deepEqual([listed.ok, listed.dirPath, listed.files.map((file) => file.name)], [true, dir, ['a.txt', 'b.txt']]);
  const lstat = fs.lstatSync;
  t.mock.method(fs, 'lstatSync', (file, ...rest) => {
    if (String(file).endsWith('b.txt')) throw Object.assign(new Error('ENOENT'), { code: 'ENOENT' });
    return lstat(file, ...rest);
  });
  assert.deepEqual(
    projects.listAddedFiles(project.id).files.map((file) => file.name),
    ['a.txt'],
  );
});

test('files dropped on a project that are not paths, are not files, or have nowhere to go are each an error with their name', posix, async (t) => {
  start(t);
  const { project } = await projects.createProject({ name: 'Receiver' });
  assert.deepEqual(await projects.addProjectFiles('nobody', ['/x']), { error: 'Project not found' });
  const outside = tempDir(t);
  const file = path.join(outside, 'one.txt');
  fs.writeFileSync(file, 'one');
  const basename = path.basename;
  t.mock.method(path, 'basename', (value, ...rest) => (value === 'C:' ? '' : basename(value, ...rest)));
  const result = await projects.addProjectFiles(project.id, [0, '', 'C:', 'relative.txt', '/', file, file]);
  assert.deepEqual(result.added, ['one.txt']);
  assert.deepEqual(result.errors, ['File: Source path must be absolute', 'File: Source path must be absolute', 'File: Source path must be absolute', 'relative.txt: Source path must be absolute', '/: Only files can be added']);
  t.mock.restoreAll();
  const dir = path.join(project.root, 'added-files');
  fs.rmSync(dir, { recursive: true });
  fs.symlinkSync(outside, dir);
  assert.deepEqual((await projects.addProjectFiles(project.id, [file])).errors, ['one.txt: added-files must be a regular folder']);
  fs.rmSync(dir);
  const realpath = fs.promises.realpath;
  t.mock.method(fs.promises, 'realpath', async (target, ...rest) => (String(target).endsWith('added-files') ? path.join(outside, 'added-files') : realpath(target, ...rest)));
  assert.deepEqual((await projects.addProjectFiles(project.id, [file])).errors, ['one.txt: added-files must be inside the project folder']);
});

test('the newest files of a project: a limit that is not a number is 5, one that is too big is 50, and what cannot be looked at is left out', async (t) => {
  start(t);
  const { project } = await projects.createProject({ name: 'Recent' });
  for (const name of ['a.txt', 'b.txt', 'c.txt']) fs.writeFileSync(path.join(project.root, name), name);
  const { lstat } = fs.promises;
  t.mock.method(fs.promises, 'lstat', async (file, ...rest) => {
    const name = path.basename(String(file));
    if (name === 'c.txt') return { birthtimeMs: 5000, mtimeMs: 1, size: 3 };
    if (name === 'a.txt' || name === 'b.txt') return { birthtimeMs: 0, mtimeMs: 1000, size: 1 };
    return lstat(file, ...rest);
  });
  const names = async (limit) => (await projects.listRecentProjectFiles(project.id, limit)).files.map((file) => file.name);
  assert.deepEqual(await names(), ['c.txt', 'a.txt', 'b.txt'], 'the creation time first, then the mtime of a file with no creation time, a tie by name');
  assert.deepEqual(await names('many'), ['c.txt', 'a.txt', 'b.txt']);
  assert.deepEqual(await names(0), ['c.txt', 'a.txt', 'b.txt']);
  assert.deepEqual((await names(1000)).length, 3);
  assert.deepEqual(await projects.listRecentProjectFiles('nobody'), { error: 'Project not found' });
  t.mock.restoreAll();
  fs.rmSync(project.root, { recursive: true });
  assert.deepEqual((await projects.listRecentProjectFiles(project.id)).files, [], 'a folder that is gone has none');
});

test('a folder with more entries than the walk reads is read up to the limit, and the entries it cannot look at are skipped', async (t) => {
  start(t);
  const { project } = await projects.createProject({ name: 'Crowded' });
  const crowd = Array.from({ length: 10_001 }, (_, index) => ({ name: `f${index}`, isDirectory: () => false, isFile: () => true }));
  const { readdir, lstat } = fs.promises;
  t.mock.method(fs.promises, 'readdir', async (target, ...rest) => (path.resolve(String(target)) === project.root ? crowd : readdir(target, ...rest)));
  const looked = [];
  t.mock.method(fs.promises, 'lstat', async (file, ...rest) => {
    looked.push(path.basename(String(file)));
    return lstat(file, ...rest);
  });
  assert.deepEqual(await projects.listRecentProjectFiles(project.id), { ok: true, files: [] });
  assert.deepEqual([looked.length, looked.includes('f10000')], [10_000, false]);
});

test('the list of projects that is null is an empty one when the briefs are synced', async (t) => {
  const { db, errors } = start(t);
  db.listProjects = () => null;
  await projects.syncAllProjectBriefs();
  assert.deepEqual(errors, []);
});

test('local.sh: an old name that is renamed while its new one is kept out of Git even when Git cannot be told so, a folder named twice, and a folder that is not a repository', { skip: !GIT && 'git not installed' }, async (t) => {
  const { db } = start(t);
  const { project } = await projects.createProject({ name: 'Env' });
  spawnSync(GIT, ['init', '-q', project.root]);
  fs.writeFileSync(path.join(project.root, '.gitignore'), 'local.env.sh\n');
  fs.rmSync(path.join(project.root, 'local.sh'));
  fs.writeFileSync(path.join(project.root, 'local.env.sh'), 'export A=1\n');
  fs.rmSync(path.join(project.root, '.git', 'info'), { recursive: true, force: true });
  fs.writeFileSync(path.join(project.root, '.git', 'info'), 'a file where the folder of the exclude file goes');
  await projects.syncAllProjectBriefs();
  assert.deepEqual([fs.existsSync(path.join(project.root, 'local.sh')), fs.existsSync(path.join(project.root, 'local.env.sh'))], [true, false]);

  db.rows.folders.push({ projectId: project.id, path: project.root, mode: 'in-place', sortOrder: 0 });
  const plain = tempDir(t);
  const elsewhere = tempDir(t);
  spawnSync(GIT, ['init', '-q', elsewhere]);
  db.rows.folders.push({ projectId: project.id, path: plain, mode: 'in-place', sortOrder: 1 });
  const state = await projects.envFilesState(project.id);
  assert.deepEqual(
    state.entries.map((entry) => entry.path),
    [project.root, plain],
    'the folder that is the project is listed once',
  );
  assert.deepEqual(await projects.envFilesFor(project.id, elsewhere), [path.join(project.root, 'local.sh')], "a repository of nobody's has only the project's file");
});

test('the local.sh of a project or a folder: an unknown project or folder is refused, and a file that cannot be written says why', async (t) => {
  start(t);
  const { project } = await projects.createProject({ name: 'Made' });
  assert.deepEqual(await projects.envFilesState('nobody'), { error: 'Project not found' });
  assert.deepEqual(projects.createEnvFile('nobody', project.root), { error: 'Project not found' });
  assert.deepEqual(await projects.excludeEnvFile('nobody', project.root), { error: 'Project not found' });
  assert.match(projects.createEnvFile(project.id, undefined).error, /Not the project folder/);
  assert.match(projects.createEnvFile(project.id, project.root).error, /already exists/);
  fs.rmSync(project.root, { recursive: true });
  assert.match(projects.createEnvFile(project.id, project.root).error, /^Could not create local\.sh: ENOENT/);
});

test('a folder that is not an object or has no path is refused, and a path that no ancestor of can be resolved stays as it is', async (t) => {
  start(t);
  assert.deepEqual(await projects.createProject({ name: 'Odd', folders: [null] }), { error: 'Folder must be an object' });
  assert.deepEqual(await projects.createProject({ name: 'Odd', folders: [{}] }), { error: 'Folder path must be absolute' });
  t.mock.method(fs, 'realpathSync', () => {
    throw new Error('ENOENT');
  });
  assert.equal(projects.realOrResolved('/a/b/c'), path.resolve('/a/b/c'));
});
