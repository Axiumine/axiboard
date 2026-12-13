// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// scripts/qodana-token.mjs: where QODANA_TOKEN comes from (Infisical, then .env, then the environment).
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawnSync } = require('node:child_process');
const { pathToFileURL } = require('node:url');
const { HOST, startFakeInfisical, folderOf } = require('../testing/fake-infisical.js');

// eslint-disable-next-line no-unsanitized/method -- the path of this repository's own script
const load = (name = 'qodana-token.mjs') => import(pathToFileURL(path.join(__dirname, '..', 'scripts', name)).href);

const API = {
  INFISICAL_URL: HOST,
  INFISICAL_CLIENT_ID: 'client-id-1',
  INFISICAL_CLIENT_SECRET: 'client-secret-1',
  INFISICAL_PROJECT_ID: 'project-1',
  INFISICAL_ENVIRONMENT: 'dev',
};
// Nothing a message may quote.
const SECRETS = ['qdn-infisical', 'qdn-file', 'qdn-env', 'client-secret-1', 'access-1'];
const ok = (body) => ({ status: 200, body });
const logged = ok({ accessToken: 'access-1' });
const holding = folderOf([['QODANA_TOKEN', 'qdn-infisical']]);

function tree(t, files = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'qodana-token-'));
  t.after(() => {
    fs.rmSync(dir, { recursive: true, force: true });
  });
  for (const [name, text] of Object.entries(files)) fs.writeFileSync(path.join(dir, name), text);
  return dir;
}

async function server(t, state, tlsOptions) {
  const fake = await startFakeInfisical(state, tlsOptions);
  t.after(() => fake.close());
  return fake;
}

async function failsWith(promise, pattern) {
  await assert.rejects(promise, (error) => {
    assert.equal(error.name, 'TokenError');
    assert.match(error.message, pattern);
    for (const secret of SECRETS) assert.ok(!error.message.includes(secret), `the message quotes ${secret}`);
    return true;
  });
}

// What resolveQodanaToken needs against the fake server: no certificates to install.
const viaFake = (fake, extra = {}) => ({ fetch: fake.fetch, trust: () => {}, ...extra });

test('without Infisical: the .env file, then the environment', async (t) => {
  const { resolveQodanaToken } = await load();
  const both = tree(t, { '.env': 'QODANA_TOKEN="qdn-file"\n' });
  assert.deepEqual(await resolveQodanaToken({ root: both, env: { QODANA_TOKEN: 'qdn-env' } }), { token: 'qdn-file', source: 'env-file' });

  const empty = tree(t, { '.env': 'QODANA_TOKEN=\nOTHER=1\n' });
  assert.deepEqual(await resolveQodanaToken({ root: empty, env: { QODANA_TOKEN: 'qdn-env' } }), { token: 'qdn-env', source: 'environment' });

  const none = tree(t);
  await failsWith(resolveQodanaToken({ root: none, env: { QODANA_TOKEN: '' } }), /No QODANA_TOKEN: Infisical is not configured.*the \.env file holds none/);
  await failsWith(resolveQodanaToken({ root: empty, env: {} }), /\.env holds none/);
});

test('the default environment is the process one', async (t) => {
  const { resolveQodanaToken } = await load();
  const saved = { ...process.env };
  t.after(() => {
    for (const name of Object.keys(process.env)) delete process.env[name];
    Object.assign(process.env, saved);
  });
  for (const name of Object.keys(process.env)) if (name.startsWith('INFISICAL_') || name === 'QODANA_TOKEN') delete process.env[name];
  process.env.QODANA_TOKEN = 'qdn-env';

  assert.deepEqual(await resolveQodanaToken({ root: tree(t) }), { token: 'qdn-env', source: 'environment' });
});

test('a .env that cannot be read is an error that names the file and the code', async (t) => {
  const { resolveQodanaToken, readText } = await load();
  const root = tree(t);
  fs.mkdirSync(path.join(root, '.env'));

  assert.equal(readText(path.join(root, 'nothing')), undefined);
  await assert.rejects(resolveQodanaToken({ root, env: {} }), /Cannot read .*\.env \(EISDIR\)/);
});

