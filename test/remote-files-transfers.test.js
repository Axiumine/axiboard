// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// More of the tests of remote-files.test.js.

const srcPaths = require('../testing/paths');
const { test, after } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { project, readProjectFileChunk, readProjectFileForPhone, createPhoneFiles, createRemoteApi, root, listFoldersForPhone } = require('./helpers/remote-files-world');

test('a phone downloads any file of the project piece by piece, and nothing outside it', () => {
  const bytes = Buffer.from([0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 0xff]);
  fs.writeFileSync(path.join(project, 'data.bin'), bytes);
  const modified = fs.statSync(path.join(project, 'data.bin')).mtimeMs;
  const pieces = [];
  for (let offset = 0; ;) {
    const piece = readProjectFileChunk(project, 'data.bin', offset, { chunkBytes: 4 });
    assert.equal(piece.ok, true);
    assert.equal(piece.size, bytes.length);
    assert.equal(piece.modified, modified);
    const got = Buffer.from(piece.base64, 'base64');
    if (!got.length) break;
    pieces.push(got);
    offset += got.length;
  }
  assert.deepEqual(
    pieces.map((p) => p.length),
    [4, 4, 3],
  );
  assert.deepEqual(Buffer.concat(pieces), bytes);
  // Binary or too large to preview does not matter: read-project-file refuses it, a download does not.
  assert.equal(readProjectFileForPhone(project, 'data.bin').ok, false);
  // An empty file is one empty piece.
  fs.writeFileSync(path.join(project, 'empty.txt'), '');
  assert.deepEqual(readProjectFileChunk(project, 'empty.txt', 0), { ok: true, size: 0, modified: fs.statSync(path.join(project, 'empty.txt')).mtimeMs, base64: '' });
  // Past the end: the file got shorter since the last piece.
  assert.match(readProjectFileChunk(project, 'data.bin', bytes.length + 1).error, /changed/);
  for (const [relative, error] of [
    ['../outside.md', /outside the project/],
    ['escape.md', /outside the project/],
    ['docs', /not a file/],
    ['missing.bin', /does not exist/],
  ]) {
    const result = readProjectFileChunk(project, relative, 0);
    assert.equal(result.ok, false, relative);
    assert.match(result.error, error, relative);
  }
  const files = createPhoneFiles({ roots: () => [project] });
  assert.equal(files.chunk(project, 'data.bin', 0).base64, bytes.toString('base64'));
  assert.deepEqual(files.chunk(path.dirname(project), path.basename(project) + '/data.bin', 0), { ok: false, error: 'Not a folder of a project' });
});

test('the remote parameters of a download are checked', async () => {
  const calls = [];
  const api = createRemoteApi({
    getHandler: () => null,
    localMethods: {
      'read-project-file-chunk': (_client, ...args) => {
        calls.push(args);
        return { ok: true };
      },
    },
  });
  assert.deepEqual(await api.call('read-project-file-chunk', [project, 'a.bin', 0]), { result: { ok: true } });
  assert.deepEqual(await api.call('read-project-file-chunk', [project, 'a.bin', 4194304]), { result: { ok: true } });
  assert.match((await api.call('read-project-file-chunk', [project, '/etc/passwd', 0])).error, /Wrong parameter 2/);
  for (const bad of [-1, 1.5, '0', undefined]) {
    assert.match((await api.call('read-project-file-chunk', [project, 'a.bin', bad])).error, /Wrong parameter 3/, String(bad));
  }
  assert.equal(calls.length, 2);
});

