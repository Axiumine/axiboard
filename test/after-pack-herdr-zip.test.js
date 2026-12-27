// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What scripts/after-pack-herdr.js refuses or does differently from the plain
// run test/after-pack-herdr.test.js covers: a zip archive that is damaged or
// packed in a way it does not read, a download that fails or does not match
// its manifest, the cache's place on each platform, the latest version asked
// of releases.herdr.dev, and the versions compared.
const test = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('crypto');
const fs = require('fs');
const os = require('os');
const path = require('path');
const zlib = require('zlib');

const { afterPack, fetchHerdrCore, unzipInto, isNewerVersion, latestHerdrCore } = require('../scripts/after-pack-herdr');

const SIGNATURE = { local: 0x04034b50, central: 0x02014b50, end: 0x06054b50 };

function tempDir(t, prefix) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), prefix));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  return dir;
}

/** The local header, the name and the data of one entry of a zip archive. */
function localPart({ name, packed, size, method }) {
  const nameBytes = Buffer.from(name);
  const header = Buffer.alloc(30);
  header.writeUInt32LE(SIGNATURE.local, 0);
  header.writeUInt16LE(20, 4);
  header.writeUInt16LE(method, 8);
  header.writeUInt32LE(packed.length, 18);
  header.writeUInt32LE(size, 22);
  header.writeUInt16LE(nameBytes.length, 26);
  return Buffer.concat([header, nameBytes, packed]);
}

function centralPart({ name, packed, size, method }, offset) {
  const nameBytes = Buffer.from(name);
  const header = Buffer.alloc(46);
  header.writeUInt32LE(SIGNATURE.central, 0);
  header.writeUInt16LE(20, 4);
  header.writeUInt16LE(20, 6);
  header.writeUInt16LE(method, 10);
  header.writeUInt32LE(packed.length, 20);
  header.writeUInt32LE(size, 24);
  header.writeUInt16LE(nameBytes.length, 28);
  header.writeUInt32LE(offset, 42);
  return Buffer.concat([header, nameBytes]);
}

/**
 * A zip archive of `files` ([{ name, data, method }]: method 8 deflated, the
 * default, or 0 stored). The CRCs are left at 0: the archive's SHA-256 is what
 * is checked. `directory` is where its central directory starts.
 */
function zipOf(files) {
  const locals = [];
  const centrals = [];
  let offset = 0;
  for (const { name, data = '', method = 8 } of files) {
    const raw = Buffer.from(data);
    const part = { name, packed: method === 8 ? zlib.deflateRawSync(raw) : raw, size: raw.length, method };
    const local = localPart(part);
    locals.push(local);
    centrals.push(centralPart(part, offset));
    offset += local.length;
  }
  const directory = Buffer.concat(centrals);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(SIGNATURE.end, 0);
  end.writeUInt16LE(files.length, 8);
  end.writeUInt16LE(files.length, 10);
  end.writeUInt32LE(directory.length, 12);
  end.writeUInt32LE(offset, 16);
  return Object.assign(Buffer.concat([...locals, directory, end]), { directory: offset });
}

/** A copy of the archive with `change` applied to it. */
function damaged(archive, change) {
  const copy = Buffer.from(archive);
  change(copy);
  return copy;
}

const OK = zipOf([{ name: 'a.txt', data: 'hello' }]);

function unzipped(t, archive) {
  const dest = path.join(tempDir(t, 'herdr-zip-'), 'into');
  unzipInto(archive, dest);
  return dest;
}

const DAMAGED = /the zip archive is damaged/;

test('unzipInto reads stored entries as well as deflated ones, and makes a folder of an entry that ends in a slash', (t) => {
  const dest = unzipped(
    t,
    zipOf([
      { name: 'conpty/', method: 0 },
      { name: 'conpty/stored.txt', data: 'as it is', method: 0 },
      { name: 'deflated.txt', data: 'packed '.repeat(20) },
    ]),
  );
  assert.equal(fs.readFileSync(path.join(dest, 'conpty', 'stored.txt'), 'utf8'), 'as it is');
  assert.equal(fs.readFileSync(path.join(dest, 'deflated.txt'), 'utf8'), 'packed '.repeat(20));
  assert.deepEqual(fs.readdirSync(dest).sort(), ['conpty', 'deflated.txt']);
});