test('a linked worktree reads the .env of the main working tree', async (t) => {
  const { resolveQodanaToken } = await load();
  const base = tree(t);
  const main = path.join(base, 'main');
  const linked = path.join(base, 'linked');
  const env = Object.fromEntries(Object.entries(process.env).filter(([name]) => !name.startsWith('GIT_')));
  const git = (...args) => {
    // eslint-disable-next-line sonarjs/no-os-command-from-path -- git from the PATH, as every hook of this repository
    const done = spawnSync('git', ['-c', 'commit.gpgsign=false', '-c', 'core.hooksPath=/dev/null', ...args], { cwd: base, env, encoding: 'utf8' });
    assert.equal(done.status, 0, done.stderr);
  };
  git('init', '-q', '-b', 'main', main);
  git('-C', main, '-c', 'user.name=t', '-c', 'user.email=t@example.test', 'commit', '-q', '--allow-empty', '-m', 'init');
  git('-C', main, 'worktree', 'add', '-q', linked, '-b', 'other');
  const none = { QODANA_TOKEN: '' };

  await failsWith(resolveQodanaToken({ root: linked, env: none }), /No QODANA_TOKEN/);
  await failsWith(resolveQodanaToken({ root: main, env: none }), /No QODANA_TOKEN/);
  fs.writeFileSync(path.join(main, '.env'), 'QODANA_TOKEN=qdn-file\n');
  const found = await resolveQodanaToken({ root: linked, env: none });
  assert.deepEqual(found, { token: 'qdn-file', source: 'env-file' });
  fs.writeFileSync(path.join(linked, '.env'), 'QODANA_TOKEN=qdn-own\n');
  assert.equal((await resolveQodanaToken({ root: linked, env: none })).token, 'qdn-own');
});

test('Infisical first: its token beats the .env file and the environment', async (t) => {
  const { resolveQodanaToken } = await load();
  const fake = await server(t, { login: logged, folder: holding });
  const root = tree(t, { '.env': 'QODANA_TOKEN=qdn-file\n' });

  const found = await resolveQodanaToken({ root, env: { ...API, QODANA_TOKEN: 'qdn-env' }, deps: viaFake(fake) });
  assert.deepEqual(found, { token: 'qdn-infisical', source: 'infisical' });

  const [login, folder] = fake.requests;
  assert.equal(login.method, 'POST');
  assert.deepEqual(JSON.parse(login.body), { clientId: 'client-id-1', clientSecret: 'client-secret-1' });
  assert.equal(folder.headers.authorization, 'Bearer access-1');
  assert.deepEqual(Object.fromEntries(folder.search), {
    projectId: 'project-1',
    environment: 'dev',
    secretPath: '/axiboard',
    viewSecretValue: 'true',
    expandSecretReferences: 'true',
    includeImports: 'true',
  });
});

test('the settings may be in the .env file, and the environment wins over it', async (t) => {
  const { resolveQodanaToken } = await load();
  const fake = await server(t, { login: logged, folder: holding });
  const lines = Object.entries({ ...API, INFISICAL_ENVIRONMENT: 'prod', INFISICAL_SECRET_PATH: '/other' }).map(([k, v]) => `${k}=${v}`);
  const root = tree(t, { '.env': `${lines.join('\n')}\n` });

  await resolveQodanaToken({ root, env: { INFISICAL_ENVIRONMENT: 'dev', INFISICAL_CLIENT_ID: '' }, deps: viaFake(fake) });
  const { environment, secretPath: where } = Object.fromEntries(fake.requests[1].search);
  assert.equal(environment, 'dev');
  assert.equal(where, '/other');
  assert.equal(JSON.parse(fake.requests[0].body).clientId, 'client-id-1');
});

