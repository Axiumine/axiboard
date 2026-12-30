// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// cbm-locator.ts where test/cbm-locator.test.js does not go: the defaults of a missing variable, the configs that name
// no usable server, OpenCode's system folder per platform, and every way downloadCbm can refuse an archive.
const srcPaths = require('../testing/paths');
const { test, afterEach } = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('crypto');
const fs = require('fs');
const os = require('os');
const path = require('path');

const cbm = require(srcPaths.file('cbm-locator'));

const dirs = [];
const realEnv = { PATH: process.env.PATH, SystemRoot: process.env.SystemRoot };
afterEach(() => {
  for (const [key, value] of Object.entries(realEnv)) {
    if (value === undefined) delete process.env[key];
    else process.env[key] = value;
  }
  for (const dir of dirs.splice(0)) fs.rmSync(dir, { recursive: true, force: true });
});
const tmp = () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'cbm-loc-'));
  dirs.push(dir);
  return dir;
};

test('the install folder on Windows falls back to AppData/Local when LOCALAPPDATA is not set', () => {
  assert.equal(cbm.defaultInstallDir({ home: '/h', platform: 'win32', env: {} }), path.join('/h', 'AppData', 'Local', 'Programs', 'codebase-memory-mcp'));
  assert.equal(cbm.defaultInstallDir({ home: '/h', platform: 'win32', env: { LOCALAPPDATA: '/L' } }), path.join('/L', 'Programs', 'codebase-memory-mcp'));
});

test('a version is read from text, and nothing is read from nothing', () => {
  for (const nothing of [undefined, null, '', 0]) assert.equal(cbm.parseVersion(nothing), null);
  assert.deepEqual(cbm.parseVersion('codebase-memory-mcp 1.2.3'), [1, 2, 3]);
  assert.equal(cbm.isNewerVersion(null, '1.0.0'), false);
  assert.equal(cbm.isNewerVersion('1.0.0', 'nonsense'), false);
  assert.equal(cbm.isNewerVersion('1.0.1', '1.0.0'), true);
});

test('a config with no mcpServers, no server of CBM or one with no command gives no registered server', () => {
  const read = (text) => cbm.registeredServer({ configPath: '/c', readFile: () => text });
  assert.equal(read('null'), null);
  assert.equal(read('{}'), null);
  assert.equal(read('{"mcpServers":null}'), null);
  assert.equal(read('{"mcpServers":{"other":{"command":"/bin/other"}}}'), null);
  assert.equal(read('{"mcpServers":{"codebase-memory-mcp":{}}}'), null);
  assert.equal(read('{"mcpServers":{"codebase-memory-mcp":{"command":""}}}'), null);
  assert.equal(read('{"mcpServers":{"codebase-memory-mcp":{"command":7}}}'), null);
  assert.deepEqual(read('{"mcpServers":{"codebase-memory-mcp":{"command":"/b/codebase-memory-mcp"}}}'), { name: 'codebase-memory-mcp', command: '/b/codebase-memory-mcp', args: [] });
});

test("Codex: a server of another name counts when a command line of its table, before the next one, is CBM's binary", () => {
  const read = (text) => cbm.codexRegistered({ configPath: '/c', readFile: () => text });
  const command = 'command = "/bin/codebase-memory-mcp"';
  assert.equal(read(`  [mcp_servers.graph]\r\n  ${command}\r\n`), true);
  assert.equal(read(`[mcp_servers.a]\nargs = []\n[mcp_servers.b]\n${command}\n`), true, 'the second table');
  assert.equal(read(`[mcp_servers.a\n[mcp_servers.b]\n${command}\n`), true, 'a name left open takes the next `]`');
  assert.equal(read(`[mcp_servers.graph]\n[other]\n${command}\n`), false, 'after the next table');
  assert.equal(read(`${command}\n[mcp_servers.graph]\n`), false, 'before the table');
  assert.equal(read(`[mcp_servers.graph] ${command}\n`), false, 'on the line of the header');
  assert.equal(read(`[mcp_servers.]\n${command}\n`), false, 'a table with no name');
  assert.equal(read(`[mcp_servers.graph\n${command}\n`), false, 'a name that is never closed');
  assert.equal(read(`x [mcp_servers.graph]\n${command}\n`), false, 'a header that does not begin its line');
});