test('unzipInto stops at a central directory that is cut short or does not start with its signature', (t) => {
  const dest = path.join(tempDir(t, 'herdr-zip-'), 'into');
  const cutShort = damaged(OK, (b) => b.writeUInt32LE(b.length - 10, b.length - 22 + 16));
  assert.throws(() => unzipInto(cutShort, dest), DAMAGED);
  const noSignature = damaged(OK, (b) => b.writeUInt32LE(0, b.length - 22 + 16));
  assert.throws(() => unzipInto(noSignature, dest), DAMAGED);
});

test('unzipInto stops at an entry whose local header is missing, or past the end of the archive', (t) => {
  const dest = path.join(tempDir(t, 'herdr-zip-'), 'into');
  assert.throws(
    () =>
      unzipInto(
        damaged(OK, (b) => b.writeUInt32LE(0, 0)),
        dest,
      ),
    DAMAGED,
  );
  assert.throws(
    () =>
      unzipInto(
        damaged(OK, (b) => b.writeUInt32LE(b.length, OK.directory + 42)),
        dest,
      ),
    DAMAGED,
  );
});

test('unzipInto stops at an entry whose data is shorter or longer than its directory says', (t) => {
  const dest = path.join(tempDir(t, 'herdr-zip-'), 'into');
  const tooLong = damaged(OK, (b) => b.writeUInt32LE(b.length * 2, OK.directory + 20));
  assert.throws(() => unzipInto(tooLong, dest), DAMAGED);
  const wrongSize = damaged(OK, (b) => b.writeUInt32LE(b.readUInt32LE(OK.directory + 24) + 1, OK.directory + 24));
  assert.throws(() => unzipInto(wrongSize, dest), DAMAGED);
});

test('unzipInto names the entry it does not read when it is packed in another way than stored or deflated', (t) => {
  const dest = path.join(tempDir(t, 'herdr-zip-'), 'into');
  const method7 = damaged(OK, (b) => b.writeUInt16LE(7, OK.directory + 10));
  assert.throws(() => unzipInto(method7, dest), /packs a\.txt in a way this script does not read \(method 7\)/);
  assert.equal(fs.existsSync(dest), false);
});

/** Serve `manifest` (a function of the archive's checksum) and `archive`, as releases.herdr.dev does; the status of each is `status`. */
function serve(t, { archive, manifest, status = {} }) {
  const sha256 = crypto.createHash('sha256').update(archive).digest('hex');
  const served = [];
  t.mock.method(globalThis, 'fetch', async (url) => {
    const isManifest = String(url).endsWith('manifest.json');
    served.push(isManifest ? 'manifest' : 'archive');
    const code = status[isManifest ? 'manifest' : 'archive'] || 200;
    return isManifest ? new Response(JSON.stringify(manifest(sha256)), { status: code }) : new Response(archive, { status: code });
  });
  return served;
}

const target = (entry) => (sha256) => ({ targets: { 'linux-x86_64': entry(sha256) } });
const GOOD = (sha256) => ({ url: 'https://example.com/hc.tar.gz', sha256 });

async function fetchError(t, options) {
  const served = serve(t, { archive: Buffer.from('not looked at'), ...options });
  const cache = tempDir(t, 'herdr-cache-');
  const error = await fetchHerdrCore('linux-x86_64', { version: '1.0.0', cache }).then(
    () => null,
    (err) => err.message,
  );
  return { error, served };
}

test('fetchHerdrCore stops when the manifest or the archive cannot be downloaded', async (t) => {
  const manifestDown = await fetchError(t, { manifest: target(GOOD), status: { manifest: 404 } });
  assert.match(manifestDown.error, /manifest\.json: HTTP 404/);
  const archiveDown = await fetchError(t, { manifest: target(GOOD), status: { archive: 503 } });
  assert.match(archiveDown.error, /hc\.tar\.gz: HTTP 503/);
  assert.deepEqual(archiveDown.served, ['manifest', 'archive']);
});

