// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What test/hc-locate.test.js leaves out of locateHc (src/main/app/hc-adopt.ts): Windows, and a call with no options.
const srcPaths = require('../testing/paths');
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { locateHc } = require(srcPaths.file('src/main/app/hc-adopt.ts'));

const temp = (t, name) => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), name));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  return root;
};

test("on Windows, the installer's folder under %LOCALAPPDATA% is looked in", (t) => {
  const root = temp(t, 'hc-win-installed-');
  const installed = path.join(root, 'Programs', 'herdr-core', 'hc.exe');
  fs.mkdirSync(path.dirname(installed), { recursive: true });
  fs.writeFileSync(installed, 'program');
  const found = locateHc({ home: root, override: null, localAppData: root, exec: () => 'hc 0.1.25', platform: 'win32' });
  assert.deepEqual(found, { path: installed, version: '0.1.25', source: 'installed' });
});

test('on Windows, the bundled program is copied with the ConPTY beside it, once', (t) => {
  const root = temp(t, 'hc-win-bundled-');
  const resources = path.join(root, 'resources');
  fs.mkdirSync(path.join(resources, 'bin', 'conpty'), { recursive: true });
  fs.writeFileSync(path.join(resources, 'bin', 'herdr-core.exe'), 'program');
  fs.writeFileSync(path.join(resources, 'bin', 'conpty', 'conpty.dll'), 'dll');
  const options = { home: root, resourcesPath: resources, userDataDir: path.join(root, 'userData'), override: null, exec: () => 'hc 0.1.25', platform: 'win32', localAppData: '' };
  const found = locateHc(options);
  const copy = path.join(root, 'userData', 'hc', '0.1.25', 'herdr-core.exe');
  assert.deepEqual(found, { path: copy, version: '0.1.25', source: 'bundled' });
  assert.equal(fs.readFileSync(copy, 'utf8'), 'program');
  assert.equal(fs.readFileSync(path.join(path.dirname(copy), 'conpty', 'conpty.dll'), 'utf8'), 'dll');
  assert.equal(fs.existsSync(copy + '.tmp'), false, 'the temporary name is gone');
  fs.writeFileSync(copy, 'changed');
  assert.equal(locateHc(options).path, copy);
  assert.equal(fs.readFileSync(copy, 'utf8'), 'changed', 'a copy that is there is not made again');
});

test('on Windows, a bundled program with no ConPTY folder is copied alone', (t) => {
  const root = temp(t, 'hc-win-noconpty-');
  const resources = path.join(root, 'resources');
  fs.mkdirSync(path.join(resources, 'bin'), { recursive: true });
  fs.writeFileSync(path.join(resources, 'bin', 'herdr-core.exe'), 'program');
  const found = locateHc({ home: root, resourcesPath: resources, userDataDir: path.join(root, 'u'), override: null, exec: () => 'hc 0.1.25', platform: 'win32', localAppData: '' });
  assert.equal(fs.existsSync(path.join(path.dirname(found.path), 'conpty')), false);
});

test("called with no options at all, it uses this computer's settings, kept inside a temporary home", (t) => {
  const home = temp(t, 'hc-nooptions-');
  const saved = { HOME: process.env.HOME, AXIBOARD_HC: process.env.AXIBOARD_HC, LOCALAPPDATA: process.env.LOCALAPPDATA };
  t.after(() => {
    for (const [name, value] of Object.entries(saved)) {
      if (value === undefined) delete process.env[name];
      else process.env[name] = value;
    }
  });
  process.env.HOME = home;
  delete process.env.AXIBOARD_HC;
  delete process.env.LOCALAPPDATA;
  assert.equal(locateHc(), null, 'nothing installed in the home, and no bundled program outside a packed app');
});
