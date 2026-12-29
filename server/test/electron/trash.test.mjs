// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// shell.trashItem, the freedesktop.org trash.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { trashItem } from '../../src/electron/trash.ts';

function setup(t) {
  const made = fs.mkdtempSync(path.join(os.tmpdir(), 'axiboard-trash-'));
  const had = process.env.XDG_DATA_HOME;
  process.env.XDG_DATA_HOME = path.join(made, 'data');
  t.after(() => {
    if (had === undefined) delete process.env.XDG_DATA_HOME;
    else process.env.XDG_DATA_HOME = had;
    fs.rmSync(made, { recursive: true, force: true });
  });
  const file = (name, text = 'x') => {
    const full = path.join(made, name);
    fs.writeFileSync(full, text);
    return full;
  };
  return { made, trash: path.join(made, 'data', 'Trash'), file };
}

test('a file goes to the trash of the home folder, with where it was', async (t) => {
  const { trash, file } = setup(t);
  const first = file('a note.txt', 'first');
  await trashItem(first);
  await trashItem(file('a note.txt', 'second'));
  assert.equal(fs.existsSync(first), false);
  assert.equal(fs.readFileSync(path.join(trash, 'files', 'a note.txt'), 'utf8'), 'first');
  assert.equal(fs.readFileSync(path.join(trash, 'files', 'a note.2.txt'), 'utf8'), 'second');
  const info = fs.readFileSync(path.join(trash, 'info', 'a note.txt.trashinfo'), 'utf8');
  assert.match(info, /^\[Trash Info\]\nPath=\/.*\/a%20note\.txt\nDeletionDate=\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\n$/);
});

test('what is not there, or cannot be moved, leaves nothing behind', async (t) => {
  const { made, trash, file } = setup(t);
  await assert.rejects(trashItem(path.join(made, 'missing')), /ENOENT/);
  const kept = file('kept');
  t.mock.method(fs, 'renameSync', () => {
    throw new Error('no');
  });
  await assert.rejects(trashItem(kept), /^Error: no$/);
  assert.deepEqual(fs.readdirSync(path.join(trash, 'info')), []);
});

test('a name that cannot be taken is an error', async (t) => {
  const { file } = setup(t);
  const thrown = file('a');
  t.mock.method(fs, 'writeFileSync', () => {
    throw Object.assign(new Error('read only'), { code: 'EROFS' });
  });
  await assert.rejects(trashItem(thrown), /read only/);
});

/** As if `file` were on a disk of its own, mounted at `mount`. */
function otherDisk(t, mount) {
  const { statSync, lstatSync } = fs;
  const moved =
    (stat) =>
    (file, ...rest) => {
      const found = stat(file, ...rest);
      if (String(file) === mount || String(file).startsWith(mount + path.sep)) found.dev += 1;
      return found;
    };
  t.mock.method(fs, 'statSync', moved(statSync));
  t.mock.method(fs, 'lstatSync', moved(lstatSync));
}

test('a file of another disk goes to the trash at the top of that disk, its path written from there', async (t) => {
  const { made } = setup(t);
  const mount = path.join(made, 'disk');
  fs.mkdirSync(path.join(mount, 'folder'), { recursive: true });
  fs.writeFileSync(path.join(mount, 'folder', 'f'), 'x');
  otherDisk(t, mount);
  await trashItem(path.join(mount, 'folder', 'f'));
  const trash = path.join(mount, `.Trash-${process.getuid()}`);
  assert.equal(fs.existsSync(path.join(trash, 'files', 'f')), true);
  assert.match(fs.readFileSync(path.join(trash, 'info', 'f.trashinfo'), 'utf8'), /Path=folder\/f\n/);
});

test('a link where the trash should be takes nothing', async (t) => {
  const { made } = setup(t);
  const mount = path.join(made, 'disk');
  fs.mkdirSync(mount);
  fs.writeFileSync(path.join(mount, 'f'), 'x');
  fs.symlinkSync(made, path.join(mount, `.Trash-${process.getuid()}`));
  otherDisk(t, mount);
  await assert.rejects(trashItem(path.join(mount, 'f')), /is not a folder/);
  assert.equal(fs.existsSync(path.join(mount, 'f')), true);
});

