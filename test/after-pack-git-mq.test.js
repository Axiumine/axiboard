// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// scripts/after-pack-git-mq.js: git-mq compiled from the pinned commit (here
// with a stub in the place of git and cargo, never the network) and put in the
// app of each Mac and Linux.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const { afterPack, gitMqTarget, pinnedRev, buildGitMq, GIT_MQ_REV, LOCK, PATCH } = require('../scripts/after-pack-git-mq');
const { GIT_MQ_REV: APP_REV } = require('../src/main/merge-queue/git-mq-program');
const installers = require('../src/common/installers/default-installers.json').installers;

function folder(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'after-pack-git-mq-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  return dir;
}

function packed(t, platform, arch) {
  const appOutDir = folder(t);
  const bin = path.join(appOutDir, 'built-git-mq');
  const license = path.join(appOutDir, 'built-LICENSE');
  fs.writeFileSync(bin, '#!/bin/sh\n');
  fs.writeFileSync(license, 'MIT License\n');
  const context = { electronPlatformName: platform, arch, appOutDir, packager: { appInfo: { productFilename: 'Axiboard' } } };
  return { context, appOutDir, built: { bin, license } };
}

/** git and cargo: a checkout gets its LICENSE, an install its program. `calls` keeps what was run. */
function tools(calls) {
  return (file, args, options) => {
    calls.push({ file, args, env: options.env });
    if (file === 'git' && args.includes('checkout')) {
      fs.mkdirSync(args[1], { recursive: true });
      fs.writeFileSync(path.join(args[1], 'LICENSE'), 'git-mq licence\n');
    }
    if (file === 'cargo') {
      const source = args[args.indexOf('--path') + 1];
      assert.equal(fs.readFileSync(path.join(source, 'Cargo.lock'), 'utf8'), 'lock\n');
      const bin = path.join(args[args.indexOf('--root') + 1], 'bin');
      fs.mkdirSync(bin, { recursive: true });
      fs.writeFileSync(path.join(bin, 'git-mq'), 'program\n');
    }
  };
}

test('the commit built is the one the app is written for, in its code and in the installer entry', () => {
  assert.equal(GIT_MQ_REV, APP_REV);
  const entry = installers.find(({ url }) => url === 'https://github.com/stefanpenner/git-mq');
  assert.ok(entry.description.includes(`--rev ${GIT_MQ_REV} --locked`));
  assert.ok(fs.existsSync(LOCK));
  assert.throws(() => pinnedRev('const nothing = 1;'), /GIT_MQ_REV is not in/);
});

