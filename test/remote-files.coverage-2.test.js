// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The paths of src/main/remote-files.ts that the other tests leave out: folders that cannot be read or made, a text
// that is too long, the uploads of a phone (a name that is taken, a part left behind, a piece that says nothing, the
// uploads kept for a repeat), a folder that cannot be listed, and where a path a session mentions is.
const srcPaths = require('../testing/paths');
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const files = require(srcPaths.file('remote-files'));
const { MAX_PREVIEW_BYTES } = require(srcPaths.file('project-files'));

const posix = { skip: process.platform === 'win32' && 'it needs links' };
const shell = { trashItem: async () => {} };
const sent = (id, name, extra = {}) => ({ upload: id, offset: 0, base64: Buffer.from('x').toString('base64'), last: true, ...extra, name });

function project(t) {
  const dir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'remote-files-cov2-')));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  return dir;
}

function phoneFor(t) {
  const dir = project(t);
  const uploadsDir = project(t);
  return { dir, uploadsDir, phone: files.createPhoneFiles({ roots: () => [dir], shell, uploadsDir }) };
}

// --- the folders a phone picks ---

test('a folder that cannot be read says why, and a link to nowhere is not a folder', posix, (t) => {
  const dir = project(t);
  fs.mkdirSync(path.join(dir, 'real'));
  fs.symlinkSync(path.join(dir, 'nowhere'), path.join(dir, 'dead'));
  assert.deepEqual(
    files.listFolders(dir).folders.map((folder) => folder.name),
    ['real'],
  );
  const stat = fs.statSync;
  t.mock.method(fs, 'statSync', (target, ...rest) => {
    if (target === dir) throw Object.assign(new Error('EACCES: permission denied'), { code: 'EACCES' });
    return stat(target, ...rest);
  });
  assert.deepEqual(files.listFolders(dir), { error: 'EACCES: permission denied' });
});

test('a folder name that is not a text is refused, and a folder that is not allowed says so', (t) => {
  const dir = project(t);
  assert.deepEqual(files.createFolder(dir, 5), { ok: false, error: 'Enter a folder name without slashes' });
  const mkdir = fs.mkdirSync;
  t.mock.method(fs, 'mkdirSync', (target, ...rest) => {
    const code = { denied: 'EACCES', barred: 'EPERM' }[path.basename(String(target))];
    if (code) throw Object.assign(new Error(code), { code });
    return mkdir(target, ...rest);
  });
  for (const name of ['denied', 'barred']) {
    assert.deepEqual(files.createFolder(dir, name), { ok: false, error: 'No permission to create a folder here' });
  }
});

test('a text longer than a preview, or that is no text, is not saved', (t) => {
  const dir = project(t);
  fs.writeFileSync(path.join(dir, 'a.txt'), 'old');
  assert.deepEqual(files.saveProjectFile(dir, 'a.txt', 'x'.repeat(MAX_PREVIEW_BYTES + 1)), { ok: false, error: 'The text is too long' });
  assert.deepEqual(files.saveProjectFile(dir, 'a.txt', 5), { ok: false, error: 'The text is too long' });
  assert.equal(fs.readFileSync(path.join(dir, 'a.txt'), 'utf8'), 'old');
});

// --- uploads ---

test('a dotfile that is taken keeps its whole name as the stem of the new one', async (t) => {
  const { dir, phone } = phoneFor(t);
  const first = await phone.upload(dir, '', '.env', sent('aaaaaaaaaaaaaaaa01'));
  const second = await phone.upload(dir, '', '.env', sent('aaaaaaaaaaaaaaaa02'));
  assert.deepEqual([first.relativePath, second.relativePath], ['.env', '.env (1)']);
});

test('when every numbered name is taken the upload says so', async (t) => {
  const { dir, phone } = phoneFor(t);
  fs.writeFileSync(path.join(dir, 'full.txt'), 'x');
  const lstat = fs.lstatSync;
  t.mock.method(fs, 'lstatSync', (target, ...rest) => (String(target).includes(`${path.sep}full`) ? { isDirectory: () => false } : lstat(target, ...rest)));
  assert.deepEqual(await phone.upload(dir, '', 'full.txt', sent('bbbbbbbbbbbbbbbb01')), { ok: false, error: 'Could not find a free name for the file' });
});

test('a part nobody finished is removed after a day, and what is not a part or cannot be looked at is left', async (t) => {
  const { dir, uploadsDir, phone } = phoneFor(t);
  const long = (Date.now() - 2 * 24 * 60 * 60 * 1000) / 1000;
  for (const name of ['old.part', 'locked.part', 'notes.txt']) {
    fs.writeFileSync(path.join(uploadsDir, name), 'x');
    fs.utimesSync(path.join(uploadsDir, name), long, long);
  }
  fs.writeFileSync(path.join(uploadsDir, 'fresh.part'), 'x');
  const stat = fs.statSync;
  t.mock.method(fs, 'statSync', (target, ...rest) => {
    if (String(target).endsWith('locked.part')) throw new Error('EACCES');
    return stat(target, ...rest);
  });
  assert.equal((await phone.upload(dir, '', 'a.bin', sent('cccccccccccccccc01', 'a.bin', { last: false }))).ok, true);
  assert.deepEqual(fs.readdirSync(uploadsDir).sort(), ['cccccccccccccccc01.part', 'fresh.part', 'locked.part', 'notes.txt']);
});

