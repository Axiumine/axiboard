// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// git-graph-avatars.ts: what test/git-graph-avatars.test.js leaves: the system DNS lookup, the HTTPS request itself
// (its answer, a body that is too large, a timeout and an error), the file type of a cached avatar, and a GitLab
// avatar served from an allowed asset host.
const srcPaths = require('../testing/paths');
const { test, mock, afterEach } = require('node:test');
const assert = require('node:assert/strict');
const EventEmitter = require('node:events');
const dns = require('dns');
const fs = require('fs');
const https = require('https');
const os = require('os');
const path = require('path');

const avatars = require(srcPaths.file('git-graph-avatars'));

const dirs = [];
function tmpDir() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'gg-avatars-cov-'));
  dirs.push(dir);
  return dir;
}

afterEach(() => {
  mock.restoreAll();
  avatars.init({});
  for (const dir of dirs.splice(0)) fs.rmSync(dir, { recursive: true, force: true });
});

const lookupAnswers = answer => mock.method(dns, 'lookup', (host, options, callback) => { callback(...answer); });

test('a host is resolved through the system, and a failure or an empty answer is an error', async () => {
  avatars.init({ dataDir: tmpDir() });
  const lookup = lookupAnswers([null, [{ address: '93.184.216.34', family: 4 }, { address: '10.0.0.1', family: 4 }]]);
  await assert.rejects(avatars.resolvePinnedAddress('mixed.example'), /resolves to a private\/reserved address \(10\.0\.0\.1\)/);
  assert.deepEqual(lookup.mock.calls[0].arguments.slice(0, 2), ['mixed.example', { all: true, order: 'verbatim' }]);
  lookup.mock.restore();
  lookupAnswers([null, [{ address: '93.184.216.34', family: 4 }]]);
  assert.equal(await avatars.resolvePinnedAddress('public.example'), '93.184.216.34');
  mock.restoreAll();
  lookupAnswers([new Error('ENOTFOUND')]);
  await assert.rejects(avatars.resolvePinnedAddress('gone.example'), /ENOTFOUND/);
  mock.restoreAll();
  lookupAnswers([null, []]);
  await assert.rejects(avatars.resolvePinnedAddress('empty.example'), /No DNS records for empty\.example/);
  mock.restoreAll();
  lookupAnswers([null, undefined]);
  await assert.rejects(avatars.resolvePinnedAddress('none.example'), /No DNS records for none\.example/);
});

const publicAddress = async () => '93.184.216.34';

/** An https.request that answers with what `reply(req, options, callback)` does. */
function fakeRequest(reply) {
  const requests = [];
  mock.method(https, 'request', (options, callback) => {
    const req = Object.assign(new EventEmitter(), {
      ended: false,
      end() { this.ended = true; setImmediate(() => reply(this, options, callback)); },
      destroy(error) { this.destroyed = error; setImmediate(() => this.emit('error', error)); },
    });
    requests.push({ req, options });
    return req;
  });
  return requests;
}

test('a request goes to the address that was checked, with the real host as SNI and Host, and its body is collected', async () => {
  avatars.init({ dataDir: tmpDir(), resolve: publicAddress });
  const requests = fakeRequest((req, options, callback) => {
    const res = Object.assign(new EventEmitter(), { statusCode: 200, headers: { 'content-type': 'image/png' } });
    callback(res);
    res.emit('data', Buffer.from('ab'));
    res.emit('data', Buffer.from('cd'));
    res.emit('end');
  });
  const answer = await avatars.fetchSafely('gravatar.com', '/avatar/x?s=80', { headers: { Accept: 'image/*' } });
  assert.equal(answer.statusCode, 200);
  assert.equal(answer.body.toString(), 'abcd');
  assert.equal(answer.headers['content-type'], 'image/png');
  const { options } = requests[0];
  assert.equal(options.host, '93.184.216.34');
  assert.equal(options.servername, 'gravatar.com');
  assert.equal(options.path, '/avatar/x?s=80');
  assert.deepEqual(options.headers, { Host: 'gravatar.com', 'User-Agent': 'Axiboard-GitGraph', Accept: 'image/*' });
  assert.equal(options.rejectUnauthorized, true);
  assert.equal(requests[0].req.ended, true);
});

test('a body over 2 MB, a timeout and a network error all end the request with an error', async () => {
  avatars.init({ dataDir: tmpDir(), resolve: publicAddress });
  fakeRequest((req, options, callback) => {
    const res = Object.assign(new EventEmitter(), { statusCode: 200, headers: {} });
    callback(res);
    res.emit('data', Buffer.alloc(2 * 1024 * 1024 + 1));
    res.emit('data', Buffer.alloc(1));
  });
  await assert.rejects(avatars.fetchSafely('gravatar.com', '/a'), /Avatar response too large/);
  mock.restoreAll();
  fakeRequest((req) => req.emit('timeout'));
  await assert.rejects(avatars.fetchSafely('gravatar.com', '/a'), /Avatar request timed out/);
  mock.restoreAll();
  fakeRequest((req) => req.emit('error', new Error('ECONNRESET')));
  await assert.rejects(avatars.fetchSafely('gravatar.com', '/a'), /ECONNRESET/);
});

