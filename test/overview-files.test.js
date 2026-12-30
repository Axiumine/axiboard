// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What the Overview reads of a project's folder (src/main/overview/folder-look.ts, readers/files.ts, recent-files.ts): a
// folder that cannot be opened is never taken for an empty one, nothing outside the project is read, and nothing that
// hangs holds the others back.
const { after, afterEach, mock, test } = require('node:test');
const assert = require('node:assert/strict');
const cp = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const paths = require('../testing/paths');

const main = (name) => require(paths.file(`src/main/${name}`));
const { entryIn, fileIn, hasEntry, holderOf, look, realPlaceOf, whyClosed } = main('overview/folder-look');
const { addedReader, briefReader, memoryFileReader, pinnedReader, PINNED_CHANGED, recentReader } = main('overview/readers/files');
const { noteReader } = main('overview/readers/project');
const { recentFilesIn } = main('recent-files');

const isWindows = process.platform === 'win32';
const base = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'axiboard-ov-files-')));
after(() => fs.rmSync(base, { recursive: true, force: true }));
afterEach(() => {
  mock.timers.reset();
  mock.restoreAll();
});

let made = 0;
/** A project's folder with these files; a time of its own for one written as [text, time]. */
function folderWith(files = {}) {
  made += 1;
  const root = path.join(base, `project-${made}`);
  fs.mkdirSync(root);
  for (const [name, content] of Object.entries(files)) {
    const [text, at] = [content].flat();
    fs.mkdirSync(path.dirname(path.join(root, name)), { recursive: true });
    fs.writeFileSync(path.join(root, name), text);
    if (at) fs.utimesSync(path.join(root, name), at, at);
  }
  return root;
}
const failing = (code) => async () => {
  throw Object.assign(new Error(`${code}: /somewhere/secret`), { code });
};
const settle = () =>
  new Promise((resolve) => {
    setImmediate(resolve);
  });
const valueOf = async (reader, project, tools = {}) => (await reader.read({ id: 'p1', folders: [], ...project }, tools)).value;

test('a folder says what is in it, or why it cannot be told', async () => {
  const root = folderWith({ 'a.txt': 'a' });
  assert.deepEqual(await look(root, async () => 'found'), { folder: root, found: 'found' });
  assert.deepEqual(await look(root, failing('EIO')), { folder: root, unread: 'EIO: /somewhere/secret' });
  const gone = path.join(root, 'gone');
  assert.deepEqual(await look(gone, async () => 1), { folder: gone, unread: 'The folder gone is not there.' });
  assert.deepEqual(await look(path.join(root, 'a.txt'), async () => 1), { folder: path.join(root, 'a.txt'), unread: 'The folder a.txt cannot be opened.' });
  assert.deepEqual([await whyClosed(root), await whyClosed(gone)], [null, null], 'one that is gone is not closed');
  mock.method(fs.promises, 'opendir', failing('EACCES'));
  assert.equal(await whyClosed(root), `The folder ${path.basename(root)} cannot be opened.`);
  assert.equal(await realPlaceOf(root), root, 'one that cannot be opened has a place all the same');
});

test('a folder that hangs is told after ten seconds, and is opened once for all who ask', async () => {
  mock.timers.enable({ apis: ['setTimeout'] });
  const opened = mock.method(fs.promises, 'opendir', () => new Promise(() => undefined));
  const away = path.join(base, 'away');
  const asked = [look(away, async () => 1), whyClosed(away), realPlaceOf(away)];
  await settle();
  mock.timers.tick(10_000);
  const late = 'The folder away did not answer within 10 seconds.';
  assert.deepEqual(await Promise.all(asked), [{ folder: away, unread: late }, late, null]);
  assert.equal(opened.mock.callCount(), 1);
});

test('only a disk that says there is no such file means that there is none', async () => {
  const root = folderWith({ 'a.txt': 'a', 'deep/down/b.txt': 'b' });
  assert.deepEqual([await hasEntry(root, 'a.txt'), await hasEntry(root, 'b.txt'), await hasEntry(path.join(root, 'a.txt'), 'b')], [true, false, false]);
  assert.equal(await holderOf(path.join(root, 'deep/down'), 'a.txt', false), root);
  assert.equal(await holderOf(path.join(root, 'deep/down'), 'a.txt', true), null);
  assert.equal(await holderOf(root, 'no such name anywhere', false), null);
  let code;
  mock.method(fs.promises, 'lstat', async () => failing(code)());
  for (code of ['EACCES', undefined]) {
    await assert.rejects(hasEntry(root, 'a.txt'), { message: `The folder ${path.basename(root)} cannot be opened.` });
  }
});