test('the folder: its own value over an import, the last of a list, an empty one never', async (t) => {
  const { resolveQodanaToken } = await load();
  const state = { login: logged };
  const fake = await server(t, state);
  const root = tree(t);
  const read = () => resolveQodanaToken({ root, env: API, deps: viaFake(fake) });

  state.folder = folderOf([['QODANA_TOKEN', 'qdn-infisical']], [[['QODANA_TOKEN', 'imported'], ['OTHER', 'x']]]);
  assert.equal((await read()).token, 'qdn-infisical');
  state.folder = folderOf([['QODANA_TOKEN', '']], [[['QODANA_TOKEN', 'imported']]]);
  assert.equal((await read()).token, 'imported');
  state.folder = folderOf([['QODANA_TOKEN', '']]);
  await failsWith(read(), /Infisical holds no QODANA_TOKEN in \/axiboard/);
  state.folder = folderOf([['OTHER', 'qdn-file']]);
  await failsWith(read(), /holds no QODANA_TOKEN/);
  state.folder = ok({ secrets: [{ secretKey: 'QODANA_TOKEN', secretValue: 'qdn-infisical', secretValueHidden: true }] });
  await failsWith(read(), /hides the value of QODANA_TOKEN/);
});

test('Infisical configured and unusable fails with the cause: no fall back to .env or the environment', async (t) => {
  const { resolveQodanaToken } = await load();
  const state = { login: { status: 401, body: {} } };
  const fake = await server(t, state);
  const root = tree(t, { '.env': 'QODANA_TOKEN=qdn-file\n' });
  const read = () => resolveQodanaToken({ root, env: { ...API, QODANA_TOKEN: 'qdn-env' }, deps: viaFake(fake) });

  await failsWith(read(), /Infisical refused the login: HTTP 401/);
  state.login = logged;
  state.folder = { status: 403, body: {} };
  await failsWith(read(), /Infisical refused the secret folder: HTTP 403/);
});

test('answers it cannot read are errors that quote nothing', async (t) => {
  const { resolveQodanaToken } = await load();
  const state = {};
  const fake = await server(t, state);
  const read = () => resolveQodanaToken({ root: tree(t), env: API, deps: viaFake(fake) });
  const answers = [
    [{ login: ok({}) }, /the login with something unexpected/],
    [{ login: ok({ accessToken: '' }) }, /the login with something unexpected/],
    [{ login: ok({ accessToken: 7 }) }, /the login with something unexpected/],
    [{ login: { status: 200, body: 'null', raw: true } }, /the login with something unexpected/],
    [{ login: logged, folder: ok(null) }, /the secret folder with something unexpected/],
    [{ login: logged, folder: ok({ secrets: [], imports: 'x' }) }, /something unexpected/],
    [{ login: logged, folder: ok({ secrets: [], imports: [null] }) }, /something unexpected/],
    [{ login: logged, folder: ok({ secrets: 'qdn-env' }) }, /something unexpected/],
    [{ login: logged, folder: ok({ secrets: [null] }) }, /something unexpected/],
    [{ login: logged, folder: ok({ secrets: [{ secretKey: 'QODANA_TOKEN', secretValue: 5 }] }) }, /something unexpected/],
    [{ login: logged, folder: { status: 200, body: 'not json qdn-infisical', raw: true } }, /something unexpected/],
  ];

  for (const [next, pattern] of answers) {
    for (const key of ['login', 'folder']) delete state[key];
    Object.assign(state, next);
    await failsWith(read(), pattern);
  }
});

test('settings with a gap, a wrong address and a switched-off TLS are refused before any request', async (t) => {
  const { resolveQodanaToken } = await load();
  const root = tree(t, { '.env': 'QODANA_TOKEN=qdn-file\n' });
  const fetch = () => assert.fail('no request');
  const read = (env) => resolveQodanaToken({ root, env, deps: { fetch, trust: () => assert.fail('no trust') } });

  await failsWith(read({ INFISICAL_URL: HOST }), /configured with a gap, missing: INFISICAL_CLIENT_ID, INFISICAL_CLIENT_SECRET, INFISICAL_PROJECT_ID, INFISICAL_ENVIRONMENT$/);
  await failsWith(read({ ...API, INFISICAL_URL: 'http://infisical.test' }), /Not an https URL: INFISICAL_URL/);
  await failsWith(read({ ...API, INFISICAL_URL: 'not a url' }), /Not an https URL: INFISICAL_URL/);
  await failsWith(read({ ...API, INFISICAL_SECRET_PATH: 'axiboard' }), /Not a folder starting with "\/": INFISICAL_SECRET_PATH/);
  await failsWith(read({ ...API, NODE_TLS_REJECT_UNAUTHORIZED: '0' }), /TLS verification is off/);
});