test('OpenCode: the system folder follows the platform, and a command can be one string or something else', () => {
  const firstFile = (platform, env) => {
    const asked = [];
    cbm.opencodeRegistered({
      platform,
      env,
      home: '/h',
      readFile: (file) => {
        asked.push(file);
        throw new Error('none');
      },
    });
    return asked[0];
  };
  assert.equal(firstFile('darwin', {}), '/Library/Application Support/opencode/opencode.json');
  assert.equal(firstFile('linux', {}), '/etc/opencode/opencode.json');
  assert.equal(firstFile('win32', { ProgramData: 'D:\\PD' }), path.join('D:\\PD', 'opencode', 'opencode.json'));
  assert.equal(firstFile('win32', {}), path.join('C:\\ProgramData', 'opencode', 'opencode.json'));
  const withContent = (content) =>
    cbm.opencodeRegistered({
      env: { OPENCODE_CONFIG_CONTENT: content },
      home: '/h',
      readFile: () => {
        throw new Error('none');
      },
    });
  assert.equal(withContent('{"mcp":{"graph":{"command":"/p/codebase-memory-mcp --serve"}}}'), true, 'one string with the binary');
  assert.equal(withContent('{"mcp":{"graph":{"command":"/p/other --serve"}}}'), false);
  assert.equal(withContent('{"mcp":{"graph":{"command":7}}}'), false, 'a command that is neither a list nor a string');
  assert.equal(withContent('{"mcp":{"graph":{}}}'), false);
});

test('locateCbm with no PATH still looks in the usual folders, and asks about each path once', () => {
  delete process.env.PATH;
  const asked = [];
  const exists = (file) => {
    asked.push(file);
    return false;
  };
  const home = '/h';
  const installed = path.join(home, '.local', 'bin', 'codebase-memory-mcp');
  assert.equal(cbm.locateCbm({ override: installed, configured: null, home, platform: 'linux', env: {}, exists, registered: () => null }), null);
  assert.deepEqual(
    asked.filter((file) => file === installed),
    [installed],
    'the override and the install folder are the same file: asked once',
  );
  assert.ok(asked.includes('/usr/local/bin/codebase-memory-mcp'), "Homebrew's folders are searched without a PATH");
});

test('locateCbm takes the first candidate that runs, even when a later one repeats its path', () => {
  const installed = path.join('/h', '.local', 'bin', 'codebase-memory-mcp');
  const found = cbm.locateCbm({ override: installed, home: '/h', platform: 'linux', env: {}, pathEnv: '', exists: () => true, exec: () => 'codebase-memory-mcp 0.13.0', registered: () => null });
  assert.deepEqual(found, { path: installed, source: 'override', version: '0.13.0', ok: true });
});

test('latestCbm gives null when the tag is not text', async () => {
  assert.equal(await cbm.latestCbm({ fetchImpl: async () => ({ ok: true, json: async () => ({ tag_name: 7 }) }) }), null);
  assert.equal(await cbm.latestCbm({ fetchImpl: async () => ({ ok: true, json: async () => ({}) }) }), null);
});

// --- downloadCbm: what makes it refuse ---

function serving(version, assetName, archive, sums) {
  const base = `https://github.com/DeusData/codebase-memory-mcp/releases/download/v${version}`;
  const sha = crypto.createHash('sha256').update(archive).digest('hex');
  const files = { [`${base}/checksums.txt`]: Buffer.from(sums ?? `${sha}  ${assetName}\n`), [`${base}/${assetName}`]: archive };
  return async (url) => {
    const body = files[url];
    if (!body) return { ok: false, status: 404 };
    return { ok: true, status: 200, arrayBuffer: async () => body.buffer.slice(body.byteOffset, body.byteOffset + body.byteLength) };
  };
}

/** A runFile that plays tar (writes the binary, or a folder in its place, or nothing), --version, and install. */
function playing({ exe = 'codebase-memory-mcp', unpack = 'file', version = 'codebase-memory-mcp 0.12.1\n', install = true, calls = [] } = {}) {
  return async (file, args) => {
    calls.push([file, ...args]);
    if (args[0] === '-xf') {
      if (unpack === 'file') fs.writeFileSync(path.join(args[3], exe), '#!/bin/sh\n');
      if (unpack === 'folder') fs.mkdirSync(path.join(args[3], exe));
    } else if (args[0] === '--version') return { stdout: version, stderr: '' };
    else if (args[0] === 'install' && install) fs.writeFileSync(path.join(args.find((a) => a.startsWith('--dir=')).slice(6), exe), '#!/bin/sh\n');
    return { stdout: '', stderr: '' };
  };
}

const download = (options) => cbm.downloadCbm({ version: '0.12.1', platform: 'linux', arch: 'x64', installDir: path.join(tmp(), 'bin'), tmpRoot: tmp(), ...options });
const ASSET = 'codebase-memory-mcp-linux-amd64-portable.tar.gz';