test('where a folder really is, or would be: the part of it that is there, else as it is written', async () => {
  const root = folderWith();
  fs.symlinkSync(root, path.join(base, 'linked'), 'junction');
  assert.equal(await realPlaceOf(path.join(base, 'linked', 'gone', 'src')), path.join(root, 'gone', 'src'));
  mock.method(fs, 'realpath', (_file, done) => done(new Error('no disk')));
  assert.equal(await realPlaceOf(path.join(base, 'linked', 'gone')), path.join(base, 'linked', 'gone'));
});

test('what leads out of the project is not read, and neither is what is not a file', { skip: isWindows }, async () => {
  const outside = folderWith({ 'secret.md': 'secret' });
  const root = folderWith({ 'docs/inside.md': 'inside' });
  const link = (to, name) => fs.symlinkSync(to, path.join(root, name));
  // nosemgrep: ajinabraham.njsscan.generic.hardcoded_secrets.node_secret -- a link to a made-up file outside the project, which must not be read
  link(path.join(outside, 'secret.md'), 'out.md');
  link(path.join(root, 'docs/inside.md'), 'in.md');
  link(path.join(root, 'nowhere'), 'broken.md');
  cp.execFileSync('/usr/bin/env', ['mkfifo', path.join(root, 'pipe.md')]);
  assert.equal(await entryIn(root, 'none.md'), null);
  assert.equal(await fileIn(root, 'none.md'), null);
  assert.equal((await fileIn(root, 'in.md')).file, path.join(root, 'docs/inside.md'));
  await assert.rejects(fileIn(root, 'out.md'), { message: `out.md leads out of the folder ${path.basename(root)}.` });
  await assert.rejects(fileIn(root, 'broken.md'), { message: 'broken.md cannot be read.' });
  await assert.rejects(fileIn(root, 'pipe.md'), { message: 'pipe.md is not a file.' });
  await assert.rejects(fileIn(root, 'docs'), { message: 'docs is not a file.' });
  mock.method(fs.promises, 'stat', failing('EACCES'));
  await assert.rejects(fileIn(root, 'in.md'), { message: 'in.md cannot be read.' });
});

test('the brief, the memory and the note that lead out of the project, or are a pipe, are errors in words', { skip: isWindows }, async () => {
  const readers = { 'CLAUDE.md': briefReader, 'memory.md': memoryFileReader, 'note.md': noteReader };
  const outside = folderWith({ 'secret.md': '# Secret' });
  for (const [name, reader] of Object.entries(readers)) {
    const root = folderWith();
    const folder = path.basename(root);
    fs.symlinkSync(path.join(outside, 'secret.md'), path.join(root, name));
    await assert.rejects(valueOf(reader, { root }), { message: `${name} leads out of the folder ${folder}.` });
    fs.rmSync(path.join(root, name));
    cp.execFileSync('/usr/bin/env', ['mkfifo', path.join(root, name)]);
    await assert.rejects(valueOf(reader, { root }), { message: `${name} is not a file.` });
    await assert.rejects(valueOf(reader, { root: path.join(root, 'gone') }), { message: 'The folder gone is not there.' });
  }
});

test('the brief: its lines without the part the app keeps, read again only when the file changed', async () => {
  const root = folderWith({ 'CLAUDE.md': '# Rules\n- one\n\nA text.\n<!-- axiboard:managed -->\nkept\n<!-- /axiboard:managed -->\n' });
  const lines = [{ text: 'Rules', strong: true }, { text: '• one' }, { text: 'A text.' }];
  assert.deepEqual(await valueOf(briefReader, { root }), { lines });
  const opened = mock.method(fs.promises, 'open');
  assert.deepEqual(await valueOf(briefReader, { root }), { lines });
  assert.equal(opened.mock.callCount(), 0);
  fs.writeFileSync(path.join(root, 'CLAUDE.md'), 'Another text');
  assert.deepEqual(await valueOf(briefReader, { root }), { lines: [{ text: 'Another text' }] });
  assert.deepEqual(await valueOf(briefReader, { root: folderWith() }), { lines: [] });
  fs.writeFileSync(path.join(root, 'CLAUDE.md'), 'It cannot be opened');
  mock.method(fs.promises, 'open', failing('EACCES'));
  await assert.rejects(valueOf(briefReader, { root }), { message: 'CLAUDE.md cannot be read.' }, 'without the words of the system, which hold a path');
});