test('a path a session mentions is found in the folders a phone reaches, and nowhere else', async () => {
  const plans = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'remote-files-plans-')));
  after(() => fs.rmSync(plans, { recursive: true, force: true }));
  fs.writeFileSync(path.join(plans, 'brave-otter.md'), '# Plan\n');
  fs.mkdirSync(path.join(project, 'src', 'remote'), { recursive: true });
  fs.writeFileSync(path.join(project, 'src', 'remote', 'client.ts'), 'export {};\n');
  const files = createPhoneFiles({ roots: () => [project], readRoots: () => [plans] });

  // Absolute, relative to the session's folder, or relative to a project folder.
  assert.deepEqual(await files.locate(path.join(project, 'docs', 'notes.md')), { ok: true, root: project, relativePath: path.join('docs', 'notes.md'), type: 'file' });
  assert.deepEqual(await files.locate('remote/client.ts', path.join(project, 'src')), { ok: true, root: project, relativePath: path.join('src', 'remote', 'client.ts'), type: 'file' });
  assert.deepEqual(await files.locate('src/remote/client.ts', '/somewhere/else'), { ok: true, root: project, relativePath: path.join('src', 'remote', 'client.ts'), type: 'file' });
  assert.deepEqual(await files.locate('src/remote'), { ok: true, root: project, relativePath: path.join('src', 'remote'), type: 'directory' });
  // Claude's plan, in the plans folder.
  assert.deepEqual(await files.locate(path.join(plans, 'brave-otter.md')), { ok: true, root: plans, relativePath: 'brave-otter.md', type: 'file' });

  assert.match((await files.locate(path.join(root, 'outside.md'))).error, /outside the folders/);
  // A link out of the project counts where it leads.
  assert.match((await files.locate('escape.md', project)).error, /outside the folders/);
  assert.match((await files.locate(path.relative(project, path.join(root, 'outside.md')), project)).error, /outside the folders/);
  assert.match((await files.locate('missing.ts', project)).error, /missing\.ts was not found/);
  assert.equal((await files.locate('')).ok, false);
});

test('a file named without its whole path is found by the end of its path, in the folders a phone reaches', async () => {
  const { clearFileNameCache } = require(srcPaths.file('file-name-search'));
  const base = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'remote-files-names-')));
  after(() => fs.rmSync(base, { recursive: true, force: true }));
  const web = path.join(base, 'web');
  const api = path.join(base, 'api');
  const elsewhere = path.join(base, 'elsewhere');
  for (const dir of [path.join(web, 'src', 'components', 'chat'), path.join(api, 'src'), path.join(web, 'node_modules', 'lib'), elsewhere]) fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(web, 'src', 'components', 'chat', 'ChatView.tsx'), 'export {};\n');
  fs.writeFileSync(path.join(web, 'src', 'index.ts'), 'export {};\n');
  fs.writeFileSync(path.join(api, 'src', 'index.ts'), 'export {};\n');
  // nosemgrep: ajinabraham.njsscan.generic.hardcoded_secrets.node_secret -- an empty made-up module in node_modules that the file search must not find
  fs.writeFileSync(path.join(web, 'node_modules', 'lib', 'secret.ts'), 'export {};\n');
  fs.writeFileSync(path.join(elsewhere, 'hidden.ts'), 'export {};\n');
  clearFileNameCache();
  const files = createPhoneFiles({ roots: () => [web, api] });

  const chat = path.join('src', 'components', 'chat', 'ChatView.tsx');
  assert.deepEqual(await files.locate('ChatView.tsx'), { ok: true, root: web, relativePath: chat, type: 'file' });
  assert.deepEqual(await files.locate('chat/ChatView.tsx', web), { ok: true, root: web, relativePath: chat, type: 'file' });
  assert.deepEqual(await files.locate('./components/chat/ChatView.tsx', api), { ok: true, root: web, relativePath: chat, type: 'file' });
  // The end of a name is not a name.
  assert.match((await files.locate('View.tsx')).error, /View\.tsx was not found/);
  // Several: the session's folder first, and all of them as choices.
  const index = await files.locate('index.ts', api);
  assert.deepEqual({ root: index.root, relativePath: index.relativePath }, { root: api, relativePath: path.join('src', 'index.ts') });
  assert.deepEqual(index.choices, [
    { root: api, relativePath: path.join('src', 'index.ts') },
    { root: web, relativePath: path.join('src', 'index.ts') },
  ]);
  // Never in node_modules, nor in a folder that is not a project's (even as the session's folder).
  assert.equal((await files.locate('secret.ts', web)).ok, false);
  assert.equal((await files.locate('hidden.ts', elsewhere)).ok, false);
  assert.equal((await files.locate('../hidden.ts', web)).ok, false);
});

