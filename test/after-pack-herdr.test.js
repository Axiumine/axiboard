// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
const test = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('crypto');
const fs = require('fs');
const os = require('os');
const path = require('path');
const zlib = require('zlib');
const { execFileSync } = require('child_process');

const { afterPack, fetchHerdrCore, herdrTarget, resourcesDir, unzipInto, isNewerVersion, HC_VERSION } = require('../scripts/after-pack-herdr');

function packed(platform, arch) {
  const appOutDir = fs.mkdtempSync(path.join(os.tmpdir(), 'after-pack-'));
  const bin = path.join(appOutDir, 'fetched-herdr-core');
  fs.writeFileSync(bin, '#!/bin/sh\n');
  const license = path.join(appOutDir, 'fetched-LICENSE');
  const notices = path.join(appOutDir, 'fetched-NOTICES');
  fs.writeFileSync(license, 'Apache License\n');
  fs.writeFileSync(notices, 'Ghostty (MIT)\n');
  const context = { electronPlatformName: platform, arch, appOutDir, packager: { appInfo: { productFilename: 'Axiboard' } } };
  return { context, appOutDir, fetched: { bin, license, notices } };
}

test('herdrTarget names the herdr-core build of each Mac, Linux and Windows on x64, and none for Windows on Arm', () => {
  assert.equal(herdrTarget('darwin', 'arm64'), 'macos-aarch64');
  assert.equal(herdrTarget('darwin', 'x64'), 'macos-x86_64');
  assert.equal(herdrTarget('linux', 'x64'), 'linux-x86_64');
  assert.equal(herdrTarget('linux', 'arm64'), 'linux-aarch64');
  assert.equal(herdrTarget('win32', 'x64'), 'windows-x86_64');
  assert.equal(herdrTarget('win32', 'arm64'), null);
  assert.equal(herdrTarget('darwin', 'universal'), null);
});

test('resourcesDir is where process.resourcesPath points in the packed app', () => {
  assert.equal(resourcesDir({ platform: 'darwin', appOutDir: '/out/mac-arm64', productFilename: 'Axiboard' }), path.join('/out/mac-arm64', 'Axiboard.app', 'Contents', 'Resources'));
  assert.equal(resourcesDir({ platform: 'linux', appOutDir: '/out/linux-unpacked', productFilename: 'Axiboard' }), path.join('/out/linux-unpacked', 'resources'));
});

test("afterPack puts the arch's herdr-core in the app as bin/herdr-core, executable", async () => {
  const { context, appOutDir, fetched } = packed('darwin', 3);
  const asked = [];
  const dest = await afterPack(context, {
    fetchBinary: async (target) => {
      asked.push(target);
      return fetched;
    },
    latest: async () => null,
    env: {},
    log: () => {},
  });
  assert.deepEqual(asked, ['macos-aarch64']);
  assert.equal(dest, path.join(appOutDir, 'Axiboard.app', 'Contents', 'Resources', 'bin', 'herdr-core'));
  assert.equal(fs.statSync(dest).mode & 0o111, 0o111);
});

test("afterPack puts herdr-core's licence and the notices of what it includes in licenses/herdr-core", async () => {
  const { context, appOutDir, fetched } = packed('linux', 1);
  await afterPack(context, { fetchBinary: async () => fetched, latest: async () => null, env: {}, log: () => {} });
  const dir = path.join(appOutDir, 'resources', 'licenses', 'herdr-core');
  assert.equal(fs.readFileSync(path.join(dir, 'LICENSE'), 'utf8'), 'Apache License\n');
  assert.equal(fs.readFileSync(path.join(dir, 'THIRD-PARTY-NOTICES'), 'utf8'), 'Ghostty (MIT)\n');
});

/**
 * A zip archive of `files` (name: text), deflated, as herdr-core's Windows
 * build is packed. The CRCs are left at 0: the archive's SHA-256 is what is checked.
 */
function zipOf(files) {
  const parts = [];
  const central = [];
  let offset = 0;
  for (const [name, text] of Object.entries(files)) {
    const data = Buffer.from(text);
    const packedData = zlib.deflateRawSync(data);
    const nameBytes = Buffer.from(name);
    const local = Buffer.alloc(30);
    local.writeUInt32LE(0x04034b50, 0);
    local.writeUInt16LE(20, 4);
    local.writeUInt16LE(8, 8);
    local.writeUInt32LE(packedData.length, 18);
    local.writeUInt32LE(data.length, 22);
    local.writeUInt16LE(nameBytes.length, 26);
    const entry = Buffer.alloc(46);
    entry.writeUInt32LE(0x02014b50, 0);
    entry.writeUInt16LE(20, 4);
    entry.writeUInt16LE(20, 6);
    entry.writeUInt16LE(8, 10);
    entry.writeUInt32LE(packedData.length, 20);
    entry.writeUInt32LE(data.length, 24);
    entry.writeUInt16LE(nameBytes.length, 28);
    entry.writeUInt32LE(offset, 42);
    parts.push(local, nameBytes, packedData);
    central.push(entry, nameBytes);
    offset += 30 + nameBytes.length + packedData.length;
  }
  const directory = Buffer.concat(central);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0);
  end.writeUInt16LE(central.length / 2, 8);
  end.writeUInt16LE(central.length / 2, 10);
  end.writeUInt32LE(directory.length, 12);
  end.writeUInt32LE(offset, 16);
  return Buffer.concat([...parts, directory, end]);
}

