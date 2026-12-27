// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// cbm-locator.ts downloadCbm where test/cbm-locator.test.js does not go: macOS (the signature before the version
// check), an archive tar cannot open, and a tar that cannot be started. cbm-client.ts: a binary that cannot be
// started, and a write to a server that is gone.
const srcPaths = require('../testing/paths');
const { test, afterEach } = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('crypto');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { PassThrough } = require('stream');
const { EventEmitter } = require('events');

const cbm = require(srcPaths.file('cbm-locator'));
const { createCbmClient, CbmError } = require(srcPaths.file('cbm-client'));

const dirs = [];
const realPath = process.env.PATH;
afterEach(() => {
  process.env.PATH = realPath;
  for (const dir of dirs.splice(0)) fs.rmSync(dir, { recursive: true, force: true });
});
const tmp = () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'cbm-cov-'));
  dirs.push(dir);
  return dir;
};

const BASE = 'https://github.com/DeusData/codebase-memory-mcp/releases/download/v0.12.1';

function serving(assetName, archive) {
  const sha = crypto.createHash('sha256').update(archive).digest('hex');
  const files = { [`${BASE}/checksums.txt`]: Buffer.from(`${sha}  ${assetName}\n`), [`${BASE}/${assetName}`]: archive };
  return async (url) => {
    const body = files[url];
    if (!body) return { ok: false, status: 404 };
    return { ok: true, status: 200, arrayBuffer: async () => body.buffer.slice(body.byteOffset, body.byteOffset + body.byteLength) };
  };
}

test('on macOS the new binary is signed before it is asked its version, and a signature that fails does not stop it', async () => {
  const installDir = path.join(tmp(), 'bin');
  const calls = [];
  const runFile = async (file, args) => {
    calls.push([path.basename(file), ...args.map((a) => (a.startsWith('/') ? path.basename(a) : a))]);
    if (file === 'tar') fs.writeFileSync(path.join(args[3], 'codebase-memory-mcp'), '#!/bin/sh\n');
    if (file === 'codesign') throw new Error('codesign is not here');
    if (args[0] === '--version') return { stdout: 'codebase-memory-mcp 0.12.1\n', stderr: '' };
    if (args[0] === 'install') fs.writeFileSync(path.join(installDir, 'codebase-memory-mcp'), '#!/bin/sh\n');
    return { stdout: '', stderr: '' };
  };
  const got = await cbm.downloadCbm({
    version: '0.12.1',
    platform: 'darwin',
    arch: 'arm64',
    installDir,
    runFile,
    tmpRoot: tmp(),
    fetchImpl: serving('codebase-memory-mcp-darwin-arm64.tar.gz', Buffer.from('archive bytes')),
  });
  assert.deepEqual(got, { path: path.join(installDir, 'codebase-memory-mcp'), version: '0.12.1' });
  assert.deepEqual(
    calls.map((c) => c[0]),
    ['tar', 'codesign', 'codebase-memory-mcp', 'codebase-memory-mcp'],
  );
  assert.deepEqual(calls[1].slice(1), ['--sign', '-', '--force', 'codebase-memory-mcp']);
});

test('an archive that tar cannot open is an error with tar own words', async () => {
  const bytes = Buffer.from('this is not a tar archive');
  await assert.rejects(cbm.downloadCbm({ version: '0.12.1', platform: 'linux', arch: 'x64', installDir: path.join(tmp(), 'bin'), tmpRoot: tmp(), fetchImpl: serving('codebase-memory-mcp-linux-amd64-portable.tar.gz', bytes) }), (error) => /^Command failed: tar -xf .*: .+/.test(error.message.replace(/\n/g, ' ')));
});

test('a tar that cannot be started is an error with the reason of the system alone', async () => {
  process.env.PATH = tmp();
  await assert.rejects(cbm.downloadCbm({ version: '0.12.1', platform: 'linux', arch: 'x64', installDir: path.join(tmp(), 'bin'), tmpRoot: tmp(), fetchImpl: serving('codebase-memory-mcp-linux-amd64-portable.tar.gz', Buffer.from('x')) }), (error) => error.message === 'spawn tar ENOENT');
});

function fakeChild() {
  const child = new EventEmitter();
  child.stdin = new PassThrough();
  child.stdout = new PassThrough();
  child.stderr = new PassThrough();
  child.kill = () => {
    setImmediate(() => child.emit('exit', null, 'SIGTERM'));
  };
  let buffered = '';
  child.stdin.on('data', (chunk) => {
    buffered += chunk;
    for (let nl = buffered.indexOf('\n'); nl >= 0; nl = buffered.indexOf('\n')) {
      const msg = JSON.parse(buffered.slice(0, nl));
      buffered = buffered.slice(nl + 1);
      if (msg.method === 'initialize') child.stdout.write(`${JSON.stringify({ jsonrpc: '2.0', id: msg.id, result: { protocolVersion: '2025-06-18', serverInfo: { name: 'codebase-memory-mcp', version: '0.12.1' }, capabilities: {} } })}\n`);
      else if (msg.method === 'tools/list') child.stdout.write(`${JSON.stringify({ jsonrpc: '2.0', id: msg.id, result: { tools: [] } })}\n`);
    }
  });
  return child;
}

const FOUND = { path: '/opt/cbm/codebase-memory-mcp', version: '0.12.1', ok: true, source: 'installed' };

test('a binary that cannot be started is a start error with the reason', async () => {
  const client = createCbmClient({
    locate: () => FOUND,
    spawnImpl: () => {
      throw new Error('spawn EACCES');
    },
    log: { warn() {}, info() {}, error() {} },
  });
  await assert.rejects(client.call('list_projects'), (error) => error instanceof CbmError && error.code === 'cbm-start' && /could not start: spawn EACCES/.test(error.message));
});

test('a reply the server can no longer be written is logged and does not break the session', async () => {
  const child = fakeChild();
  const warned = [];
  const client = createCbmClient({ locate: () => FOUND, spawnImpl: () => child, log: { warn: (...args) => warned.push(args), info() {}, error() {} } });
  await client.status();
  const started = client.call('index_status', { project: 'p' }).catch(() => null);
  for (let i = 0; i < 50 && !child.stdin.listenerCount('data'); i += 1) await new Promise((resolve) => setImmediate(resolve));
  await new Promise((resolve) => setTimeout(resolve, 50));
  child.stdin.write = () => {
    throw new Error('EPIPE');
  };
  child.stdout.write(`${JSON.stringify({ jsonrpc: '2.0', id: 99, method: 'ping' })}\n`);
  for (let i = 0; i < 50 && !warned.length; i += 1) await new Promise((resolve) => setImmediate(resolve));
  assert.deepEqual(warned, [['[cbm] write failed', 'EPIPE']]);
  client.stop();
  await started;
});
