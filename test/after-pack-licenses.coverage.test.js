// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// scripts/after-pack-licenses.js: the licences of an Electron that is not the
// installed one come from its download (a stub here, with an archive made on
// the spot) and are read out of it.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawnSync } = require('node:child_process');
const { fetchElectronLicenses } = require('../scripts/after-pack-licenses');

// Electron's own download package, which the script reaches (a dependency of electron's, not of this repository's).
const ELECTRON_GET = ['@electron', 'get'].join('/');

test('for another platform the licences are read out of the downloaded archive, and the tmp folder goes', { skip: process.platform === 'win32' }, async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'licenses-cov-'));
  try {
    const src = path.join(dir, 'src');
    fs.mkdirSync(src);
    fs.writeFileSync(path.join(src, 'LICENSE'), 'electron licence\n');
    fs.writeFileSync(path.join(src, 'LICENSES.chromium.html'), '<p>chromium</p>');
    fs.writeFileSync(path.join(src, 'unwanted.txt'), 'left in the archive');
    const archive = path.join(dir, 'electron.zip');
    const made = spawnSync('/usr/bin/tar', ['-cf', archive, '-C', src, 'LICENSE', 'LICENSES.chromium.html', 'unwanted.txt']);
    assert.equal(made.status, 0, String(made.stderr));
    const platform = process.platform === 'darwin' ? 'win32' : 'darwin';
    const asked = [];
    const before = fs.readdirSync(os.tmpdir()).filter((name) => name.startsWith('electron-licenses-'));
    const found = await fetchElectronLicenses(
      { platform, arch: 'arm64' },
      {
        download: async (options) => {
          asked.push(options);
          return archive;
        },
      },
    );
    assert.equal(found.license.toString(), 'electron licence\n');
    assert.equal(found.chromium.toString(), '<p>chromium</p>');
    assert.equal(asked.length, 1);
    assert.deepEqual([asked[0].platform, asked[0].arch, asked[0].artifactName], [platform, 'arm64', 'electron']);
    assert.match(asked[0].version, /^\d+\.\d+\.\d+/);
    assert.equal(typeof asked[0].checksums, 'object');
    const after = fs.readdirSync(os.tmpdir()).filter((name) => name.startsWith('electron-licenses-'));
    assert.deepEqual(after.sort(), before.sort());
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('an archive that cannot be opened stops the licences and leaves no tmp folder', { skip: process.platform === 'win32' }, async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'licenses-cov-'));
  try {
    const broken = path.join(dir, 'broken.zip');
    fs.writeFileSync(broken, 'not an archive');
    const before = fs.readdirSync(os.tmpdir()).filter((name) => name.startsWith('electron-licenses-'));
    const platform = process.platform === 'darwin' ? 'win32' : 'darwin';
    await assert.rejects(fetchElectronLicenses({ platform, arch: 'x64' }, { download: async () => broken }));
    const after = fs.readdirSync(os.tmpdir()).filter((name) => name.startsWith('electron-licenses-'));
    assert.deepEqual(after.sort(), before.sort());
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('without a download of its own it asks @electron/get for the artifact', { skip: process.platform === 'win32' }, async () => {
  const resolved = require.resolve(ELECTRON_GET, { paths: [path.dirname(require.resolve('../scripts/after-pack-licenses'))] });
  const saved = require.cache[resolved];
  const asked = [];
  require.cache[resolved] = {
    id: resolved,
    filename: resolved,
    loaded: true,
    children: [],
    paths: [],
    exports: {
      downloadArtifact: async (options) => {
        asked.push(options);
        return path.join(os.tmpdir(), 'licenses-cov-missing.zip');
      },
    },
  };
  try {
    const platform = process.platform === 'darwin' ? 'win32' : 'darwin';
    await assert.rejects(fetchElectronLicenses({ platform, arch: 'x64' }));
    assert.equal(asked.length, 1);
    assert.equal(asked[0].artifactName, 'electron');
  } finally {
    if (saved) require.cache[resolved] = saved;
    else delete require.cache[resolved];
  }
});
