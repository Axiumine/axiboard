// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
const srcPaths = require('../testing/paths');
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const { locateHc, parseVersion, versionAtLeast } = require(srcPaths.file('src/main/app/hc-adopt.ts'));

test('versions: at least 0.1.20', () => {
  assert.deepEqual(parseVersion('hc 0.1.21\n'), [0, 1, 21]);
  assert.equal(versionAtLeast([0, 1, 20]), true);
  assert.equal(versionAtLeast([0, 2, 0]), true);
  assert.equal(versionAtLeast([0, 1, 19]), false);
  assert.equal(versionAtLeast(null), false);
});

test('an installed hc wins over the bundled one; an old one does not count', () => {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'hc-home-'));
  const res = fs.mkdtempSync(path.join(os.tmpdir(), 'hc-res-'));
  const userData = fs.mkdtempSync(path.join(os.tmpdir(), 'hc-ud-'));
  const local = path.join(home, '.local', 'bin', 'herdr-core');
  const bundled = path.join(res, 'bin', 'herdr-core');
  fs.mkdirSync(path.dirname(local), { recursive: true });
  fs.mkdirSync(path.dirname(bundled), { recursive: true });
  fs.writeFileSync(local, 'local');
  fs.writeFileSync(bundled, 'bundled');
  const versions = new Map([
    [local, 'hc 0.1.21'],
    [bundled, 'hc 0.1.20'],
  ]);
  const exec = (bin) => {
    if (!versions.has(bin)) throw new Error('missing');
    return versions.get(bin);
  };
  const base = { home, resourcesPath: res, userDataDir: userData, override: null, exec, platform: 'linux' };

  assert.deepEqual(locateHc(base), { path: local, version: '0.1.21', source: 'installed' });

  versions.set(local, 'hc 0.1.5');
  const fallback = locateHc(base);
  assert.equal(fallback.source, 'bundled');
  assert.equal(fallback.path, path.join(userData, 'hc', '0.1.20', 'herdr-core'));
  assert.equal(fs.readFileSync(fallback.path, 'utf8'), 'bundled', 'runs from a copy, so replacing the app leaves it in place');

  fs.rmSync(bundled);
  versions.delete(bundled);
  assert.equal(locateHc({ ...base, userDataDir: fs.mkdtempSync(path.join(os.tmpdir(), 'hc-ud2-')) }), null);
});

test('a newer major version counts, an older patch of the same minor does not', () => {
  assert.equal(versionAtLeast([1, 0, 0]), true);
  assert.equal(versionAtLeast([0, 0, 99]), false);
  assert.equal(versionAtLeast([0, 2, 0], [0, 3, 0]), false);
  assert.equal(parseVersion('no version here'), null);
  assert.equal(parseVersion(undefined), null);
});

test('an hc whose version cannot be read is skipped', (t) => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'hc-unreadable-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const override = path.join(root, 'herdr-core');
  fs.writeFileSync(override, 'broken');
  const exec = () => {
    throw new Error('cannot run');
  };
  assert.equal(locateHc({ home: root, userDataDir: root, override, exec, platform: 'linux' }), null);
});

test('when the bundled hc cannot be copied, it runs from where it is', (t) => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'hc-nocopy-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const res = path.join(root, 'resources');
  const bundled = path.join(res, 'bin', 'herdr-core');
  fs.mkdirSync(path.dirname(bundled), { recursive: true });
  fs.writeFileSync(bundled, 'bundled');
  const fsImpl = {
    ...fs,
    copyFileSync() {
      throw new Error('disk full');
    },
  };
  const found = locateHc({ home: root, resourcesPath: res, userDataDir: path.join(root, 'userData'), override: null, exec: () => 'hc 0.1.22', fsImpl, platform: 'linux' });
  assert.deepEqual(found, { path: bundled, version: '0.1.22', source: 'bundled' });
});

test('an hc named by the override comes first, and an old bundled one is left alone', (t) => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'hc-override-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const override = path.join(root, 'mine', 'herdr-core');
  const bundled = path.join(root, 'resources', 'bin', 'herdr-core');
  for (const file of [override, bundled]) {
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, 'program');
  }
  const versions = new Map([
    [override, 'hc 0.1.30'],
    [bundled, 'hc 0.1.5'],
  ]);
  const exec = (bin) => versions.get(bin);
  const base = { home: root, resourcesPath: path.join(root, 'resources'), userDataDir: path.join(root, 'userData'), exec, platform: 'linux' };
  assert.deepEqual(locateHc({ ...base, override }), { path: override, version: '0.1.30', source: 'override' });
  assert.equal(locateHc({ ...base, override: null }), null, 'too old to use, whatever else is there');
});

test("on Windows without %LOCALAPPDATA% no installed hc is looked for; the home and the file system default to the computer's", () => {
  const nothing = { ...fs, existsSync: () => false };
  const exec = () => {
    throw new Error('nothing to run');
  };
  assert.equal(locateHc({ override: null, exec, fsImpl: nothing, platform: 'win32', localAppData: '' }), null);
  assert.equal(locateHc({ override: null, exec, fsImpl: nothing, platform: 'linux' }), null);
});

test('called with nothing, it asks this computer: AXIBOARD_HC names the program, and it is run for its version', { skip: process.platform === 'win32' }, (t) => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'hc-env-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const program = path.join(root, 'herdr-core');
  fs.writeFileSync(program, '#!/bin/sh\necho "herdr-core 0.1.30"\n', { mode: 0o700 });
  const before = process.env.AXIBOARD_HC;
  t.after(() => {
    if (before === undefined) delete process.env.AXIBOARD_HC;
    else process.env.AXIBOARD_HC = before;
  });
  process.env.AXIBOARD_HC = program;
  assert.deepEqual(locateHc(), { path: program, version: '0.1.30', source: 'override' });
});