test('the memory: its last entries, and only the two ends of a file that is large', async () => {
  const entry = (day, text) => `## 2026-12-${day}\n${text}\n`;
  assert.deepEqual(await valueOf(memoryFileReader, { root: folderWith() }), { entries: [], lines: 0 });
  assert.deepEqual(await valueOf(memoryFileReader, { root: folderWith({ 'memory.md': '' }) }), { entries: [], lines: 0 });
  const small = await valueOf(memoryFileReader, { root: folderWith({ 'memory.md': `# Memory\n${entry('20', 'Old')}${entry('24', 'New')}` }) });
  assert.deepEqual([small.entries.map(({ text }) => text), small.lines], [['New', 'Old'], 5]);
  const middle = `${'x'.repeat(200)}\n`;
  const large = `# Memory\n${entry('01', 'First')}${middle.repeat(3000)}${entry('24', 'Last')}`;
  const { entries, lines } = await valueOf(memoryFileReader, { root: folderWith({ 'memory.md': large }) });
  assert.equal(lines, null, 'its lines were not counted');
  assert.deepEqual(
    entries.map(({ title }) => title),
    ['2026-12-24', '2026-12-01'],
  );
  assert.equal(entries[0].text, 'Last');
});

test('the note: whole when it is short, up to the end of a line when it is long, and none when it has only its title', async () => {
  const noteOf = async (text) => (await valueOf(noteReader, { root: folderWith(text === null ? {} : { 'note.md': text }) })).text;
  assert.equal(await noteOf(null), '');
  assert.equal(await noteOf('# One note\n'), '');
  assert.equal(await noteOf('\n  \n  - buy milk\n\n'), '  - buy milk');
  const long = await noteOf(`${'word '.repeat(19)}end\n`.repeat(200));
  assert.ok(long.length < 8000 && long.endsWith('end'));
  assert.equal((await noteOf('é'.repeat(9000))).length, 3999, 'one long line is cut before a letter that may be half read');
});

test('the files that came last: six levels down, without what every project has', async () => {
  const day = 1_800_000_000;
  const root = folderWith({
    'CLAUDE.md': 'x',
    'AGENTS.md': 'x',
    'local.sh': 'x',
    '.env': 'x',
    'node_modules/a/index.js': 'x',
    'repos/clone/a.ts': 'x',
    'src/repos/mine.ts': 'x',
    'src/CLAUDE.md': 'x',
    '1/2/3/4/5/6/there.txt': 'x',
    '1/2/3/4/5/6/7/below.txt': 'x',
    'added-files/added.png': ['x', day],
  });
  const { files, isPart } = await recentFilesIn(root, 30);
  assert.deepEqual(
    files.map(({ relativePath }) => relativePath).sort(),
    ['1/2/3/4/5/6/there.txt', 'added-files/added.png', 'src/CLAUDE.md', 'src/repos/mine.ts'].map((file) => path.normalize(file)),
  );
  assert.equal(isPart, false);
  assert.equal(files.find(({ name }) => name === 'added.png').addedMs, day * 1000, 'an added file came when it was written here');
  assert.deepEqual((await recentFilesIn(root, 1)).files.length, 1);
  assert.deepEqual((await valueOf(recentReader, { root })).files.length, 4);
  await assert.rejects(valueOf(recentReader, { root: path.join(root, 'gone') }), { message: 'The folder gone is not there.' });
});

test('the recent files: the thirty newest, and that there are more', async () => {
  const root = folderWith(Object.fromEntries(Array.from({ length: 31 }, (_, at) => [`${at}.txt`, 'x'])));
  const value = await valueOf(recentReader, { root });
  assert.deepEqual([value.files.length, value.hasMore], [30, true]);
});