test("Claude's plans can be read and saved, but not managed like a project's files", async () => {
  const plans = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'remote-files-plans-')));
  after(() => fs.rmSync(plans, { recursive: true, force: true }));
  fs.writeFileSync(path.join(plans, 'brave-otter.md'), '# Plan\n');
  const files = createPhoneFiles({
    roots: () => [project],
    readRoots: () => [plans],
    shell: {
      trashItem: async () => {
        throw new Error('trash');
      },
    },
  });
  const read = files.read(plans, 'brave-otter.md');
  assert.equal(read.ok, true);
  assert.equal(read.content, '# Plan\n');
  assert.equal(files.save(plans, 'brave-otter.md', '# Plan\n\nEdited.\n', read.version).ok, true);
  assert.equal(fs.readFileSync(path.join(plans, 'brave-otter.md'), 'utf8'), '# Plan\n\nEdited.\n');
  assert.equal((await files.list(plans, '')).ok, false);
  assert.equal((await files.manage(plans, 'brave-otter.md', 'trash')).ok, false);
  assert.equal((await files.duplicate(plans, 'brave-otter.md')).ok, false);
  assert.ok(fs.existsSync(path.join(plans, 'brave-otter.md')));
});

test('the remote parameters of locate-file are checked', async () => {
  const calls = [];
  const api = createRemoteApi({
    getHandler: () => null,
    localMethods: {
      'locate-file': (_client, ...args) => {
        calls.push(args);
        return { ok: true };
      },
    },
  });
  assert.deepEqual(await api.call('locate-file', ['src/a.ts', '/code/web']), { result: { ok: true } });
  assert.deepEqual(await api.call('locate-file', ['~/.claude/plans/x.md']), { result: { ok: true } });
  assert.match((await api.call('locate-file', ['a.ts', 'relative/cwd'])).error, /Wrong parameter 2/);
  assert.match((await api.call('locate-file', [5])).error, /Wrong parameter 1/);
  assert.equal(calls.length, 2);
});