test('a folder of parts that cannot be listed does not stop an upload', async (t) => {
  const { dir, uploadsDir, phone } = phoneFor(t);
  const readdir = fs.readdirSync;
  t.mock.method(fs, 'readdirSync', (target, ...rest) => {
    if (target === uploadsDir) throw new Error('EACCES');
    return readdir(target, ...rest);
  });
  assert.equal((await phone.upload(dir, '', 'a.bin', sent('dddddddddddddddd01'))).ok, true);
});

test('a part that cannot be put in place for another reason than another disk is an error of the upload', async (t) => {
  const { dir, phone } = phoneFor(t);
  t.mock.method(fs, 'renameSync', () => {
    throw Object.assign(new Error('EACCES: permission denied'), { code: 'EACCES' });
  });
  assert.deepEqual(await phone.upload(dir, '', 'a.bin', sent('eeeeeeeeeeeeeeee01')), { ok: false, error: 'EACCES: permission denied' });
});

test('a piece with no body, no upload or an offset that is not one is no piece', async (t) => {
  const dir = project(t);
  const uploadsDir = project(t);
  const trash = async () => {};
  const upload = (piece) => files.uploadProjectFileChunk({ projectPath: dir, folderRelative: '', name: 'a.bin' }, piece, { uploadsDir, trash });
  assert.deepEqual(await upload(null), { ok: false, error: 'Invalid upload' });
  for (const offset of [-1, 1.5, undefined]) {
    assert.deepEqual(await upload({ upload: 'ffffffffffffffff01', offset }), { ok: false, error: 'Invalid upload' });
  }
  assert.deepEqual(await upload({ upload: 'ffffffffffffffff01', offset: 0 }), { ok: true, received: 0 });
});

test('the last piece of the hundred uploads kept is answered again, and an older one is done again', async (t) => {
  const { dir, phone } = phoneFor(t);
  const id = (n) => `up${String(n).padStart(14, '0')}`;
  const answers = [];
  for (let n = 0; n <= 100; n++) answers.push(await phone.upload(dir, '', `f${n}.txt`, sent(id(n))));
  assert.deepEqual(await phone.upload(dir, '', 'f100.txt', sent(id(100))), answers[100], 'the last upload is still kept');
  assert.equal((await phone.upload(dir, '', 'f0.txt', sent(id(0)))).relativePath, 'f0 (1).txt', 'the first was let go');
});

// --- listing and locating ---

test('a folder that is not there cannot be listed', async (t) => {
  const { dir, phone } = phoneFor(t);
  const answer = await phone.list(dir, 'missing');
  assert.equal(answer.ok, false);
  assert.equal(typeof answer.error, 'string');
});

test('a path with ~ is in the home folder, a root that is gone is passed over, and a root of the whole disk holds every path', async (t) => {
  const dir = project(t);
  fs.writeFileSync(path.join(dir, 'a.txt'), 'x');
  const saved = { HOME: process.env.HOME, USERPROFILE: process.env.USERPROFILE };
  Object.assign(process.env, { HOME: dir, USERPROFILE: dir });
  t.after(() => {
    for (const [key, value] of Object.entries(saved)) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
  });
  const phone = files.createPhoneFiles({ roots: () => [path.join(dir, 'gone'), dir], shell });
  assert.deepEqual(await phone.locate('~'), { ok: true, root: dir, relativePath: '', type: 'directory' });
  assert.deepEqual(await phone.locate('~/a.txt'), { ok: true, root: dir, relativePath: 'a.txt', type: 'file' });
  const top = path.parse(dir).root;
  const wide = files.createPhoneFiles({ roots: () => [top], shell });
  const found = await wide.locate(path.join(dir, 'a.txt'));
  assert.deepEqual([found.ok, found.root, found.relativePath], [true, top, path.relative(top, path.join(dir, 'a.txt'))]);
});

test('a name that is nowhere, from a folder that is not there, or of a file that goes meanwhile, is not found', async (t) => {
  const dir = project(t);
  fs.mkdirSync(path.join(dir, 'sub'));
  fs.writeFileSync(path.join(dir, 'sub', 'found.txt'), 'x');
  const phone = files.createPhoneFiles({ roots: () => [dir], shell });
  assert.deepEqual(await phone.locate('missing.txt', path.join(dir, 'no-such-folder')), { ok: false, error: 'missing.txt was not found' });
  const real = fs.realpathSync;
  t.mock.method(fs, 'realpathSync', (target, ...rest) => {
    if (String(target).endsWith(path.join('sub', 'found.txt'))) throw new Error('ENOENT');
    return real(target, ...rest);
  });
  assert.deepEqual(await phone.locate('found.txt', dir), { ok: false, error: 'found.txt was not found' });
});