test('downloadCbm: a platform CBM has no build for, a checksums file that cannot be fetched or does not list the asset', async () => {
  await assert.rejects(download({ platform: 'freebsd', arch: 'x64' }), /codebase-memory-mcp has no build for freebsd-x64/);
  await assert.rejects(download({ fetchImpl: async () => ({ ok: false, status: 404 }) }), /checksums\.txt: HTTP 404/);
  await assert.rejects(download({ fetchImpl: serving('0.12.1', ASSET, Buffer.from('x'), `${'a'.repeat(64)}  something-else.tar.gz\n`) }), new RegExp(`0\\.12\\.1 lists no ${ASSET}`));
});

test('downloadCbm: an archive with no binary, or a folder where the binary should be', async () => {
  for (const unpack of ['nothing', 'folder']) {
    await assert.rejects(download({ fetchImpl: serving('0.12.1', ASSET, Buffer.from('x')), runFile: playing({ unpack }) }), /0\.12\.1: the archive has no codebase-memory-mcp/, unpack);
  }
});

test('downloadCbm: a binary that says nothing about its version, or another thing, is refused with what it said', async () => {
  const fetchImpl = serving('0.12.1', ASSET, Buffer.from('x'));
  await assert.rejects(download({ fetchImpl, runFile: playing({ version: '\n' }) }), /the download reports no version/);
  await assert.rejects(download({ fetchImpl, runFile: playing({ version: 'weird output\n' }) }), /the download reports weird output/);
});

test('downloadCbm: an install that leaves no binary behind is an error, and the temporary folder is gone', async () => {
  const tmpRoot = tmp();
  await assert.rejects(download({ tmpRoot, fetchImpl: serving('0.12.1', ASSET, Buffer.from('x')), runFile: playing({ install: false }) }), /codebase-memory-mcp did not install into /);
  assert.deepEqual(fs.readdirSync(tmpRoot), []);
});

test("downloadCbm leaves CBM's installer no folder that its group can write to", { skip: process.platform === 'win32' && 'POSIX modes' }, async () => {
  const installDir = path.join(tmp(), 'bin');
  fs.mkdirSync(installDir);
  fs.chmodSync(installDir, 0o770);
  const play = playing();
  const modes = [];
  const runFile = async (file, args) => {
    if (args[0] === 'install') modes.push(fs.statSync(path.dirname(file)).mode & 0o022, fs.statSync(installDir).mode & 0o777);
    const out = await play(file, args);
    // As a umask of 002 leaves the folder the archive is unpacked in.
    if (args[0] === '-xf') fs.chmodSync(args[3], 0o770);
    return out;
  };
  await download({ installDir, fetchImpl: serving('0.12.1', ASSET, Buffer.from('x')), runFile });
  assert.deepEqual(modes, [0, 0o750]);
});

test('downloadCbm on Windows unpacks with the tar of System32, under SystemRoot or C:\\Windows', async () => {
  const asset = 'codebase-memory-mcp-windows-amd64.zip';
  const installDir = path.join(tmp(), 'bin');
  for (const root of ['D:\\Win', undefined]) {
    if (root === undefined) delete process.env.SystemRoot;
    else process.env.SystemRoot = root;
    const calls = [];
    const got = await download({ platform: 'win32', installDir, fetchImpl: serving('0.12.1', asset, Buffer.from('zip')), runFile: playing({ exe: 'codebase-memory-mcp.exe', calls }) });
    assert.equal(got.path, path.join(installDir, 'codebase-memory-mcp.exe'));
    assert.equal(calls[0][0], path.join(root ?? 'C:\\Windows', 'System32', 'tar.exe'));
  }
});

test('every program there is, once each, with its version, for choosing which one runs', { skip: process.platform === 'win32' && 'POSIX shell' }, () => {
  const home = tmp();
  const program = (dir, body) => {
    fs.mkdirSync(dir, { recursive: true });
    const file = path.join(dir, 'codebase-memory-mcp');
    fs.writeFileSync(file, `#!/bin/sh\n${body}\n`, { mode: 0o755 });
    return file;
  };
  const chosen = program(path.join(home, 'chosen'), 'echo "codebase-memory-mcp 9.9.9"');
  const onPath = program(path.join(home, 'bin'), 'exit 1');
  const env = { PATH: path.dirname(onPath), AXIBOARD_CBM: chosen };
  const listed = cbm.listCbm({ configured: chosen, home, env });
  assert.deepEqual(
    listed.map((one) => one.path).filter((file) => file === chosen),
    [chosen],
    'named twice, listed once',
  );
  assert.equal(listed[0].version, '9.9.9');
  assert.ok(
    listed.every((one) => one.version),
    'one that does not run is left out',
  );
  assert.ok(Array.isArray(cbm.listCbm()));
});