test('a phone uploads a file into a folder piece by piece, and it shows up only once whole', async () => {
  const uploadsDir = fs.mkdtempSync(path.join(os.tmpdir(), 'remote-files-uploads-'));
  after(() => fs.rmSync(uploadsDir, { recursive: true, force: true }));
  const trashed = [];
  const shell = {
    trashItem: async (p) => {
      trashed.push(p);
      fs.rmSync(p, { recursive: true, force: true });
    },
  };
  const files = createPhoneFiles({ roots: () => [project], shell, uploadsDir });
  fs.mkdirSync(path.join(project, 'up'), { recursive: true });
  const bytes = Buffer.from([0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 0xff]);
  const piece = (offset, end, extra = {}) => ({ upload: 'aaaaaaaaaaaaaaaa1', offset, base64: bytes.subarray(offset, end).toString('base64'), ...extra });

  assert.deepEqual(await files.upload(project, 'up', 'data.bin', piece(0, 4)), { ok: true, received: 4 });
  assert.equal(fs.existsSync(path.join(project, 'up', 'data.bin')), false);
  assert.deepEqual(await files.upload(project, 'up', 'data.bin', piece(4, 8)), { ok: true, received: 8 });
  // The same piece again (its answer got lost) is written again, not added.
  assert.deepEqual(await files.upload(project, 'up', 'data.bin', piece(4, 8)), { ok: true, received: 8 });
  const done = await files.upload(project, 'up', 'data.bin', piece(8, 11, { last: true }));
  assert.deepEqual(done, { ok: true, received: 11, relativePath: path.join('up', 'data.bin'), name: 'data.bin', size: 11 });
  assert.deepEqual(fs.readFileSync(path.join(project, 'up', 'data.bin')), bytes);
  assert.deepEqual(fs.readdirSync(uploadsDir), []);
  // The last piece sent again gets the same answer, and writes nothing more.
  assert.deepEqual(await files.upload(project, 'up', 'data.bin', piece(8, 11, { last: true })), done);
  assert.deepEqual(fs.readdirSync(path.join(project, 'up')), ['data.bin']);

  // A name already there: kept beside it, or replaced with the old one in the Trash.
  const one = (upload, extra) => files.upload(project, 'up', 'data.bin', { upload, offset: 0, base64: Buffer.from('new').toString('base64'), last: true, ...extra });
  assert.equal((await one('bbbbbbbbbbbbbbbb1')).name, 'data (1).bin');
  assert.equal((await one('bbbbbbbbbbbbbbbb2', { conflict: 'keep-both' })).name, 'data (2).bin');
  assert.equal((await one('bbbbbbbbbbbbbbbb3', { conflict: 'replace' })).name, 'data.bin');
  assert.equal(fs.readFileSync(path.join(project, 'up', 'data.bin'), 'utf8'), 'new');
  assert.deepEqual(trashed, [path.join(project, 'up', 'data.bin')]);
  // A folder is never replaced by a file.
  fs.mkdirSync(path.join(project, 'up', 'sub'));
  const folder = await files.upload(project, 'up', 'sub', { upload: 'cccccccccccccccc1', offset: 0, base64: '', last: true, conflict: 'replace' });
  assert.match(folder.error, /folder called "sub"/);
  assert.ok(fs.statSync(path.join(project, 'up', 'sub')).isDirectory());

  // An empty file, into the root of the folder.
  assert.equal((await files.upload(project, '', 'blank.txt', { upload: 'dddddddddddddddd1', offset: 0, base64: '', last: true })).relativePath, 'blank.txt');
  assert.equal(fs.readFileSync(path.join(project, 'blank.txt'), 'utf8'), '');
});

test('an upload stops cleanly: aborted, interrupted, or aimed outside the project', async () => {
  const uploadsDir = fs.mkdtempSync(path.join(os.tmpdir(), 'remote-files-uploads-'));
  after(() => fs.rmSync(uploadsDir, { recursive: true, force: true }));
  const files = createPhoneFiles({ roots: () => [project], shell: { trashItem: async () => {} }, uploadsDir });
  const data = Buffer.from('abcd').toString('base64');

  assert.equal((await files.upload(project, 'docs', 'gone.txt', { upload: 'eeeeeeeeeeeeeeee1', offset: 0, base64: data })).ok, true);
  assert.deepEqual(await files.upload(project, 'docs', 'gone.txt', { upload: 'eeeeeeeeeeeeeeee1', offset: 0, abort: true }), { ok: true, aborted: true });
  assert.deepEqual(fs.readdirSync(uploadsDir), []);
  // What came after an abort, or a piece past what arrived, is an interrupted upload.
  assert.match((await files.upload(project, 'docs', 'gone.txt', { upload: 'eeeeeeeeeeeeeeee1', offset: 4, base64: data, last: true })).error, /interrupted/);
  assert.equal((await files.upload(project, 'docs', 'gone.txt', { upload: 'eeeeeeeeeeeeeeee2', offset: 0, base64: data })).ok, true);
  assert.match((await files.upload(project, 'docs', 'gone.txt', { upload: 'eeeeeeeeeeeeeeee2', offset: 8, base64: data })).error, /interrupted/);
  assert.equal(fs.existsSync(path.join(project, 'docs', 'gone.txt')), false);

  for (const [folder, name, error] of [
    ['../', 'x.txt', /outside the project/],
    ['docs/notes.md', 'x.txt', /Not a folder/],
    ['missing', 'x.txt', /ENOENT|no such file/],
    ['docs', '../x.txt', /without path separators/],
    ['docs', '..', /without path separators/],
  ]) {
    const result = await files.upload(project, folder, name, { upload: 'ffffffffffffffff1', offset: 0, base64: data, last: true });
    assert.equal(result.ok, false, `${folder} ${name}`);
    assert.match(result.error, error, `${folder} ${name}`);
  }
  assert.equal((await files.upload(project, 'docs', 'x.txt', { upload: '../../escape', offset: 0, base64: data })).error, 'Invalid upload');
  assert.deepEqual(await files.upload(path.dirname(project), path.basename(project), 'x.txt', { upload: 'ffffffffffffffff2', offset: 0, base64: data, last: true }), { ok: false, error: 'Not a folder of a project' });
  assert.equal((await createPhoneFiles({ roots: () => [project] }).upload(project, '', 'x.txt', { upload: 'ffffffffffffffff3', offset: 0 })).ok, false);
  assert.equal(fs.existsSync(path.join(project, 'x.txt')), false);
});