test("a trash that is another user's, or cannot be made, takes nothing", async (t) => {
  const { made, trash, file } = setup(t);
  const kept = file('kept');
  const { lstatSync } = fs;
  const other = t.mock.method(fs, 'lstatSync', (asked, ...rest) => {
    const found = lstatSync(asked, ...rest);
    if (String(asked) === path.join(trash, 'files')) found.uid += 1;
    return found;
  });
  await assert.rejects(trashItem(kept), /is not a folder of yours/);
  other.mock.restore();
  fs.rmSync(path.join(made, 'data'), { recursive: true });
  t.mock.method(fs, 'mkdirSync', (folder, options) => {
    if (options?.recursive) return undefined;
    throw Object.assign(new Error('no room'), { code: 'ENOSPC' });
  });
  await assert.rejects(trashItem(kept), /no room/);
  assert.equal(fs.existsSync(kept), true);
});

test('a trash others could read is closed to them', async (t) => {
  const { trash, file } = setup(t);
  fs.mkdirSync(path.join(trash, 'files'), { recursive: true });
  fs.chmodSync(path.join(trash, 'files'), 0o750);
  await trashItem(file('a'));
  assert.equal(fs.statSync(path.join(trash, 'files')).mode & 0o777, 0o700);
});

test('where the system names no user id, only what is of the first user is taken', async (t) => {
  const { file } = setup(t);
  const kept = file('kept');
  const { getuid } = process;
  const mine = getuid();
  process.getuid = undefined;
  t.after(() => {
    process.getuid = getuid;
  });
  if (mine === 0) await trashItem(kept);
  else await assert.rejects(trashItem(kept), /is not a folder of yours/);
});

test("with no folder named for the user's data, the trash is under the home folder", async (t) => {
  const { made, file } = setup(t);
  delete process.env.XDG_DATA_HOME;
  const home = path.join(made, 'home');
  fs.mkdirSync(home);
  t.mock.method(os, 'homedir', () => home);
  await trashItem(file('a'));
  assert.equal(fs.existsSync(path.join(home, '.local', 'share', 'Trash', 'files', 'a')), true);
});

/** As if `mount` were a second mount of the home's own disk: listed as one, with the same device as the home's trash. */
function mounted(t, mount) {
  const { readFileSync } = fs;
  const table = `36 25 8:1 /srv ${mount.replaceAll(' ', '\\040')} rw - ext4 /dev/sda1 rw\n`;
  t.mock.method(fs, 'readFileSync', (file, ...rest) => (file === '/proc/self/mountinfo' ? table : readFileSync(file, ...rest)));
}

/** rename(2) refuses the first `times` moves as across two mounts. */
function refuseRename(t, times) {
  const { renameSync } = fs;
  let left = times;
  t.mock.method(fs, 'renameSync', (from, to) => {
    if (left-- > 0) throw Object.assign(new Error('EXDEV: cross-device link not permitted'), { code: 'EXDEV' });
    renameSync(from, to);
  });
}

/** A file in a mount with a space in its name, reached through a link from outside it. */
function underSecondMount(t) {
  const { made, trash } = setup(t);
  const mount = path.join(made, 'a work');
  fs.mkdirSync(path.join(mount, 'folder'), { recursive: true });
  fs.writeFileSync(path.join(mount, 'folder', 'f'), 'x');
  fs.symlinkSync(path.join(mount, 'folder'), path.join(made, 'link'));
  mounted(t, mount);
  return { thrown: path.join(made, 'link', 'f'), kept: path.join(mount, 'folder', 'f'), home: trash, own: path.join(mount, `.Trash-${process.getuid()}`) };
}

test('a file under a second mount of the home disk goes to the trash at the top of that mount', async (t) => {
  const { thrown, kept, home, own } = underSecondMount(t);
  refuseRename(t, 1);
  await trashItem(thrown);
  assert.equal(fs.existsSync(kept), false);
  assert.equal(fs.readFileSync(path.join(own, 'files', 'f'), 'utf8'), 'x');
  assert.match(fs.readFileSync(path.join(own, 'info', 'f.trashinfo'), 'utf8'), /\nPath=folder\/f\n/);
  assert.deepEqual(fs.readdirSync(path.join(home, 'info')), []);
});

test('when neither trash takes it by a rename, the error is said and the file stays', async (t) => {
  const { thrown, kept, home, own } = underSecondMount(t);
  refuseRename(t, Infinity);
  await assert.rejects(trashItem(thrown), /EXDEV/);
  assert.equal(fs.readFileSync(kept, 'utf8'), 'x');
  for (const trash of [home, own]) assert.deepEqual(fs.readdirSync(path.join(trash, 'info')), []);
});
