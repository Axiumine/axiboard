// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// scripts/fetch-node.mjs: the pinned Node is taken only when it is the pinned file, and once.
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { homedir, tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { cacheDir, fetchNode, main, PIN } from '../../scripts/fetch-node.mjs';

const SCRIPT = fileURLToPath(new URL('../../scripts/fetch-node.mjs', import.meta.url));
const NAME = 'node-v1.2.3-linux-x64';

function temp(t) {
  const folder = mkdtempSync(join(tmpdir(), 'axiboard-node-'));
  t.after(() => rmSync(folder, { recursive: true, force: true }));
  return folder;
}

/** An archive laid out as Node's, its pin, and a download that counts its calls. */
function release(t, name = NAME) {
  const from = temp(t);
  mkdirSync(join(from, name, 'bin'), { recursive: true });
  writeFileSync(join(from, name, 'bin', 'node'), 'a node\n');
  // eslint-disable-next-line sonarjs/no-os-command-from-path -- tar from the PATH: every Linux has it
  execFileSync('tar', ['-czf', join(from, 'node.tar.gz'), '-C', from, name]);
  const bytes = readFileSync(join(from, 'node.tar.gz'));
  const pin = { version: '1.2.3', sha256: { 'linux-x64': createHash('sha256').update(bytes).digest('hex') } };
  const asked = [];
  const get = async (url) => {
    asked.push(url);
    return { ok: true, status: 200, arrayBuffer: async () => bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.length) };
  };
  return { pin, get, asked };
}

test('the pin names a version and a SHA-256 for each Linux', () => {
  assert.match(PIN.version, /^26\.\d+\.\d+$/);
  assert.deepEqual(Object.keys(PIN.sha256), ['linux-x64', 'linux-arm64']);
  for (const sha of Object.values(PIN.sha256)) assert.match(sha, /^[0-9a-f]{64}$/);
});

test('the Node is downloaded, checked, unpacked, and not downloaded twice', async (t) => {
  const { pin, get, asked } = release(t);
  const cache = join(temp(t), 'cache');
  const folder = await fetchNode({ cache, arch: 'x64', pin, get });
  assert.equal(folder, join(cache, NAME));
  assert.equal(readFileSync(join(folder, 'bin', 'node'), 'utf8'), 'a node\n');
  assert.equal(await fetchNode({ cache, arch: 'x64', pin, get }), folder);
  assert.deepEqual(asked, [`https://nodejs.org/dist/v1.2.3/${NAME}.tar.gz`]);
  assert.deepEqual(readdirSync(cache), [NAME]);
});

test('a file that is not the pinned one, or a refused download, leaves nothing', async (t) => {
  const { pin, get } = release(t);
  const cache = temp(t);
  const other = { ...pin, sha256: { 'linux-x64': '0'.repeat(64) } };
  await assert.rejects(fetchNode({ cache, arch: 'x64', pin: other, get }), /is not the pinned file/);
  await assert.rejects(fetchNode({ cache, arch: 'x64', pin, get: async () => ({ ok: false, status: 404 }) }), /answered 404/);
  await assert.rejects(fetchNode({ cache, arch: 'mips', pin, get }), /pins no Node for linux-mips/);
  assert.deepEqual(readdirSync(cache), []);
});

test('an archive with another folder in it is refused', async (t) => {
  const { pin, get } = release(t, 'something-else');
  const cache = temp(t);
  await assert.rejects(fetchNode({ cache, arch: 'x64', pin, get }), /ENOENT/);
  assert.deepEqual(readdirSync(cache), []);
});

test('the Node that another process put there first stays', async (t) => {
  const { pin, get } = release(t);
  const cache = temp(t);
  const racing = async (url) => {
    mkdirSync(join(cache, NAME, 'bin'), { recursive: true });
    writeFileSync(join(cache, NAME, 'bin', 'node'), 'the first\n');
    return get(url);
  };
  const folder = await fetchNode({ cache, arch: 'x64', pin, get: racing });
  assert.equal(readFileSync(join(folder, 'bin', 'node'), 'utf8'), 'the first\n');
  assert.deepEqual(readdirSync(cache), [NAME]);
});

test('the cache is the one named, or axiboard/node in the cache folder of the user', () => {
  assert.equal(cacheDir({ AXIBOARD_NODE_CACHE: '/c' }), '/c');
  assert.equal(cacheDir({ XDG_CACHE_HOME: '/x' }), join('/x', 'axiboard', 'node'));
  assert.equal(cacheDir({}), join(homedir(), '.cache', 'axiboard', 'node'));
});

/** A cache that already holds the pinned Node of this computer. */
function filled(t) {
  const cache = temp(t);
  const folder = join(cache, `node-v${PIN.version}-linux-${process.arch}`);
  mkdirSync(join(folder, 'bin'), { recursive: true });
  writeFileSync(join(folder, 'bin', 'node'), '');
  return { cache, folder };
}

test('main prints the folder, or why there is none', async (t) => {
  const { cache, folder } = filled(t);
  const lines = [];
  const out = (line) => lines.push(line);
  assert.equal(await main([], { env: { AXIBOARD_NODE_CACHE: cache }, out }), 0);
  assert.equal(await main(['mips'], { env: { AXIBOARD_NODE_CACHE: cache }, err: out }), 1);
  assert.deepEqual(lines, [folder, 'fetch-node: server/node-version.json pins no Node for linux-mips']);
  assert.ok(existsSync(folder));
});

test('main tells a failure that is no Error too', async (t) => {
  const lines = [];
  const status = await main(['x64'], { env: { AXIBOARD_NODE_CACHE: temp(t) }, get: () => Promise.reject('offline'), err: (line) => lines.push(line) });
  assert.deepEqual([status, lines], [1, ['fetch-node: offline']]);
});

test('the command line', (t) => {
  const { cache, folder } = filled(t);
  const run = spawnSync(process.execPath, ['--import', 'tsx', SCRIPT], { encoding: 'utf8', env: { ...process.env, AXIBOARD_NODE_CACHE: cache } });
  assert.deepEqual([run.status, run.stdout, run.stderr], [0, `${folder}\n`, '']);
});