test('the file type of a cached avatar follows its content type, and an unknown one is .img', async () => {
  const dataDir = tmpDir();
  const types = { 'image/gif': '.gif', 'image/webp': '.webp', 'image/jpeg; charset=x': '.jpg', 'image/jpg': '.jpg', 'image/png': '.png', 'text/html': '.img', undefined: '.img' };
  let n = 0;
  for (const [type, extension] of Object.entries(types)) {
    avatars.init({
      dataDir, resolve: publicAddress,
      httpsGet: async () => ({ statusCode: 200, headers: type === 'undefined' ? {} : { 'content-type': type }, body: Buffer.from('bytes') }),
    });
    const email = `user${n++}@example.com`;
    assert.match(await avatars.getAvatarUrl(email, { originUrl: null, repoConfig: null }), /^axiboard-preview:\/\//);
    const key = avatars.cacheKeyFor(email);
    assert.deepEqual(fs.readdirSync(dataDir).filter(name => name.startsWith(`${key}.`)), [`${key}${extension}`], type);
  }
});

test('a GitLab avatar on the allowed gravatar host is fetched and cached; a failed or non-200 image is not', async () => {
  const dataDir = tmpDir();
  const hosts = [];
  const respond = (imageStatus) => async (host, requestPath) => {
    hosts.push(host);
    if (host === 'gitlab.com') return { statusCode: 200, headers: {}, body: Buffer.from(JSON.stringify({ avatar_url: 'https://secure.gravatar.com/avatar/abc.png?s=80' })) };
    assert.equal(requestPath, '/avatar/abc.png?s=80');
    return { statusCode: imageStatus, headers: { 'content-type': 'image/png' }, body: Buffer.from('gl-bytes') };
  };
  avatars.init({ dataDir, resolve: publicAddress, httpsGet: respond(200) });
  const url = await avatars.getAvatarUrl('gl@example.com', { originUrl: 'https://gitlab.com/o/r.git', repoConfig: null });
  assert.match(url, /^axiboard-preview:\/\//);
  assert.deepEqual(hosts, ['gitlab.com', 'secure.gravatar.com']);
  assert.ok(fs.readdirSync(dataDir).some(name => name.endsWith('.png')));
  avatars.init({ dataDir: tmpDir(), resolve: publicAddress, httpsGet: respond(404) });
  assert.equal(await avatars.getAvatarUrl('other@example.com', { originUrl: 'https://gitlab.com/o/r.git', repoConfig: null }), null);
});

test('a GitLab answer that is not usable gives no avatar', async () => {
  const bodies = [
    { status: 500, body: '{}' },
    { status: 200, body: 'not json' },
    { status: 200, body: '{}' },
    { status: 200, body: JSON.stringify({ avatar_url: 'http://secure.gravatar.com/a.png' }) },
  ];
  for (const { status, body } of bodies) {
    avatars.init({ dataDir: tmpDir(), resolve: publicAddress, httpsGet: async () => ({ statusCode: status, headers: {}, body: Buffer.from(body) }) });
    assert.equal(await avatars.getAvatarUrl('x@example.com', { originUrl: 'https://gitlab.com/o/r.git', repoConfig: null }), null, body);
  }
});

test('a GitHub answer that is not usable gives no avatar', async () => {
  const answers = [
    { status: 403, body: '{}' },
    { status: 200, body: 'not json' },
    { status: 200, body: '{"items":[]}' },
    { status: 200, body: JSON.stringify({ items: [{ avatar_url: 'http://avatars.githubusercontent.com/u/1' }] }) },
    { status: 200, body: JSON.stringify({ items: [{ avatar_url: 'https://elsewhere.example/u/1' }] }) },
  ];
  for (const { status, body } of answers) {
    avatars.init({ dataDir: tmpDir(), resolve: publicAddress, httpsGet: async () => ({ statusCode: status, headers: {}, body: Buffer.from(body) }) });
    assert.equal(await avatars.getAvatarUrl('x@example.com', { originUrl: 'https://github.com/o/r.git', repoConfig: null }), null, body);
  }
  avatars.init({
    dataDir: tmpDir(), resolve: publicAddress,
    httpsGet: async (host) => (host === 'api.github.com'
      ? { statusCode: 200, headers: {}, body: Buffer.from(JSON.stringify({ items: [{ avatar_url: 'https://avatars.githubusercontent.com/u/1' }] })) }
      : { statusCode: 404, headers: {}, body: Buffer.alloc(0) }),
  });
  assert.equal(await avatars.getAvatarUrl('y@example.com', { originUrl: 'https://github.com/o/r.git', repoConfig: null }), null);
});
