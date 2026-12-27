// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// scripts/after-pack-gh.js: the cache of gh builds, the download of one (from
// a stub, never the network) and its unpacking with the real tar, and the
// question to GitHub for the latest version (answered by a stub of fetch).
const test = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawnSync } = require('node:child_process');

const commonPath = require.resolve('../scripts/after-pack-common');
const ghPath = require.resolve('../scripts/after-pack-gh');

/** after-pack-gh loaded with `download` replaced by `fake` (a map of url to Buffer, or an Error). */
function loadGh(fake) {
  const savedCommon = require.cache[commonPath];
  const savedGh = require.cache[ghPath];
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
  delete require.cache[ghPath];
  const gh = require(ghPath);
  const restore = () => {
    if (savedCommon) require.cache[commonPath] = savedCommon;
    else delete require.cache[commonPath];
    if (savedGh) require.cache[ghPath] = savedGh;
    else delete require.cache[ghPath];
  };
  return { gh, requested, restore };
}

function withTempDir(fn) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'gh-cov-'));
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
const LINUX = { name: 'linux_amd64', ext: 'tar.gz', exe: 'gh' };

/** The answers of a release: its checksums file and its archive. */
function release(version, archive, { sum = sha(archive) } = {}) {
  return (url) => {
    if (url.endsWith('_checksums.txt')) return Buffer.from(`${sum}  gh_${version}_linux_amd64.tar.gz\n`);
    if (url.endsWith('gh_' + version + '_linux_amd64.tar.gz')) return archive;
    return new Error(`unexpected ${url}`);
  };
}

test('a build is downloaded, checked, unpacked and kept in the cache with its licence', { skip: process.platform === 'win32' }, () =>
  withTempDir(async (dir) => {
    const archive = makeArchive(dir, { 'gh_9.9.9_linux_amd64/bin/gh': '#!/bin/sh\n', 'gh_9.9.9_linux_amd64/LICENSE': 'MIT text\n' });
    const { gh, requested, restore } = loadGh(release('9.9.9', archive));
    try {
      const cache = path.join(dir, 'cache');
      const files = await gh.fetchGh(LINUX, { version: '9.9.9', cache });
      assert.deepEqual(files, { bin: path.join(cache, '9.9.9', 'linux_amd64', 'gh'), license: path.join(cache, '9.9.9', 'linux_amd64', 'LICENSE') });
      assert.equal(fs.readFileSync(files.bin, 'utf8'), '#!/bin/sh\n');
      assert.equal(fs.statSync(files.bin).mode & 0o777, 0o755);
      assert.equal(fs.readFileSync(files.license, 'utf8'), 'MIT text\n');
      assert.equal(requested.length, 2);
      assert.match(requested[0], /\/v9\.9\.9\/gh_9\.9\.9_checksums\.txt$/);
      // A second call finds both files and downloads nothing.
      assert.deepEqual(await gh.fetchGh(LINUX, { version: '9.9.9', cache }), files);
      assert.equal(requested.length, 2);
    } finally {
      restore();
    }
  }),
);

