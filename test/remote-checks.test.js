// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
const srcPaths = require('../testing/paths');
const { test } = require('node:test');
const assert = require('node:assert/strict');

const { isFullPathOn, isRelativePathOn, isPath, forPhone } = require(srcPaths.file('remote-checks'));
const { createRemoteApi } = require(srcPaths.file('remote-api'));

test('a full path is the one of the computer it is for', () => {
  for (const good of ['/home/demo', '/']) assert.ok(isFullPathOn(good, 'linux') && isFullPathOn(good, 'darwin'), good);
  for (const bad of ['C:\\work', 'work', '', '~/work', null, 7, `/${'a'.repeat(4096)}`]) assert.ok(!isFullPathOn(bad, 'linux'), String(bad));
  for (const good of ['C:\\work', 'd:\\', 'C:/work']) assert.ok(isFullPathOn(good, 'win32'), good);
  for (const bad of ['/home/demo', 'work', 'C:', 'C:work', '\\work', '']) assert.ok(!isFullPathOn(bad, 'win32'), bad);
});

test('a network path never makes Windows sign in to a server', () => {
  for (const unc of ['\\\\server\\share', '//server/share', '\\\\?\\C:\\work', '\\\\.\\pipe\\x']) {
    assert.ok(!isFullPathOn(unc, 'win32'), unc);
    assert.ok(!isRelativePathOn(unc, 'win32'), unc);
  }
});

test('a relative path starts in its folder on every system', () => {
  for (const good of ['', 'src/app.ts', 'C:\\odd name on Linux']) assert.ok(isRelativePathOn(good, 'linux'), good);
  assert.ok(!isRelativePathOn('/etc/passwd', 'linux'));
  for (const good of ['', 'src/app.ts', 'src\\app.ts']) assert.ok(isRelativePathOn(good, 'win32'), good);
  for (const bad of ['C:\\Windows', 'C:secret', 'c:', '\\Windows', '/Windows']) assert.ok(!isRelativePathOn(bad, 'win32'), bad);
});

test('checks run over a list see the value only', () => {
  const root = process.platform === 'win32' ? 'C:\\a' : '/a';
  assert.ok([root, root].every(isPath));
});

test('Windows answers with / inside a folder, and leaves full paths and text alone', () => {
  const answer = [{ relativePath: 'src\\ui\\App.tsx', filePath: 'C:\\work\\src', text: 'a\\b' }];
  assert.deepEqual(forPhone('list-project-directory', answer, 'win32'), [{ relativePath: 'src/ui/App.tsx', filePath: 'C:\\work\\src', text: 'a\\b' }]);
  assert.deepEqual(forPhone('search-project-files', { files: [{ path: 'src\\a.ts', matches: [{ text: 'x\\y' }] }] }, 'win32'), { files: [{ path: 'src/a.ts', matches: [{ text: 'x\\y' }] }] });
  assert.deepEqual(forPhone('get-project-tree', { folders: [{ path: 'C:\\work' }] }, 'win32'), { folders: [{ path: 'C:\\work' }] });
  assert.deepEqual(forPhone('list-project-directory', answer, 'linux'), answer);
  assert.equal(forPhone('mark-read', undefined, 'win32'), null);
});

test('on a Windows computer a phone calls with Windows paths, and with no other', async (t) => {
  const platform = Object.getOwnPropertyDescriptor(process, 'platform');
  t.after(() => Object.defineProperty(process, 'platform', platform));
  const api = createRemoteApi({ getHandler: (channel) => (channel === 'get-effective-settings' ? { fn: (_e, dir) => dir } : null) });
  Object.defineProperty(process, 'platform', { ...platform, value: 'win32' });
  assert.deepEqual(await api.call('get-effective-settings', ['C:\\work']), { result: 'C:\\work' });
  for (const bad of ['/work', '\\\\server\\share']) assert.match((await api.call('get-effective-settings', [bad])).error, /Wrong parameter 1/);
  Object.defineProperty(process, 'platform', { ...platform, value: 'linux' });
  assert.match((await api.call('get-effective-settings', ['C:\\work'])).error, /Wrong parameter 1/);
});
