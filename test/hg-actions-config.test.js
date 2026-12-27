// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const srcPaths = require('../testing/paths');
const w = require('../testing/hg-actions-world');

const skip = !w.haveHg && 'hg is not installed';
const rc = require(srcPaths.file('hg-actions-hgrc'));

const hgrc = (dir) => w.read(dir, '.hg/hgrc');
const config = (dir, key) => w.hg(dir, 'config', key);

test('hgrc: values are read and changed as Mercurial reads them, the rest stays', () => {
  const text = '# mine\r\n[ui]\r\nusername = A\r\n\r\n[paths]\r\ndefault=/a\r\n# note\r\n  /continued\r\ndefault:pushurl = /p\r\n\r\n# about hooks\r\n[hooks]\r\n%include other\r\n';
  assert.equal(rc.hgrcValue(text, 'paths', 'default'), '/a\n/continued');
  assert.equal(rc.hgrcValue(text, 'paths', 'none'), null);
  assert.equal(rc.setHgrcValue(text, 'ui', 'username', 'B'), text.replace('username = A', 'username = B'));
  assert.equal(rc.setHgrcValue(text, 'paths', 'new', '/n'), text.replace('/p\r\n', '/p\r\nnew = /n\r\n'));
  assert.equal(rc.setHgrcValue(text, 'ui', 'username', null), text.replace('username = A\r\n', ''));
  const renamed = rc.renameHgrcKey(text, 'paths', 'default', 'up');
  assert.match(renamed, /up=\/a[\s\S]*up:pushurl = \/p/);
  const removed = rc.removeHgrcKey(text, 'paths', 'default');
  assert.doesNotMatch(removed, /default|continued/);
  assert.match(removed, /# about hooks/);
  assert.equal(rc.setHgrcValue('', 'ui', 'username', 'A'), '[ui]\nusername = A\n');
  assert.equal(rc.setHgrcValue('[ui]\nusername = A', 'ui', 'username', null), '[ui]\n');
  assert.equal(rc.removeHgrcKey('k = 1\n', '', 'k'), '');
});

test('remotes are added, edited and deleted in .hg/hgrc', { skip }, async () => {
  const dir = w.repo();
  w.write(dir, '.hg/hgrc', '# keep me\n[ui]\nssh = ssh -C\n');
  await w.ok(dir, 'addRemote', { name: 'origin', url: 'https://example.com/r' });
  assert.equal(config(dir, 'paths.origin'), 'https://example.com/r');
  assert.match(hgrc(dir), /^# keep me\n\[ui]\nssh = ssh -C\n/);
  await w.fails(dir, 'addRemote', { name: 'origin', url: 'https://example.com/r' }, /^remote origin already exists\.$/);
  await w.fails(dir, 'addRemote', { name: 'x', url: 'https://e/\n[hooks]' }, /is not a recognized remote URL/);
  await w.fails(dir, 'addRemote', { name: 'x', url: 'nonsense' }, /is not a recognized remote URL/);
  await w.fails(dir, 'addRemote', { name: 'x' }, /is not a recognized remote URL/);
  await w.fails(dir, 'addRemote', { name: 'x', url: 'git@example.com:r' }, /reads 'git@example\.com:r' as a local folder/);

  fs.appendFileSync(path.join(dir, '.hg/hgrc'), 'origin:pushurl = https://example.com/push\n');
  await w.ok(dir, 'addRemote', { name: 'other', url: '../other' });
  await w.fails(dir, 'editRemote', { oldName: 'origin', newName: 'other' }, /^remote other already exists\.$/);
  assert.deepEqual(await w.ok(dir, 'editRemote', { oldName: 'origin', newName: 'up', url: 'ssh://example.com/r' }), { ok: true, name: 'up', url: 'ssh://example.com/r' });
  assert.equal(config(dir, 'paths.up'), 'ssh://example.com/r');
  assert.equal(config(dir, 'paths.up:pushurl'), 'https://example.com/push');
  assert.deepEqual(await w.ok(dir, 'editRemote', { oldName: 'up', newName: 'up' }), { ok: true, name: 'up', url: null });
  await w.ok(dir, 'deleteRemote', { name: 'up' });
  assert.doesNotMatch(hgrc(dir), /up/);
  await w.fails(dir, 'deleteRemote', { name: 'up' }, /^No such remote: 'up'$/);

  const clone = w.clone(dir);
  fs.writeFileSync(process.env.HGRCPATH, '[paths]\nglobal = /g\n');
  try {
    await w.fails(clone, 'editRemote', { oldName: 'global', url: '/h' }, /set outside this repository/);
    // A repository with no hgrc of its own gets one.
    await w.ok(w.repo(), 'addRemote', { name: 'mine', url: '/m' });
  } finally {
    fs.writeFileSync(process.env.HGRCPATH, '');
  }
});

test('an hgrc that cannot be read is an error', { skip }, async () => {
  const dir = w.repo();
  fs.mkdirSync(path.join(dir, '.hg/hgrc'));
  await w.fails(dir, 'setUserDetails', { name: 'A' }, /EISDIR|is a directory|directory/i);
});

test('setUserDetails writes [ui] username, keeping the half it was not given', { skip }, async (t) => {
  // What the repository inherits: the username of the settings outside it.
  fs.writeFileSync(process.env.HGRCPATH, '[ui]\nusername = Test <test@example.com>\n');
  t.after(() => fs.writeFileSync(process.env.HGRCPATH, ''));
  const dir = w.repo();
  const user = () => rc.hgrcValue(w.exists(dir, '.hg/hgrc') ? hgrc(dir) : '', 'ui', 'username');
  assert.deepEqual(await w.ok(dir, 'setUserDetails', { global: false }), { ok: true });
  await w.ok(dir, 'setUserDetails', { name: 'Ada' });
  assert.equal(user(), 'Ada <test@example.com>', 'the address it inherits stays');
  assert.deepEqual(await w.ok(dir, 'setUserDetails', { email: 'ada@example.com' }), { ok: true, email: 'ada@example.com' });
  assert.equal(user(), 'Ada <ada@example.com>');
  await w.ok(dir, 'setUserDetails', { name: null });
  assert.equal(user(), 'Test <ada@example.com>', 'the name it inherits comes back');
  await w.ok(dir, 'setUserDetails', { email: null });
  assert.equal(user(), null);
  await w.ok(dir, 'setUserDetails', { name: ' Bo ', email: ' ' });
  assert.equal(user(), 'Bo <test@example.com>');
  await w.ok(dir, 'setUserDetails', { name: null, email: null });
  assert.equal(user(), null);
  await w.fails(dir, 'setUserDetails', { name: 'a\n[hooks]' }, /must be one line/);
  await w.fails(dir, 'setUserDetails', { email: '<x>' }, /must be one line/);
  for (const [own, expected] of [
    ['solo@example.com', 'New <solo@example.com>'],
    ['Only Name', 'New <test@example.com>'],
  ]) {
    w.write(dir, '.hg/hgrc', `[ui]\nusername = ${own}\n`);
    await w.ok(dir, 'setUserDetails', { name: 'New' });
    assert.equal(user(), expected);
  }
});

test("setUserDetails global writes the user's own hgrc", { skip }, async () => {
  const dir = w.repo();
  const home = w.folder('home');
  fs.mkdirSync(home);
  const before = process.env.HOME;
  process.env.HOME = home;
  try {
    await w.ok(dir, 'setUserDetails', { global: true, name: 'Ada' });
    assert.equal(fs.readFileSync(path.join(home, '.hgrc'), 'utf8'), '[ui]\nusername = Ada\n');
    await w.ok(dir, 'setUserDetails', { global: true, email: 'a@example.com' });
    assert.equal(fs.readFileSync(path.join(home, '.hgrc'), 'utf8'), '[ui]\nusername = Ada <a@example.com>\n');
    // Windows keeps it in mercurial.ini, when there is one.
    fs.writeFileSync(path.join(home, 'mercurial.ini'), '');
    const platform = Object.getOwnPropertyDescriptor(process, 'platform');
    const profile = process.env.USERPROFILE;
    process.env.USERPROFILE = home;
    Object.defineProperty(process, 'platform', { ...platform, value: 'win32' });
    try {
      await w.runHgAction(dir, 'setUserDetails', { global: true, name: 'Win' });
    } finally {
      Object.defineProperty(process, 'platform', platform);
      process.env.USERPROFILE = profile;
    }
    assert.equal(fs.readFileSync(path.join(home, 'mercurial.ini'), 'utf8'), '[ui]\nusername = Win\n');
  } finally {
    process.env.HOME = before;
  }
});