test("an archive without a LICENSE gets the notice of the project's, and the tmp folder is gone", { skip: process.platform === 'win32' }, () =>
  withTempDir(async (dir) => {
    const archive = makeArchive(dir, { 'top/bin/gh': 'bin' });
    const { gh, restore } = loadGh(release('9.9.8', archive));
    try {
      const before = fs.readdirSync(os.tmpdir()).filter((n) => n.startsWith('gh-') && !n.startsWith('gh-cov-'));
      const files = await gh.fetchGh(LINUX, { version: '9.9.8', cache: path.join(dir, 'cache') });
      assert.match(fs.readFileSync(files.license, 'utf8'), /^GitHub CLI, MIT License: https:\/\/github\.com\/cli\/cli\//);
      const after = fs.readdirSync(os.tmpdir()).filter((n) => n.startsWith('gh-') && !n.startsWith('gh-cov-'));
      assert.deepEqual(after.sort(), before.sort());
    } finally {
      restore();
    }
  }),
);

test('a release without the asset, a wrong checksum and an archive without bin/gh each stop the fetch', { skip: process.platform === 'win32' }, () =>
  withTempDir(async (dir) => {
    const archive = makeArchive(dir, { 'top/readme': 'no binary here', 'top/other/gh': 'not in a bin folder' });
    const cache = path.join(dir, 'cache');
    const cases = [
      [() => Buffer.from(`${'0'.repeat(64)}  something-else.zip\n`), /gh 9\.9\.7 has no gh_9\.9\.7_linux_amd64\.tar\.gz/],
      [release('9.9.7', archive, { sum: '0'.repeat(64) }), /linux_amd64: checksum mismatch/],
      [release('9.9.7', archive), /the archive has no bin\/gh/],
      [() => new Error('HTTP 404'), /HTTP 404/],
    ];
    for (const [fake, message] of cases) {
      const { gh, restore } = loadGh(fake);
      try {
        await assert.rejects(gh.fetchGh(LINUX, { version: '9.9.7', cache }), message);
      } finally {
        restore();
      }
    }
    assert.equal(fs.existsSync(path.join(cache, '9.9.7', 'linux_amd64', 'gh')), false);
  }),
);

test('the first gh found is the one in a folder called bin, however deep', { skip: process.platform === 'win32' }, () =>
  withTempDir(async (dir) => {
    const archive = makeArchive(dir, {
      'a/nested/deeper/readme': 'x',
      'a/gh': 'outside bin',
      'z/bin/gh': 'inside bin',
      'z/LICENSE': 'licence',
      'a/b/LICENSE.md': 'not it',
    });
    const { gh, restore } = loadGh(release('9.9.6', archive));
    try {
      const files = await gh.fetchGh(LINUX, { version: '9.9.6', cache: path.join(dir, 'cache') });
      assert.equal(fs.readFileSync(files.bin, 'utf8'), 'inside bin');
      assert.equal(fs.readFileSync(files.license, 'utf8'), 'licence');
    } finally {
      restore();
    }
  }),
);

test('the cache is where the platform keeps caches unless GH_CACHE says otherwise', () =>
  withTempDir(async (dir) => {
    const { gh, restore } = loadGh(() => new Error('the cache holds it'));
    const saved = { platform: process.platform, home: process.env.HOME, cache: process.env.GH_CACHE, xdg: process.env.XDG_CACHE_HOME, local: process.env.LOCALAPPDATA };
    const seed = (root) => {
      const folder = path.join(root, gh.GH_VERSION, 'linux_amd64');
      fs.mkdirSync(folder, { recursive: true });
      fs.writeFileSync(path.join(folder, 'gh'), 'cached');
      fs.writeFileSync(path.join(folder, 'LICENSE'), 'licence');
    };
    const setPlatform = (value) => Object.defineProperty(process, 'platform', { value, configurable: true });
    try {
      process.env.HOME = dir;
      delete process.env.GH_CACHE;
      delete process.env.XDG_CACHE_HOME;
      delete process.env.LOCALAPPDATA;
      setPlatform('linux');
      seed(path.join(dir, '.cache', 'axiboard', 'gh'));
      assert.equal((await gh.fetchGh(LINUX)).bin, path.join(dir, '.cache', 'axiboard', 'gh', gh.GH_VERSION, 'linux_amd64', 'gh'));
      process.env.XDG_CACHE_HOME = path.join(dir, 'xdg');
      seed(path.join(dir, 'xdg', 'axiboard', 'gh'));
      assert.match((await gh.fetchGh(LINUX)).bin, /xdg/);
      setPlatform('darwin');
      seed(path.join(dir, 'Library', 'Caches', 'axiboard', 'gh'));
      assert.match((await gh.fetchGh(LINUX)).bin, /Library[\\/]Caches/);
      setPlatform('win32');
      seed(path.join(dir, 'AppData', 'Local', 'axiboard', 'gh'));
      assert.match((await gh.fetchGh(LINUX)).bin, /AppData[\\/]Local/);
      process.env.LOCALAPPDATA = path.join(dir, 'local');
      seed(path.join(dir, 'local', 'axiboard', 'gh'));
      assert.match((await gh.fetchGh(LINUX)).bin, /local/);
      process.env.GH_CACHE = path.join(dir, 'chosen');
      seed(process.env.GH_CACHE);
      assert.match((await gh.fetchGh(LINUX)).bin, /chosen/);
    } finally {
      setPlatform(saved.platform);
      for (const [key, name] of [
        ['home', 'HOME'],
        ['cache', 'GH_CACHE'],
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
    const { gh, restore } = loadGh((url) => (url.endsWith('_checksums.txt') ? Buffer.from(`${sha(fake)}  gh_9.9.5_windows_amd64.zip\n`) : fake));
    const saved = { platform: process.platform, root: process.env.SystemRoot };
    try {
      Object.defineProperty(process, 'platform', { value: 'win32', configurable: true });
      process.env.SystemRoot = path.join(dir, 'Windows');
      await assert.rejects(gh.fetchGh({ name: 'windows_amd64', ext: 'zip', exe: 'gh.exe' }, { version: '9.9.5', cache: path.join(dir, 'cache') }), /ENOENT|tar\.exe/);
      delete process.env.SystemRoot;
      await assert.rejects(gh.fetchGh({ name: 'windows_amd64', ext: 'zip', exe: 'gh.exe' }, { version: '9.9.5', cache: path.join(dir, 'cache') }), /ENOENT|tar\.exe/);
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

test('the latest gh is read from GitHub with the token when there is one, and is null for anything odd', async () => {
  const { gh, restore } = loadGh(() => new Error('no download'));
  try {
    const ok = (tag) => ({ ok: true, json: async () => ({ tag_name: tag }) });
    const plain = await withFetch(
      () => ok('v2.200.1'),
      () => gh.latestGh({ env: {} }),
    );
    assert.equal(plain.result, '2.200.1');
    assert.equal(plain.requests[0].url, 'https://api.github.com/repos/cli/cli/releases/latest');
    assert.equal(plain.requests[0].headers.Authorization, undefined);
    assert.equal(plain.requests[0].headers['User-Agent'], 'axiboard-build');
    const withToken = await withFetch(
      () => ok('2.1.0'),
      () => gh.latestGh({ env: { GITHUB_TOKEN: 'secret-a' } }),
    );
    assert.equal(withToken.requests[0].headers.Authorization, 'Bearer secret-a');
    const ghToken = await withFetch(
      () => ok('2.1.0'),
      () => gh.latestGh({ env: { GH_TOKEN: 'secret-b', GITHUB_TOKEN: 'secret-a' } }),
    );
    assert.equal(ghToken.requests[0].headers.Authorization, 'Bearer secret-b');
    assert.equal(
      (
        await withFetch(
          () => ok('nightly'),
          () => gh.latestGh({ env: {} }),
        )
      ).result,
      null,
    );
    assert.equal(
      (
        await withFetch(
          () => ok(5),
          () => gh.latestGh({ env: {} }),
        )
      ).result,
      null,
    );
    assert.equal(
      (
        await withFetch(
          () => ({ ok: false }),
          () => gh.latestGh({ env: {} }),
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
          () => gh.latestGh({ env: {} }),
        )
      ).result,
      null,
    );
  } finally {
    restore();
  }
});

test('a build asks GitHub for the latest gh once, and tells when it is newer', async () => {
  const { gh, restore } = loadGh(() => new Error('no download'));
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'gh-cov-'));
  try {
    const bin = path.join(dir, 'fetched');
    fs.writeFileSync(bin, 'gh');
    const context = { electronPlatformName: 'linux', arch: 1, appOutDir: path.join(dir, 'out'), packager: { appInfo: { productFilename: 'App' } } };
    const lines = [];
    const options = { fetchBinary: async () => ({ bin, license: '' }), env: { GITHUB_ACTIONS: 'true' }, log: (line) => lines.push(line) };
    const first = await withFetch(
      () => ({ ok: true, json: async () => ({ tag_name: 'v99.0.0' }) }),
      async () => {
        await gh.afterPack(context, options);
        return gh.afterPack(context, options);
      },
    );
    assert.equal(first.requests.length, 1);
    assert.equal(lines.filter((l) => l.startsWith('::warning::gh 99.0.0 is out')).length, 2);
    assert.equal(fs.existsSync(path.join(dir, 'out', 'resources', 'bin', 'gh.LICENSE')), false);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
    restore();
  }
});

test('a build for a platform or an arch gh has none for ships nothing and says so', async () => {
  const { gh, restore } = loadGh(() => new Error('no download'));
  try {
    const lines = [];
    const context = { electronPlatformName: 'linux', arch: 0, appOutDir: 'out', packager: { appInfo: { productFilename: 'App' } } };
    assert.equal(await gh.afterPack(context, { env: {}, log: (line) => lines.push(line) }), null);
    assert.deepEqual(lines, ['  • gh: none for linux-ia32; the Pull Requests view needs one installed on the computer there']);
    assert.equal(await gh.afterPack({ ...context, arch: 'riscv' }, { env: {}, log: (line) => lines.push(line) }), null);
    assert.match(lines[1], /none for linux-riscv/);
  } finally {
    restore();
  }
});
