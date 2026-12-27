// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');

const { afterPack, glabTarget, assetName, checksumFor, GLAB_VERSION } = require('../scripts/after-pack-glab');
const combined = require('../scripts/after-pack');
const pkg = require('../package.json');

function packed(platform, arch) {
  const appOutDir = fs.mkdtempSync(path.join(os.tmpdir(), 'after-pack-glab-'));
  const bin = path.join(appOutDir, 'fetched-glab');
  const license = path.join(appOutDir, 'fetched-LICENSE');
  fs.writeFileSync(bin, '#!/bin/sh\n');
  fs.writeFileSync(license, 'MIT License\n');
  const context = { electronPlatformName: platform, arch, appOutDir, packager: { appInfo: { productFilename: 'Axiboard' } } };
  return { context, appOutDir, fetched: { bin, license } };
}

test('the build runs one afterPack hook, which puts herdr-core, gh and glab in the app', () => {
  assert.equal(pkg.build.afterPack, 'scripts/after-pack.js');
  assert.equal(typeof combined, 'function');
  assert.equal(combined.default, combined);
});

test('glabTarget names the GitLab CLI build of each Mac, Linux and Windows', () => {
  assert.deepEqual(glabTarget('darwin', 'arm64'), { name: 'darwin_arm64', ext: 'tar.gz', exe: 'glab' });
  assert.deepEqual(glabTarget('darwin', 'x64'), { name: 'darwin_amd64', ext: 'tar.gz', exe: 'glab' });
  assert.deepEqual(glabTarget('linux', 'x64'), { name: 'linux_amd64', ext: 'tar.gz', exe: 'glab' });
  assert.deepEqual(glabTarget('linux', 'arm64'), { name: 'linux_arm64', ext: 'tar.gz', exe: 'glab' });
  assert.deepEqual(glabTarget('win32', 'x64'), { name: 'windows_amd64', ext: 'zip', exe: 'glab.exe' });
  assert.deepEqual(glabTarget('win32', 'arm64'), { name: 'windows_arm64', ext: 'zip', exe: 'glab.exe' });
  assert.equal(glabTarget('darwin', 'universal'), null);
  assert.equal(glabTarget('linux', 'armv7l'), null);
  assert.equal(assetName(glabTarget('darwin', 'arm64'), '2.105.0'), 'glab_2.105.0_darwin_arm64.tar.gz');
  assert.equal(assetName(glabTarget('linux', 'x64'), '2.105.0'), 'glab_2.105.0_linux_amd64.tar.gz');
});

test("checksumFor reads the release's checksums file", () => {
  const sums = [`${'a'.repeat(64)}  glab_2.105.0_linux_amd64.tar.gz`, `${'B'.repeat(64)}  glab_2.105.0_darwin_arm64.tar.gz`, ''].join('\n');
  assert.equal(checksumFor(sums, 'glab_2.105.0_darwin_arm64.tar.gz'), 'b'.repeat(64));
  assert.equal(checksumFor(sums, 'glab_2.105.0_linux_amd64.tar.gz'), 'a'.repeat(64));
  assert.equal(checksumFor(sums, 'glab_2.105.0_darwin_amd64.tar.gz'), null);
});

test("afterPack puts the arch's glab in the app as bin/glab, executable, with its licence", async () => {
  const { context, appOutDir, fetched } = packed('darwin', 3);
  const asked = [];
  const dest = await afterPack(context, {
    fetchBinary: async (target) => {
      asked.push(target.name);
      return fetched;
    },
    latest: async () => null,
    env: {},
    log: () => {},
  });
  const bin = path.join(appOutDir, 'Axiboard.app', 'Contents', 'Resources', 'bin');
  assert.deepEqual(asked, ['darwin_arm64']);
  assert.equal(dest, path.join(bin, 'glab'));
  assert.equal(fs.statSync(dest).mode & 0o111, 0o111);
  assert.equal(fs.readFileSync(path.join(bin, 'glab.LICENSE'), 'utf8'), 'MIT License\n');
});

test('afterPack puts glab.exe in a Windows app and glab in a Linux one', async () => {
  const win = packed('win32', 1);
  assert.equal(await afterPack(win.context, { fetchBinary: async () => win.fetched, latest: async () => null, env: {}, log: () => {} }), path.join(win.appOutDir, 'resources', 'bin', 'glab.exe'));
  const linux = packed('linux', 1);
  assert.equal(await afterPack(linux.context, { fetchBinary: async () => linux.fetched, latest: async () => null, env: {}, log: () => {} }), path.join(linux.appOutDir, 'resources', 'bin', 'glab'));
});

test('afterPack stops the build when glab cannot be fetched, unless it is left out on purpose', async () => {
  const { context } = packed('linux', 1);
  const failing = async () => {
    throw new Error('offline');
  };
  await assert.rejects(afterPack(context, { fetchBinary: failing, env: {}, log: () => {} }), /linux_amd64.*offline.*AXIBOARD_SKIP_GLAB/s);
  assert.equal(await afterPack(context, { fetchBinary: failing, env: { AXIBOARD_SKIP_GLAB: '1' }, log: () => {} }), null);
});

test('afterPack says when GitLab has a newer glab, as a warning in GitHub Actions', async () => {
  const { context, fetched } = packed('darwin', 3);
  const lines = [];
  const options = { fetchBinary: async () => fetched, latest: async () => '9.9.9', log: (line) => lines.push(line) };
  await afterPack(context, { ...options, env: {} });
  await afterPack(context, { ...options, env: { GITHUB_ACTIONS: 'true' } });
  assert.ok(lines.some((l) => l.includes(`glab 9.9.9 is out, the app carries ${GLAB_VERSION}`)));
  assert.ok(lines.some((l) => l.startsWith('::warning::glab 9.9.9 is out')));
  lines.length = 0;
  await afterPack(context, { ...options, latest: async () => GLAB_VERSION, env: {} });
  await afterPack(context, { ...options, latest: async () => null, env: {} });
  assert.equal(lines.filter((l) => l.includes('is out')).length, 0);
});
