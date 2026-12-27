// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
const srcPaths = require('../testing/paths');
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const { locateHc } = require(srcPaths.file('hc-engine'));

test('on Windows hc is herdr-core.exe: the one its installer put in %LOCALAPPDATA%, else a copy of the bundled one with its ConPTY', (t) => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'hc-win-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const write = (file, text) => {
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, text);
  };
  const localAppData = path.join(root, 'AppData', 'Local');
  const res = path.join(root, 'resources');
  const userData = path.join(root, 'userData');
  const bundled = path.join(res, 'bin', 'herdr-core.exe');
  write(bundled, 'bundled');
  write(path.join(res, 'bin', 'conpty', 'conpty.dll'), 'dll');
  write(path.join(res, 'bin', 'conpty', 'x64', 'OpenConsole.exe'), 'console');
  // A Unix program of that name is not the one for Windows.
  write(path.join(res, 'bin', 'herdr-core'), 'unix');
  const versions = new Map([
    [bundled, 'herdr-core 0.1.23'],
    [path.join(res, 'bin', 'herdr-core'), 'herdr-core 0.1.99'],
  ]);
  const hidden = [];
  const exec = (bin, args, options) => {
    hidden.push(options.windowsHide);
    if (!versions.has(bin)) throw new Error('missing');
    return versions.get(bin);
  };
  const base = { home: path.join(root, 'home'), resourcesPath: res, userDataDir: userData, override: null, exec, platform: 'win32', localAppData };

  const copy = path.join(userData, 'hc', '0.1.23', 'herdr-core.exe');
  assert.deepEqual(locateHc(base), { path: copy, version: '0.1.23', source: 'bundled' });
  assert.equal(fs.readFileSync(copy, 'utf8'), 'bundled');
  assert.equal(fs.readFileSync(path.join(userData, 'hc', '0.1.23', 'conpty', 'conpty.dll'), 'utf8'), 'dll', 'herdr-core loads its ConPTY from beside it');
  assert.equal(fs.readFileSync(path.join(userData, 'hc', '0.1.23', 'conpty', 'x64', 'OpenConsole.exe'), 'utf8'), 'console');

  const installed = path.join(localAppData, 'Programs', 'herdr-core', 'herdr-core.exe');
  write(installed, 'installed');
  versions.set(installed, 'herdr-core 0.1.24');
  assert.deepEqual(locateHc(base), { path: installed, version: '0.1.24', source: 'installed' });
  assert.ok(hidden.length > 0 && hidden.every(Boolean), 'no console window opens to read a version');
});