/** Serve a herdr-core release whose archive has `files`, and count the archives downloaded. */
function serveRelease(t, files, { target = 'linux-x86_64' } = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'herdr-release-'));
  let archive;
  if (target.startsWith('windows-')) {
    archive = zipOf(files);
  } else {
    for (const [name, text] of Object.entries(files)) fs.writeFileSync(path.join(dir, name), text);
    execFileSync('tar', ['-czf', 'hc.tar.gz', ...Object.keys(files)], { cwd: dir });
    archive = fs.readFileSync(path.join(dir, 'hc.tar.gz'));
  }
  const sha256 = crypto.createHash('sha256').update(archive).digest('hex');
  const served = { archives: 0, cache: path.join(dir, 'cache') };
  t.mock.method(globalThis, 'fetch', async (url) => {
    if (String(url).endsWith('manifest.json')) return new Response(JSON.stringify({ targets: { [target]: { url: 'https://example.com/hc.archive', sha256 } } }));
    served.archives += 1;
    return new Response(archive);
  });
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  return served;
}

test('fetchHerdrCore keeps the licences beside the program, and downloads again a cache with the program alone', async (t) => {
  const served = serveRelease(t, { 'herdr-core': 'new', LICENSE: 'Apache License', 'THIRD-PARTY-NOTICES': 'Ghostty' });
  const old = path.join(served.cache, '1.0.0', 'linux-x86_64');
  fs.mkdirSync(old, { recursive: true });
  fs.writeFileSync(path.join(old, 'herdr-core'), 'old');
  const fetched = await fetchHerdrCore('linux-x86_64', { version: '1.0.0', cache: served.cache });
  assert.equal(fs.readFileSync(fetched.bin, 'utf8'), 'new');
  assert.equal(fs.readFileSync(fetched.license, 'utf8'), 'Apache License');
  assert.equal(fs.readFileSync(fetched.notices, 'utf8'), 'Ghostty');
  assert.deepEqual(await fetchHerdrCore('linux-x86_64', { version: '1.0.0', cache: served.cache }), fetched);
  assert.equal(served.archives, 1, 'a whole cache is used as it is');
});

test('fetchHerdrCore refuses an archive without its licences', async (t) => {
  const served = serveRelease(t, { 'herdr-core': 'new', LICENSE: 'Apache License' });
  await assert.rejects(fetchHerdrCore('linux-x86_64', { version: '1.0.0', cache: served.cache }), /THIRD-PARTY-NOTICES/);
});

test('afterPack stops the build when herdr-core cannot be fetched, unless it is left out on purpose', async () => {
  const { context } = packed('linux', 1);
  const failing = async () => {
    throw new Error('offline');
  };
  await assert.rejects(afterPack(context, { fetchBinary: failing, env: {}, log: () => {} }), /linux-x86_64.*offline.*AXIBOARD_SKIP_HC/s);
  assert.equal(await afterPack(context, { fetchBinary: failing, env: { AXIBOARD_SKIP_HC: '1' }, log: () => {} }), null);
});

test('afterPack leaves Windows on Arm without herdr-core, which has no build for it', async () => {
  const { context } = packed('win32', 3);
  let fetched = false;
  assert.equal(
    await afterPack(context, {
      fetchBinary: async () => {
        fetched = true;
      },
      env: {},
      log: () => {},
    }),
    null,
  );
  assert.equal(fetched, false);
});

/** The files of herdr-core's Windows build, as its zip archive has them. */
const WINDOWS_RELEASE = {
  'herdr-core.exe': 'program',
  'conpty/conpty.dll': 'dll',
  'conpty/x64/OpenConsole.exe': 'console',
  LICENSE: 'Apache License',
  'THIRD-PARTY-NOTICES/Microsoft.Windows.Console.ConPTY-LICENSE.txt': 'MIT\n',
  'THIRD-PARTY-NOTICES/herdr-core.txt': 'Ghostty (MIT)\n',
};

