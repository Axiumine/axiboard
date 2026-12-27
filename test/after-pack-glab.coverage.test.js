// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// scripts/after-pack-glab.js: the cache of glab builds, the download of one (from
// a stub, never the network) and its unpacking with the real tar, and the
// question to GitLab for the latest version (answered by a stub of fetch).
const test = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawnSync } = require('node:child_process');

const commonPath = require.resolve('../scripts/after-pack-common');
const glabPath = require.resolve('../scripts/after-pack-glab');

/** after-pack-glab loaded with `download` replaced by `fake` (a map of url to Buffer, or an Error). */
function loadGlab(fake) {
  const savedCommon = require.cache[commonPath];
  const savedGlab = require.cache[glabPath];
  const real = require(commonPath);
  const requested = [];
  require.cache[commonPath] = {
    id: commonPath,
    filename: commonPath,
    loaded: true,
    children: [],
    paths: [],
    exports: {
      ...real,
      download: async (url) => {
        requested.push(url);
        const answer = fake(url);
        if (answer instanceof Error) throw answer;
        return answer;
      },
    },
  };
  delete require.cache[glabPath];
  const glab = require(glabPath);
  const restore = () => {
    if (savedCommon) require.cache[commonPath] = savedCommon;
    else delete require.cache[commonPath];
    if (savedGlab) require.cache[glabPath] = savedGlab;
    else delete require.cache[glabPath];
  };
  return { glab, requested, restore };
}

function withTempDir(fn) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'glab-cov-'));
  const finish = () => fs.rmSync(dir, { recursive: true, force: true });
  let result;
  try {
    result = fn(dir);
  } catch (err) {
    finish();
    throw err;
  }
  return Promise.resolve(result).finally(finish);
}

/** A tar.gz of `files` (path inside the archive to text), made with the real tar. */
function makeArchive(dir, files) {
  const src = path.join(dir, 'src');
  for (const [name, text] of Object.entries(files)) {
    fs.mkdirSync(path.dirname(path.join(src, name)), { recursive: true });
    fs.writeFileSync(path.join(src, name), text);
  }
  const archive = path.join(dir, 'a.tar.gz');
  const made = spawnSync('/usr/bin/tar', ['-czf', archive, '-C', src, '.']);
  assert.equal(made.status, 0, String(made.stderr));
  return fs.readFileSync(archive);
}

const sha = (buffer) => crypto.createHash('sha256').update(buffer).digest('hex');
const LINUX = { name: 'linux_amd64', ext: 'tar.gz', exe: 'glab' };

/** The answers of a release: its checksums file and its archive. */
function release(version, archive, { sum = sha(archive) } = {}) {
  return (url) => {
    if (url.endsWith('/checksums.txt')) return Buffer.from(`${sum}  glab_${version}_linux_amd64.tar.gz\n`);
    if (url.endsWith('glab_' + version + '_linux_amd64.tar.gz')) return archive;
    return new Error(`unexpected ${url}`);
  };
}

test('a build is downloaded, checked, unpacked and kept in the cache with its licence', { skip: process.platform === 'win32' }, () =>
  withTempDir(async (dir) => {
    const archive = makeArchive(dir, { 'glab_9.9.9_linux_amd64/bin/glab': '#!/bin/sh\n', 'glab_9.9.9_linux_amd64/LICENSE': 'MIT text\n' });
    const { glab, requested, restore } = loadGlab(release('9.9.9', archive));
    try {
      const cache = path.join(dir, 'cache');
      const files = await glab.fetchGlab(LINUX, { version: '9.9.9', cache });
      assert.deepEqual(files, { bin: path.join(cache, '9.9.9', 'linux_amd64', 'glab'), license: path.join(cache, '9.9.9', 'linux_amd64', 'LICENSE') });
      assert.equal(fs.readFileSync(files.bin, 'utf8'), '#!/bin/sh\n');
      assert.equal(fs.statSync(files.bin).mode & 0o777, 0o755);
      assert.equal(fs.readFileSync(files.license, 'utf8'), 'MIT text\n');
      assert.equal(requested.length, 2);
      assert.match(requested[0], /\/v9\.9\.9\/downloads\/checksums\.txt$/);
      // A second call finds both files and downloads nothing.
      assert.deepEqual(await glab.fetchGlab(LINUX, { version: '9.9.9', cache }), files);
      assert.equal(requested.length, 2);
    } finally {
      restore();
    }
  }),
);