test('the patch takes git-mq off the lru with the flaw of IterMut, fixed in 0.16.3 (GHSA-rhfx-m35p-ff5j)', () => {
  assert.match(fs.readFileSync(PATCH, 'utf8'), /^\+ratatui = \{ version = "0\.30"/m);
  const versions = [...fs.readFileSync(LOCK, 'utf8').matchAll(/name = "lru"\r?\nversion = "(\d+)\.(\d+)\.(\d+)"/g)].map((found) => found.slice(1).map(Number));
  assert.ok(versions.length);
  for (const [major, minor, patch] of versions) assert.ok(major > 0 || minor > 16 || (minor === 16 && patch >= 3), `lru ${major}.${minor}.${patch}`);
});

test('a static musl program for Linux, the arch of each Mac, none for Windows', () => {
  assert.equal(gitMqTarget('darwin', 'arm64'), 'aarch64-apple-darwin');
  assert.equal(gitMqTarget('darwin', 'x64'), 'x86_64-apple-darwin');
  assert.equal(gitMqTarget('linux', 'x64'), 'x86_64-unknown-linux-musl');
  assert.equal(gitMqTarget('linux', 'arm64'), 'aarch64-unknown-linux-musl');
  assert.equal(gitMqTarget('win32', 'x64'), null);
  assert.equal(gitMqTarget('darwin', 'universal'), null);
});

test('it compiles the pinned commit with the lock file of the repository, four jobs, and keeps the result', (t) => {
  const cache = folder(t);
  const lock = path.join(cache, 'Cargo.lock');
  fs.writeFileSync(lock, 'lock\n');
  const calls = [];
  const options = { run: tools(calls), env: { GIT_MQ_CACHE: cache }, lock };
  const files = buildGitMq('aarch64-apple-darwin', options);
  assert.ok(files.bin.startsWith(path.join(cache, `${GIT_MQ_REV}-`)));
  assert.equal(fs.readFileSync(files.bin, 'utf8'), 'program\n');
  assert.equal(fs.readFileSync(files.license, 'utf8'), 'git-mq licence\n');
  assert.deepEqual(
    calls.map((c) => c.file),
    ['git', 'git', 'git', 'git', 'cargo'],
  );
  assert.ok(calls[1].args.includes(GIT_MQ_REV));
  assert.deepEqual(calls[3].args.slice(-2), ['apply', PATCH]);
  const cargo = calls[4];
  assert.deepEqual(cargo.args.slice(0, 3), ['install', '--locked', '--force']);
  assert.equal(cargo.args.at(-1), 'aarch64-apple-darwin');
  assert.equal(cargo.env.CARGO_BUILD_JOBS, '4');
  assert.equal(fs.existsSync(path.dirname(cargo.env.CARGO_TARGET_DIR)), false, 'the folder of the build goes');

  assert.deepEqual(buildGitMq('aarch64-apple-darwin', options), files);
  assert.equal(calls.length, 5, 'the second time it comes from the cache');

  // A licence that went missing, or another lock file, compiles again.
  fs.rmSync(files.license);
  buildGitMq('aarch64-apple-darwin', { ...options, env: { GIT_MQ_CACHE: cache, CARGO_BUILD_JOBS: '2' } });
  assert.equal(calls.at(-1).env.CARGO_BUILD_JOBS, '2');
});

test('without git or cargo the build says which is missing', (t) => {
  const cache = folder(t);
  assert.throws(() => buildGitMq('x86_64-apple-darwin', { env: { PATH: cache, Path: cache, GIT_MQ_CACHE: cache } }), /git/);
});

test("afterPack puts the arch's git-mq in the app as bin/git-mq, executable, with its licence", async (t) => {
  for (const [platform, arch, target, resources] of [
    ['darwin', 3, 'aarch64-apple-darwin', ['Axiboard.app', 'Contents', 'Resources']],
    ['linux', 1, 'x86_64-unknown-linux-musl', ['resources']],
  ]) {
    const { context, appOutDir, built } = packed(t, platform, arch);
    const asked = [];
    const dest = await afterPack(context, {
      build: (wanted) => {
        asked.push(wanted);
        return built;
      },
      env: {},
      log: () => {},
    });
    const bin = path.join(appOutDir, ...resources, 'bin');
    assert.deepEqual(asked, [target]);
    assert.equal(dest, path.join(bin, 'git-mq'));
    if (process.platform !== 'win32') assert.equal(fs.statSync(dest).mode & 0o111, 0o111);
    assert.equal(fs.readFileSync(path.join(bin, 'git-mq.LICENSE'), 'utf8'), 'MIT License\n');
  }
});

test('a build that cannot make it stops, in a release and on a computer, unless it is left out on purpose', async (t) => {
  const { context } = packed(t, 'linux', 1);
  const failing = () => {
    throw new Error('spawnSync cargo ENOENT');
  };
  for (const env of [{ AXIBOARD_RELEASE_BUILD: '1' }, {}]) {
    await assert.rejects(afterPack(context, { build: failing, env, log: () => {} }), /x86_64-unknown-linux-musl.*cargo ENOENT.*rustup target add x86_64-unknown-linux-musl.*AXIBOARD_SKIP_GIT_MQ=1/s);
  }
  const said = [];
  assert.equal(await afterPack(context, { build: failing, env: { AXIBOARD_SKIP_GIT_MQ: '1' }, log: (line) => said.push(line) }), null);
  assert.match(said[0], /left out \(AXIBOARD_SKIP_GIT_MQ=1\)/);
});

test('left to itself, afterPack compiles with what the environment has', async (t) => {
  const { context, appOutDir } = packed(t, 'linux', 1);
  const env = { PATH: appOutDir, Path: appOutDir, GIT_MQ_CACHE: path.join(appOutDir, 'cache') };
  await assert.rejects(afterPack(context, { env, log: () => {} }), /could not be built \(.*git/s);
});

test('a Windows app gets none, without an error', async (t) => {
  const { context } = packed(t, 'win32', 1);
  const said = [];
  assert.equal(await afterPack(context, { build: () => assert.fail('nothing to build'), log: (line) => said.push(line) }), null);
  assert.match(said[0], /none for win32-x64/);
  assert.equal(await afterPack({ ...context, arch: 9 }, { log: (line) => said.push(line) }), null);
  assert.match(said[1], /none for win32-9/);
});