test('fetchHerdrCore stops when the manifest has no build for the target, or no address or checksum for it', async (t) => {
  const cases = [(sha256) => ({ sha256 }), () => ({ targets: { 'macos-aarch64': { url: 'https://example.com/other', sha256: 'x' } } }), () => ({ targets: { 'linux-x86_64': { sha256: 'abc' } } }), () => ({ targets: { 'linux-x86_64': { url: 'https://example.com/hc.tar.gz' } } })];
  for (const manifest of cases) {
    const { error, served } = await fetchError(t, { manifest });
    assert.match(error, /herdr-core 1\.0\.0 has no linux-x86_64 build/);
    assert.deepEqual(served, ['manifest']);
  }
});

test('fetchHerdrCore stops when the archive does not match the checksum of the manifest, and keeps nothing', async (t) => {
  const { error } = await fetchError(t, { manifest: target(() => ({ url: 'https://example.com/hc.tar.gz', sha256: '0'.repeat(64) })) });
  assert.match(error, /herdr-core 1\.0\.0 linux-x86_64: checksum mismatch/);
});

test('fetchHerdrCore stops at a Windows archive that is damaged', async (t) => {
  const archive = damaged(OK, (b) => b.writeUInt32LE(0, 0));
  serve(t, { archive, manifest: (sha256) => ({ targets: { 'windows-x86_64': GOOD(sha256) } }) });
  const cache = tempDir(t, 'herdr-cache-');
  await assert.rejects(fetchHerdrCore('windows-x86_64', { version: '1.0.0', cache }), DAMAGED);
  assert.equal(fs.existsSync(path.join(cache, '1.0.0', 'windows-x86_64')), false);
});

test('fetchHerdrCore puts the notices of a Windows build in order: its own first, the others by name, folders left out', async (t) => {
  const files = [
    { name: 'herdr-core.exe', data: 'program' },
    { name: 'conpty/conpty.dll', data: 'dll' },
    { name: 'conpty/x64/OpenConsole.exe', data: 'console' },
    { name: 'LICENSE', data: 'Apache License' },
    { name: 'THIRD-PARTY-NOTICES/b-library.txt', data: 'B\n' },
    { name: 'THIRD-PARTY-NOTICES/a-library.txt', data: 'A\n' },
    { name: 'THIRD-PARTY-NOTICES/herdr-core.txt', data: 'Own\n' },
    { name: 'THIRD-PARTY-NOTICES/herdr-core-extra.txt', data: 'Own extra\n' },
    { name: 'THIRD-PARTY-NOTICES/sources/deep.txt', data: 'Left out\n' },
  ];
  serve(t, { archive: zipOf(files), manifest: (sha256) => ({ targets: { 'windows-x86_64': GOOD(sha256) } }) });
  const cache = tempDir(t, 'herdr-cache-');
  const fetched = await fetchHerdrCore('windows-x86_64', { version: '1.0.0', cache });
  assert.equal(fs.readFileSync(fetched.notices, 'utf8'), '==> herdr-core-extra.txt <==\n\nOwn extra\n\n==> herdr-core.txt <==\n\nOwn\n\n==> a-library.txt <==\n\nA\n\n==> b-library.txt <==\n\nB\n');
});

/** A whole cache of herdr-core 1.0.0 for linux-x86_64 under `root`, so that nothing is downloaded. */
function fillCache(root) {
  const dir = path.join(root, '1.0.0', 'linux-x86_64');
  fs.mkdirSync(dir, { recursive: true });
  for (const name of ['LICENSE', 'THIRD-PARTY-NOTICES', 'herdr-core']) fs.writeFileSync(path.join(dir, name), name);
}

/** The program of the cache fetchHerdrCore finds on `platform` with `env`, with no `cache` given. */
async function cachedProgram(platform, env) {
  const names = ['HC_CACHE', 'LOCALAPPDATA', 'XDG_CACHE_HOME', 'HOME'];
  const saved = Object.fromEntries(names.map((name) => [name, process.env[name]]));
  const platformDescriptor = Object.getOwnPropertyDescriptor(process, 'platform');
  for (const name of names) {
    if (env[name] === undefined) delete process.env[name];
    else process.env[name] = env[name];
  }
  Object.defineProperty(process, 'platform', { value: platform, configurable: true });
  try {
    return (await fetchHerdrCore('linux-x86_64', { version: '1.0.0' })).bin;
  } finally {
    Object.defineProperty(process, 'platform', platformDescriptor);
    for (const name of names) {
      if (saved[name] === undefined) delete process.env[name];
      else process.env[name] = saved[name];
    }
  }
}