test('a request that gets no answer fails with Node\'s code, never its message', async (t) => {
  const { resolveQodanaToken } = await load();
  const root = tree(t);
  const failing = (error) => ({ fetch: () => Promise.reject(error), trust: () => {} });
  const read = (error) => resolveQodanaToken({ root, env: API, deps: failing(error) });
  const quoting = (name, code) => Object.assign(new TypeError('fetch failed: qdn-env', { cause: code && { code } }), { name });

  await failsWith(read(quoting('TypeError', 'ECONNREFUSED')), /cannot be reached \(ECONNREFUSED\)$/);
  await failsWith(read(quoting('TimeoutError')), /cannot be reached \(TimeoutError\)$/);
  await failsWith(read(quoting('TypeError', 'DEPTH_ZERO_SELF_SIGNED_CERT')), /\(DEPTH_ZERO_SELF_SIGNED_CERT\)\. Check its certificate.*NODE_EXTRA_CA_CERTS/);
  await failsWith(read(quoting('TypeError', 'UNABLE_TO_VERIFY_LEAF_SIGNATURE')), /Check its certificate/);
});

test('a request carries no redirect and a time limit', async (t) => {
  const { resolveQodanaToken } = await load();
  const fake = await server(t, { login: logged, folder: holding });
  const seen = [];
  const fetch = (url, init) => {
    seen.push(init);
    return fake.fetch(url, init);
  };

  await resolveQodanaToken({ root: tree(t), env: API, deps: { fetch, trust: () => {} } });
  assert.equal(seen.length, 2);
  for (const init of seen) {
    assert.equal(init.redirect, 'error');
    assert.ok(init.signal instanceof AbortSignal);
  }
});

function fakeInfisicalCli(answers) {
  const calls = [];
  const run = (command, args) => {
    calls.push([command, ...args]);
    const key = args.slice(0, 2).join(' ');
    return { status: 0, stdout: '', stderr: '', ...answers[key] };
  };
  return { calls, run };
}

const CLI = { INFISICAL_PROJECT_ID: 'project-1', INFISICAL_ENVIRONMENT: 'dev' };
const gitless = { status: 128 };

test('the infisical CLI is the route when only the project and the environment are set', async (t) => {
  const { resolveQodanaToken } = await load();
  const cli = fakeInfisicalCli({ 'secrets get': { stdout: 'qdn-infisical\n' }, 'rev-parse --git-common-dir': gitless });
  const root = tree(t, { '.env': 'QODANA_TOKEN=qdn-file\n' });

  const found = await resolveQodanaToken({ root, env: { ...CLI, INFISICAL_SECRET_PATH: '/other' }, deps: { run: cli.run } });
  assert.deepEqual(found, { token: 'qdn-infisical', source: 'infisical-cli' });
  const args = ['--projectId', 'project-1', '--env', 'dev', '--path', '/other'];
  assert.deepEqual(cli.calls.at(-1), ['infisical', 'secrets', 'get', 'QODANA_TOKEN', '--plain', '--silent', ...args]);
  assert.deepEqual(cli.calls.at(-2).slice(0, 4), ['infisical', 'user', 'get', 'token']);
});

test('the infisical CLI: a token in INFISICAL_TOKEN stands for a login', async (t) => {
  const { resolveQodanaToken } = await load();
  const cli = fakeInfisicalCli({ 'secrets get': { stdout: 'qdn-infisical' }, 'user get': { status: 1 } });

  const found = await resolveQodanaToken({ root: tree(t), env: { ...CLI, INFISICAL_TOKEN: 'access-1' }, deps: { run: cli.run } });
  assert.equal(found.token, 'qdn-infisical');
  assert.ok(!cli.calls.some((call) => call[1] === 'user'));
});