test('a folder without rights and a file that goes meanwhile hide nothing else; the same time goes by the name', async () => {
  const root = folderWith({ 'b.txt': 'x', 'a.txt': 'x', 'gone.txt': 'x', 'closed/c.txt': 'x' });
  const { lstat, readdir } = fs.promises;
  mock.method(fs.promises, 'lstat', async (file) => (file.endsWith('gone.txt') ? failing('ENOENT')() : { ...(await lstat(file)), birthtimeMs: 0, mtimeMs: 5, size: 1 }));
  mock.method(fs.promises, 'readdir', async (dir, options) => (dir.endsWith('closed') ? failing('EACCES')() : readdir(dir, options)));
  assert.deepEqual(
    (await recentFilesIn(root, 30)).files,
    ['a.txt', 'b.txt'].map((name) => ({ name, relativePath: name, size: 1, addedMs: 5 })),
  );
});

test('with more than ten thousand files, it says that not all of them were looked at', async () => {
  const dirent = (name, isDir) => ({ name, isFile: () => !isDir, isDirectory: () => isDir });
  let top = [];
  mock.method(fs.promises, 'lstat', async () => ({ size: 1, birthtimeMs: 1, mtimeMs: 1 }));
  mock.method(fs.promises, 'readdir', async (dir) => (dir === '/work/one' || dir === `${path.sep}work${path.sep}one` ? top : [dirent('inside.txt', false)]));
  const partOf = async (files, folders) => {
    top = [...Array.from({ length: files }, (_, i) => dirent(`${i}.txt`, false)), ...Array.from({ length: folders }, (_, i) => dirent(`d${i}`, true))];
    return (await recentFilesIn('/work/one', 1)).isPart;
  };
  assert.deepEqual([await partOf(10_001, 0), await partOf(10_000, 0), await partOf(9998, 1), await partOf(9999, 1)], [true, false, false, true]);
});

test('the added files: the last thirty with how many they are, none without their folder, an error when it leads out', { skip: isWindows }, async () => {
  const many = Object.fromEntries(Array.from({ length: 31 }, (_, i) => [`added-files/${i}.txt`, ['x', 1000 + i]]));
  const root = folderWith({ ...many, 'added-files/.hidden': 'x', 'added-files/deeper/x.txt': 'x' });
  const { files, total } = await valueOf(addedReader, { root });
  assert.equal(total, 31);
  assert.equal(files.length, 30);
  assert.deepEqual(files[0], { path: path.join('added-files', '30.txt'), at: 1_030_000 });
  assert.deepEqual(await valueOf(addedReader, { root: folderWith() }), { files: [], total: 0 });
  const linked = folderWith();
  fs.symlinkSync(root, path.join(linked, 'added-files'));
  await assert.rejects(valueOf(addedReader, { root: linked }), { message: `added-files leads out of the folder ${path.basename(linked)}.` });
  const { lstat } = fs.promises;
  mock.method(fs.promises, 'lstat', async (file) => (file.endsWith('30.txt') ? failing('ENOENT')() : lstat(file)));
  assert.equal((await valueOf(addedReader, { root })).total, 30, 'one that went meanwhile is not told');
});

test('the pins: those of the project, in the order of the user, with the ones on a disk that is away', async () => {
  const project = { root: '/work/one', folders: ['/work/api'] };
  const about = { '/work/one/a.md': { exists: true }, '/work/one/docs/b.md': { exists: true }, '/work/api/src/c.ts': { exists: false, unreachable: true }, '/work/one/gone.md': { exists: false }, '/work/other/d.md': { exists: true } };
  const reader = pinnedReader({ pinned: () => Object.keys(about), describe: async (files) => ({ pinned: files.map((filePath) => ({ filePath, ...about[filePath] })) }) });
  assert.deepEqual(await valueOf(reader, project), {
    files: [
      { path: '/work/one/a.md', folder: '' },
      { path: '/work/one/docs/b.md', folder: 'docs' },
      { path: '/work/api/src/c.ts', folder: path.join('api', 'src'), isAway: true },
    ],
  });
  assert.ok(reader.events.includes(PINNED_CHANGED));
  const other = pinnedReader({ pinned: () => ['/work/one/a.md'], describe: async () => ({ pinned: [{ filePath: '/work/one/new.md', exists: true }] }) });
  assert.deepEqual(await valueOf(other, project), { files: [{ path: '/work/one/new.md', folder: '' }] });
});