test('fetchHerdrCore unpacks the Windows build: the program, its ConPTY beside it, and its notices as one text', async (t) => {
  const served = serveRelease(t, WINDOWS_RELEASE, { target: 'windows-x86_64' });
  const fetched = await fetchHerdrCore('windows-x86_64', { version: '1.0.0', cache: served.cache });
  const dir = path.join(served.cache, '1.0.0', 'windows-x86_64');
  assert.equal(fetched.bin, path.join(dir, 'herdr-core.exe'));
  assert.equal(fs.readFileSync(fetched.bin, 'utf8'), 'program');
  assert.deepEqual(fetched.support, [path.join(dir, 'conpty', 'conpty.dll'), path.join(dir, 'conpty', 'x64', 'OpenConsole.exe')]);
  assert.deepEqual(
    fetched.support.map((file) => fs.readFileSync(file, 'utf8')),
    ['dll', 'console'],
  );
  assert.equal(fs.readFileSync(fetched.license, 'utf8'), 'Apache License');
  assert.equal(fs.readFileSync(fetched.notices, 'utf8'), '==> herdr-core.txt <==\n\nGhostty (MIT)\n\n==> Microsoft.Windows.Console.ConPTY-LICENSE.txt <==\n\nMIT\n');
  assert.deepEqual(await fetchHerdrCore('windows-x86_64', { version: '1.0.0', cache: served.cache }), fetched);
  assert.equal(served.archives, 1, 'a whole cache is used as it is');
});

test('fetchHerdrCore refuses a Windows build without its ConPTY', async (t) => {
  const files = Object.fromEntries(Object.entries(WINDOWS_RELEASE).filter(([name]) => name !== 'conpty/x64/OpenConsole.exe'));
  const served = serveRelease(t, files, { target: 'windows-x86_64' });
  await assert.rejects(fetchHerdrCore('windows-x86_64', { version: '1.0.0', cache: served.cache }), /the archive has no conpty\/x64\/OpenConsole\.exe/);
});

test('unzipInto writes nothing outside its folder', (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'herdr-unzip-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  assert.throws(() => unzipInto(zipOf({ '../escaped': 'x' }), path.join(dir, 'into')), /outside/);
  assert.equal(fs.existsSync(path.join(dir, 'escaped')), false);
  assert.throws(() => unzipInto(Buffer.from('not a zip at all, but long enough to be read'), dir), /not a zip archive/);
});

test('afterPack puts the Windows herdr-core in the app as bin/herdr-core.exe, with its ConPTY in bin/conpty', async () => {
  const { context, appOutDir } = packed('win32', 1);
  const cache = path.join(appOutDir, 'cache');
  const write = (file, text) => {
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, text);
    return file;
  };
  const fetched = {
    bin: write(path.join(cache, 'herdr-core.exe'), 'program'),
    license: write(path.join(cache, 'LICENSE'), 'Apache License'),
    notices: write(path.join(cache, 'THIRD-PARTY-NOTICES'), 'Ghostty'),
    support: [write(path.join(cache, 'conpty', 'conpty.dll'), 'dll'), write(path.join(cache, 'conpty', 'x64', 'OpenConsole.exe'), 'console')],
  };
  const asked = [];
  const dest = await afterPack(context, {
    fetchBinary: async (target) => {
      asked.push(target);
      return fetched;
    },
    latest: async () => null,
    env: {},
    log: () => {},
  });
  assert.deepEqual(asked, ['windows-x86_64']);
  const bin = path.join(appOutDir, 'resources', 'bin');
  assert.equal(dest, path.join(bin, 'herdr-core.exe'));
  assert.equal(fs.readFileSync(path.join(bin, 'conpty', 'conpty.dll'), 'utf8'), 'dll');
  assert.equal(fs.readFileSync(path.join(bin, 'conpty', 'x64', 'OpenConsole.exe'), 'utf8'), 'console');
  assert.equal(fs.readFileSync(path.join(appOutDir, 'resources', 'licenses', 'herdr-core', 'THIRD-PARTY-NOTICES'), 'utf8'), 'Ghostty');
});

test('isNewerVersion compares herdr-core versions number by number', () => {
  assert.equal(isNewerVersion('0.1.22', '0.1.21'), true);
  assert.equal(isNewerVersion('0.2.0', '0.1.99'), true);
  assert.equal(isNewerVersion('0.1.10', '0.1.9'), true);
  assert.equal(isNewerVersion('0.1.21', '0.1.21'), false);
  assert.equal(isNewerVersion('0.1.20', '0.1.21'), false);
});

test('afterPack says when releases.herdr.dev has a newer herdr-core, as a warning in GitHub Actions', async () => {
  const { context, fetched } = packed('darwin', 3);
  const lines = [];
  const options = { fetchBinary: async () => fetched, latest: async () => '9.9.9', log: (line) => lines.push(line) };
  await afterPack(context, { ...options, env: {} });
  await afterPack(context, { ...options, env: { GITHUB_ACTIONS: 'true' } });
  assert.match(
    lines.find((l) => l.includes('9.9.9')),
    new RegExp(`herdr-core 9\\.9\\.9 is out, the app carries ${HC_VERSION.replace(/\./g, '\\.')}`),
  );
  assert.ok(lines.some((l) => l.startsWith('::warning::herdr-core 9.9.9 is out')));
  lines.length = 0;
  await afterPack(context, { ...options, latest: async () => HC_VERSION, env: {} });
  await afterPack(context, { ...options, latest: async () => null, env: {} });
  assert.equal(lines.filter((l) => l.includes('is out')).length, 0);
});