test("an archive without a LICENSE gets the notice of the project's, and the tmp folder is gone", { skip: process.platform === 'win32' }, () =>
  withTempDir(async (dir) => {
    const archive = makeArchive(dir, { 'top/bin/glab': 'bin' });
    const { glab, restore } = loadGlab(release('9.9.8', archive));
    try {
      const before = fs.readdirSync(os.tmpdir()).filter((n) => n.startsWith('glab-') && !n.startsWith('glab-cov-'));
      const files = await glab.fetchGlab(LINUX, { version: '9.9.8', cache: path.join(dir, 'cache') });
      assert.match(fs.readFileSync(files.license, 'utf8'), /^GitLab CLI, MIT License: https:\/\/gitlab\.com\/gitlab-org\/cli\//);
      const after = fs.readdirSync(os.tmpdir()).filter((n) => n.startsWith('glab-') && !n.startsWith('glab-cov-'));
      assert.deepEqual(after.sort(), before.sort());
    } finally {
      restore();
    }
  }),
);

test('a release without the asset, a wrong checksum and an archive without bin/glab each stop the fetch', { skip: process.platform === 'win32' }, () =>
  withTempDir(async (dir) => {
    const archive = makeArchive(dir, { 'top/readme': 'no binary here', 'top/other/glab': 'not in a bin folder' });
    const cache = path.join(dir, 'cache');
    const cases = [
      [() => Buffer.from(`${'0'.repeat(64)}  something-else.zip\n`), /glab 9\.9\.7 has no glab_9\.9\.7_linux_amd64\.tar\.gz/],
      [release('9.9.7', archive, { sum: '0'.repeat(64) }), /linux_amd64: checksum mismatch/],
      [release('9.9.7', archive), /the archive has no bin\/glab/],
      [() => new Error('HTTP 404'), /HTTP 404/],
    ];
    for (const [fake, message] of cases) {
      const { glab, restore } = loadGlab(fake);
      try {
        await assert.rejects(glab.fetchGlab(LINUX, { version: '9.9.7', cache }), message);
      } finally {
        restore();
      }
    }
    assert.equal(fs.existsSync(path.join(cache, '9.9.7', 'linux_amd64', 'glab')), false);
  }),
);

test('the first glab found is the one in a folder called bin, however deep', { skip: process.platform === 'win32' }, () =>
  withTempDir(async (dir) => {
    const archive = makeArchive(dir, {
      'a/nested/deeper/readme': 'x',
      'a/glab': 'outside bin',
      'z/bin/glab': 'inside bin',
      'z/LICENSE': 'licence',
      'a/b/LICENSE.md': 'not it',
    });
    const { glab, restore } = loadGlab(release('9.9.6', archive));
    try {
      const files = await glab.fetchGlab(LINUX, { version: '9.9.6', cache: path.join(dir, 'cache') });
      assert.equal(fs.readFileSync(files.bin, 'utf8'), 'inside bin');
      assert.equal(fs.readFileSync(files.license, 'utf8'), 'licence');
    } finally {
      restore();
    }
  }),
);

test('the cache is where the platform keeps caches unless GLAB_CACHE says otherwise', () =>
  withTempDir(async (dir) => {
    const { glab, restore } = loadGlab(() => new Error('the cache holds it'));
    const saved = { platform: process.platform, home: process.env.HOME, cache: process.env.GLAB_CACHE, xdg: process.env.XDG_CACHE_HOME, local: process.env.LOCALAPPDATA };
    const seed = (root) => {
      const folder = path.join(root, glab.GLAB_VERSION, 'linux_amd64');
      fs.mkdirSync(folder, { recursive: true });
      fs.writeFileSync(path.join(folder, 'glab'), 'cached');
      fs.writeFileSync(path.join(folder, 'LICENSE'), 'licence');
    };
    const setPlatform = (value) => Object.defineProperty(process, 'platform', { value, configurable: true });
    try {
      process.env.HOME = dir;
      delete process.env.GLAB_CACHE;
      delete process.env.XDG_CACHE_HOME;
      delete process.env.LOCALAPPDATA;
      setPlatform('linux');
      seed(path.join(dir, '.cache', 'axiboard', 'glab'));
      assert.equal((await glab.fetchGlab(LINUX)).bin, path.join(dir, '.cache', 'axiboard', 'glab', glab.GLAB_VERSION, 'linux_amd64', 'glab'));
      process.env.XDG_CACHE_HOME = path.join(dir, 'xdg');
      seed(path.join(dir, 'xdg', 'axiboard', 'glab'));
      assert.match((await glab.fetchGlab(LINUX)).bin, /xdg/);
      setPlatform('darwin');
      seed(path.join(dir, 'Library', 'Caches', 'axiboard', 'glab'));
      assert.match((await glab.fetchGlab(LINUX)).bin, /Library[\\/]Caches/);
      setPlatform('win32');
      seed(path.join(dir, 'AppData', 'Local', 'axiboard', 'glab'));
      assert.match((await glab.fetchGlab(LINUX)).bin, /AppData[\\/]Local/);
      process.env.LOCALAPPDATA = path.join(dir, 'local');
      seed(path.join(dir, 'local', 'axiboard', 'glab'));
      assert.match((await glab.fetchGlab(LINUX)).bin, /local/);
      process.env.GLAB_CACHE = path.join(dir, 'chosen');
      seed(process.env.GLAB_CACHE);
      assert.match((await glab.fetchGlab(LINUX)).bin, /chosen/);
    } finally {
      setPlatform(saved.platform);
      for (const [key, name] of [
        ['home', 'HOME'],
        ['cache', 'GLAB_CACHE'],
        ['xdg', 'XDG_CACHE_HOME'],
        ['local', 'LOCALAPPDATA'],
      ]) {
        if (saved[key] === undefined) delete process.env[name];
        else process.env[name] = saved[key];
      }
      restore();
    }
  }));

test('on Windows the archive is opened with the tar of System32', () =>
  withTempDir(async (dir) => {
    const fake = Buffer.from('not an archive');
    const { glab, restore } = loadGlab((url) => (url.endsWith('/checksums.txt') ? Buffer.from(`${sha(fake)}  glab_9.9.5_windows_amd64.zip\n`) : fake));
    const saved = { platform: process.platform, root: process.env.SystemRoot };
    try {
      Object.defineProperty(process, 'platform', { value: 'win32', configurable: true });
      process.env.SystemRoot = path.join(dir, 'Windows');
      await assert.rejects(glab.fetchGlab({ name: 'windows_amd64', ext: 'zip', exe: 'glab.exe' }, { version: '9.9.5', cache: path.join(dir, 'cache') }), /ENOENT|tar\.exe/);
      delete process.env.SystemRoot;
      await assert.rejects(glab.fetchGlab({ name: 'windows_amd64', ext: 'zip', exe: 'glab.exe' }, { version: '9.9.5', cache: path.join(dir, 'cache') }), /ENOENT|tar\.exe/);
    } finally {
      Object.defineProperty(process, 'platform', { value: saved.platform, configurable: true });
      if (saved.root === undefined) delete process.env.SystemRoot;
      else process.env.SystemRoot = saved.root;
      restore();
    }
  }));

/** Runs `fn` with fetch answered by `answer`; the requests are returned with the result. */
async function withFetch(answer, fn) {
  const saved = globalThis.fetch;
  const requests = [];
  globalThis.fetch = async (url, options) => {
    requests.push({ url, headers: options.headers });
    return answer(url);
  };
  try {
    return { result: await fn(), requests };
  } finally {
    globalThis.fetch = saved;
  }
}

test('the latest glab is read from GitLab, and is null for anything odd', async () => {
  const { glab, restore } = loadGlab(() => new Error('no download'));
  try {
    const ok = (tag) => ({ ok: true, json: async () => ({ tag_name: tag }) });
    const plain = await withFetch(
      () => ok('v1.200.1'),
      () => glab.latestGlab(),
    );
    assert.equal(plain.result, '1.200.1');
    assert.equal(plain.requests[0].url, 'https://gitlab.com/api/v4/projects/gitlab-org%2Fcli/releases/permalink/latest');
    assert.equal(plain.requests[0].headers.Authorization, undefined);
    assert.equal(plain.requests[0].headers['User-Agent'], 'axiboard-build');
    assert.equal(
      (
        await withFetch(
          () => ok('nightly'),
          () => glab.latestGlab(),
        )
      ).result,
      null,
    );
    assert.equal(
      (
        await withFetch(
          () => ok(5),
          () => glab.latestGlab(),
        )
      ).result,
      null,
    );
    assert.equal(
      (
        await withFetch(
          () => ({ ok: false }),
          () => glab.latestGlab(),
        )
      ).result,
      null,
    );
    assert.equal(
      (
        await withFetch(
          () => {
            throw new Error('offline');
          },
          () => glab.latestGlab(),
        )
      ).result,
      null,
    );
  } finally {
    restore();
  }
});

test('a build asks GitLab for the latest glab once, and tells when it is newer', async () => {
  const { glab, restore } = loadGlab(() => new Error('no download'));
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'glab-cov-'));
  try {
    const bin = path.join(dir, 'fetched');
    fs.writeFileSync(bin, 'glab');
    const license = path.join(dir, 'fetched-LICENSE');
    fs.writeFileSync(license, 'MIT');
    const context = { electronPlatformName: 'linux', arch: 1, appOutDir: path.join(dir, 'out'), packager: { appInfo: { productFilename: 'App' } } };
    const lines = [];
    const options = { fetchBinary: async () => ({ bin, license }), env: { GITHUB_ACTIONS: 'true' }, log: (line) => lines.push(line) };
    const first = await withFetch(
      () => ({ ok: true, json: async () => ({ tag_name: 'v99.0.0' }) }),
      async () => {
        await glab.afterPack(context, options);
        return glab.afterPack(context, options);
      },
    );
    assert.equal(first.requests.length, 1);
    assert.equal(lines.filter((l) => l.startsWith('::warning::glab 99.0.0 is out')).length, 2);
    assert.equal(fs.readFileSync(path.join(dir, 'out', 'resources', 'bin', 'glab.LICENSE'), 'utf8'), 'MIT');
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
    restore();
  }
});

test('a build for a platform or an arch glab has none for ships nothing and says so', async () => {
  const { glab, restore } = loadGlab(() => new Error('no download'));
  try {
    const lines = [];
    const context = { electronPlatformName: 'linux', arch: 0, appOutDir: 'out', packager: { appInfo: { productFilename: 'App' } } };
    assert.equal(await glab.afterPack(context, { env: {}, log: (line) => lines.push(line) }), null);
    assert.deepEqual(lines, ['  • glab: none for linux-ia32; the GitLab views need one installed on the computer there']);
    assert.equal(await glab.afterPack({ ...context, arch: 'riscv' }, { env: {}, log: (line) => lines.push(line) }), null);
    assert.match(lines[1], /none for linux-riscv/);
  } finally {
    restore();
  }
});