const programIn = (root) => path.join(root, '1.0.0', 'linux-x86_64', 'herdr-core');

test('the cache is HC_CACHE when it is set, and the cache folder of the platform otherwise', async (t) => {
  const home = tempDir(t, 'herdr-home-');
  const roots = {
    chosen: path.join(home, 'chosen'),
    mac: path.join(home, 'Library', 'Caches', 'axiboard', 'hc'),
    windows: path.join(home, 'local', 'axiboard', 'Cache', 'hc'),
    xdg: path.join(home, 'xdg', 'axiboard', 'hc'),
    dot: path.join(home, '.cache', 'axiboard', 'hc'),
  };
  for (const root of Object.values(roots)) fillCache(root);
  const local = path.join(home, 'local');
  assert.equal(await cachedProgram('linux', { HOME: home, HC_CACHE: roots.chosen }), programIn(roots.chosen));
  assert.equal(await cachedProgram('darwin', { HOME: home }), programIn(roots.mac));
  assert.equal(await cachedProgram('win32', { HOME: home, LOCALAPPDATA: local }), programIn(roots.windows));
  assert.equal(await cachedProgram('win32', { HOME: home }), programIn(roots.dot));
  assert.equal(await cachedProgram('linux', { HOME: home, XDG_CACHE_HOME: path.join(home, 'xdg') }), programIn(roots.xdg));
  assert.equal(await cachedProgram('linux', { HOME: home }), programIn(roots.dot));
});

test('isNewerVersion compares what is missing as 0, and stops at the first number that differs', () => {
  assert.equal(isNewerVersion('1.0.0', '0.5.0'), true);
  assert.equal(isNewerVersion('0.5.0', '1.0.0'), false);
  assert.equal(isNewerVersion('1.2.1', '1.2'), true);
  assert.equal(isNewerVersion('1.2', '1.2.1'), false);
  assert.equal(isNewerVersion('1.2', '1.2.0'), false);
  assert.equal(isNewerVersion('2', '1.9.9'), true);
});

/** Answer every request with `answer`, which makes the Response (or throws). */
function answering(t, answer) {
  t.mock.method(globalThis, 'fetch', async () => answer());
}

test('latestHerdrCore gives the version releases.herdr.dev names, and null for anything it cannot use', async (t) => {
  answering(t, () => new Response(JSON.stringify({ version: '0.2.0' })));
  assert.equal(await latestHerdrCore(), '0.2.0');
  const unusable = [
    () => new Response('down', { status: 500 }),
    () => new Response(JSON.stringify({ version: 'next' })),
    () => new Response(JSON.stringify({ version: 2 })),
    () => new Response('{ not json'),
    () => {
      throw new Error('offline');
    },
  ];
  for (const answer of unusable) {
    t.mock.restoreAll();
    answering(t, answer);
    assert.equal(await latestHerdrCore(), null);
  }
});

test('afterPack takes an arch given by its name, and asks releases.herdr.dev for the latest version once', async (t) => {
  const appOutDir = tempDir(t, 'after-pack-');
  const write = (name, text) => {
    fs.writeFileSync(path.join(appOutDir, name), text);
    return path.join(appOutDir, name);
  };
  const fetched = { bin: write('program', '#!/bin/sh\n'), license: write('LICENSE', 'Apache'), notices: write('NOTICES', 'Ghostty') };
  const context = { electronPlatformName: 'linux', arch: 'x64', appOutDir, packager: { appInfo: { productFilename: 'Axiboard' } } };
  let latestAsked = 0;
  answering(t, () => {
    latestAsked += 1;
    return new Response(JSON.stringify({ version: '99.0.0' }));
  });
  const asked = [];
  const lines = [];
  const options = {
    fetchBinary: async (name) => {
      asked.push(name);
      return fetched;
    },
    env: {},
    log: (line) => lines.push(line),
  };
  await afterPack(context, options);
  await afterPack(context, options);
  assert.deepEqual(asked, ['linux-x86_64', 'linux-x86_64']);
  assert.equal(latestAsked, 1);
  assert.equal(lines.filter((line) => line.includes('herdr-core 99.0.0 is out')).length, 2);
});