test('the remote parameters of an upload are checked', async () => {
  const calls = [];
  const api = createRemoteApi({
    getHandler: () => null,
    localMethods: {
      'upload-project-file-chunk': (_client, ...args) => {
        calls.push(args);
        return { ok: true };
      },
    },
  });
  const ok = { upload: 'abcdefABCDEF0123-_', offset: 0, base64: 'AAEC', last: true, conflict: 'replace' };
  assert.deepEqual(await api.call('upload-project-file-chunk', [project, 'docs', 'a.bin', ok]), { result: { ok: true } });
  assert.deepEqual(await api.call('upload-project-file-chunk', [project, '', 'a.bin', { upload: ok.upload, offset: 0, abort: true }]), { result: { ok: true } });
  assert.match((await api.call('upload-project-file-chunk', [project, '/abs', 'a.bin', ok])).error, /Wrong parameter 2/);
  assert.match((await api.call('upload-project-file-chunk', [project, 'docs', 'x'.repeat(256), ok])).error, /Wrong parameter 3/);
  for (const bad of [{ ...ok, upload: 'short' }, { ...ok, upload: '../../../../etc/x' }, { ...ok, offset: -1 }, { ...ok, base64: 'not base64!' }, { ...ok, conflict: 'overwrite' }, { ...ok, extra: 1 }, { upload: ok.upload }, 'piece']) {
    assert.match((await api.call('upload-project-file-chunk', [project, 'docs', 'a.bin', bad])).error, /Wrong parameter 4/, JSON.stringify(bad));
  }
  assert.equal(calls.length, 2);
});

test('at the top of a Windows drive a phone finds the other drives first', async () => {
  const list = (dir) => (dir === 'C:\\' ? { path: 'C:\\', parent: null, folders: [{ name: 'Users', path: 'C:\\Users' }] } : { path: dir, parent: 'C:\\', folders: [] });
  const drives = async () => ['C:\\', 'D:\\'].map((d) => ({ name: d, path: d }));
  const win = { platform: 'win32', list, drives };
  assert.deepEqual(
    (await listFoldersForPhone('C:\\', {}, win)).folders.map((f) => f.path),
    ['D:\\', 'C:\\Users'],
  );
  assert.deepEqual((await listFoldersForPhone('C:\\Users', {}, win)).folders, []);
  assert.deepEqual(
    (await listFoldersForPhone('C:\\', {}, { ...win, platform: 'linux' })).folders.map((f) => f.path),
    ['C:\\Users'],
  );
  assert.deepEqual(await listFoldersForPhone('/x', {}, { ...win, list: () => ({ error: 'Folder not found' }) }), { error: 'Folder not found' });
});