test('the infisical CLI: every way it can fail says why', async (t) => {
  const { resolveQodanaToken } = await load();
  const root = tree(t);
  const read = (answers, env = CLI) => resolveQodanaToken({ root, env, deps: { run: fakeInfisicalCli(answers).run } });
  const missing = { '--version': { status: null } };

  await failsWith(read({}, { INFISICAL_PROJECT_ID: 'project-1' }), /configured with a gap, missing: INFISICAL_ENVIRONMENT$/);
  await failsWith(read(missing), /CLI route, and the infisical CLI is not installed/);
  await failsWith(read({ 'user get': { status: 1 } }), /not logged in: run `infisical login`/);
  await failsWith(read({ 'secrets get': { status: 1, stderr: 'secret not found\nmore\n' } }), /could not read QODANA_TOKEN \(exit 1\): secret not found$/);
  await failsWith(read({ 'secrets get': { status: 0, stdout: '  \n' } }), /could not read QODANA_TOKEN \(exit 0\): $/);
});

test('installTrust: the certificates of Node, the system and the file NODE_EXTRA_CA_CERTS names', async () => {
  const { installTrust } = await load();
  const installed = [];
  const tlsModule = {
    getCACertificates: (kind) => (kind === 'default' ? ['pem-a', 'pem-b'] : ['pem-b', 'pem-c']),
    setDefaultCACertificates: (list) => installed.push(list),
  };
  const readFile = (file) => (file === '/ca/own.pem' ? 'pem-own' : undefined);

  installTrust({ tlsModule, readFile }, {});
  installTrust({ tlsModule, readFile }, { NODE_EXTRA_CA_CERTS: '/ca/own.pem' });
  assert.deepEqual(installed, [['pem-a', 'pem-b', 'pem-c'], ['pem-a', 'pem-b', 'pem-c', 'pem-own']]);
  assert.throws(() => installTrust({ tlsModule, readFile }, { NODE_EXTRA_CA_CERTS: '/ca/none.pem' }), /names a file that does not exist/);
  assert.equal(installed.length, 2);
});

test('run: a program with its status and output, and one that does not start', async () => {
  const { run } = await load('run-program.mjs');

  const done = run(process.execPath, ['-e', 'console.log("out"); console.error("err"); process.exit(3)']);
  assert.deepEqual(done, { status: 3, stdout: 'out\n', stderr: 'err\n' });
  assert.deepEqual(run('no-such-program-qodana-token', []), { status: null, stdout: '', stderr: '' });
});

// A real HTTPS server with a certificate no store trusts: TLS verification stays on, and the file named by
// NODE_EXTRA_CA_CERTS in .env is what makes the difference. Node's trust is process-wide: the refusal comes first.
test('over real TLS: refused without the certificate, read with it from .env', async (t) => {
  const { resolveQodanaToken } = await load();
  const dir = tree(t);
  const key = path.join(dir, 'key.pem');
  const cert = path.join(dir, 'cert.pem');
  // eslint-disable-next-line sonarjs/no-os-command-from-path -- openssl from the PATH, only to make a test certificate
  const made = spawnSync('openssl', ['req', '-x509', '-newkey', 'rsa:2048', '-nodes', '-keyout', key, '-out', cert, '-days', '1', '-subj', '/CN=localhost', '-addext', 'subjectAltName=IP:127.0.0.1'], { encoding: 'utf8' });
  if (made.status !== 0) return t.skip('openssl cannot make a certificate here');

  const tlsOptions = { key: fs.readFileSync(key), cert: fs.readFileSync(cert) };
  const fake = await server(t, { login: logged, folder: holding }, tlsOptions);
  const env = { ...API, INFISICAL_URL: fake.origin };

  await failsWith(resolveQodanaToken({ root: dir, env }), /cannot be reached \((DEPTH_ZERO_SELF_SIGNED_CERT|SELF_SIGNED_CERT_IN_CHAIN)\)\. Check its certificate/);
  assert.equal(fake.requests.length, 0);

  fs.writeFileSync(path.join(dir, '.env'), `NODE_EXTRA_CA_CERTS=${cert}\n`);
  assert.deepEqual(await resolveQodanaToken({ root: dir, env }), { token: 'qdn-infisical', source: 'infisical' });
  assert.equal(fake.requests.length, 2);
});
