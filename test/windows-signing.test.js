// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The Windows signing settings of a release (scripts/windows-signing.mjs): all there and taken by Microsoft Entra ID, or
// none for a build that is not signed; the trial, which signs one program and judges it; and the publisher, held against
// the one of the last release.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { spawnSync } = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const load = () => import('../scripts/windows-signing.mjs');
const SCRIPT = path.join(__dirname, '../scripts/windows-signing.mjs');

const SET = {
  WINDOWS_SIGNING_ENDPOINT: 'https://weu.codesigning.azure.net/',
  WINDOWS_SIGNING_ACCOUNT: 'example-account',
  WINDOWS_SIGNING_PROFILE: 'example-profile',
  WINDOWS_SIGNING_PUBLISHER: 'Example Publisher',
  AZURE_TENANT_ID: '00000000-0000-4000-8000-000000000001',
  AZURE_CLIENT_ID: '00000000-0000-4000-8000-000000000002',
};
const OIDC = { ACTIONS_ID_TOKEN_REQUEST_URL: 'https://token.example.test/request?api=1', ACTIONS_ID_TOKEN_REQUEST_TOKEN: 'made-up-bearer' };

function temp(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'windows-signing-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  return dir;
}

/** GitHub's token service and Entra ID, which answers `entra`. */
function services(entra = { ok: true, status: 200, json: async () => ({}) }) {
  const asked = [];
  const fetchUrl = async (url, init) => {
    asked.push([url, init]);
    return url.startsWith('https://token.example.test/') ? { ok: true, status: 200, json: async () => ({ value: 'made-up-token' }) } : entra;
  };
  return { asked, fetchUrl };
}

/** Runs the command with `deps`, and gives its status and what it wrote. */
async function ran(argv, deps) {
  const { main } = await load();
  const lines = [];
  const warnings = [];
  const status = await main(argv, { write: (line) => lines.push(line), warn: (line) => warnings.push(line), ...deps });
  return { status, out: lines.join(''), warnings: warnings.join('') };
}

test('a build with no variables is not signed, but for a tag, where each one is asked for', async () => {
  const { asked, fetchUrl } = services();
  const branch = await ran(['check'], { env: { AZURE_TENANT_ID: 'of-other-work', REQUIRED: 'false' }, fetchUrl });
  assert.deepEqual(branch, { status: 0, out: '::notice::No WINDOWS_SIGNING_* variable here: the Windows builds are not signed.\n', warnings: '' });
  const tag = await ran(['check'], { env: { REQUIRED: 'true' }, fetchUrl });
  assert.equal(tag.status, 1);
  assert.match(tag.out, /^::error::.*windows-signing environment \(Settings > Environments\): WINDOWS_SIGNING_ENDPOINT WINDOWS_SIGNING_ACCOUNT WINDOWS_SIGNING_PROFILE WINDOWS_SIGNING_PUBLISHER AZURE_TENANT_ID AZURE_CLIENT_ID\. See Code signing in docs\/guide\.md\.\n$/);
  const part = await ran(['check'], { env: { WINDOWS_SIGNING_ACCOUNT: 'a' }, fetchUrl });
  assert.equal(part.status, 1);
  assert.match(part.out, /: WINDOWS_SIGNING_ENDPOINT WINDOWS_SIGNING_PROFILE /);
  assert.deepEqual(asked, []);
});

test('an address or an id that is not one stops', async () => {
  const { asked, fetchUrl } = services();
  const { status, out } = await ran(['check'], { env: { ...SET, WINDOWS_SIGNING_ENDPOINT: 'https://example.test', AZURE_TENANT_ID: 'a', AZURE_CLIENT_ID: 'b' }, fetchUrl });
  assert.equal(status, 1);
  assert.equal(out, '::error::WINDOWS_SIGNING_ENDPOINT is not the address of a region, https://<region>.codesigning.azure.net.\n' + '::error::AZURE_TENANT_ID is not the id of a tenant (a GUID).\n' + '::error::AZURE_CLIENT_ID is not the id of an application (a GUID).\n');
  assert.deepEqual(asked, []);
});

test('with all six, Entra ID is shown the token, and the next steps are told the build is signed', async (t) => {
  const file = path.join(temp(t), 'env');
  const { asked, fetchUrl } = services();
  const done = await ran(['check'], { env: { ...SET, ...OIDC, REQUIRED: 'true', GITHUB_ENV: file }, fetchUrl });
  assert.deepEqual(done, { status: 0, out: 'The Windows builds are signed: Microsoft Entra ID takes this job.\n', warnings: '' });
  assert.equal(fs.readFileSync(file, 'utf8'), 'AXIBOARD_WINDOWS_SIGNED=1\n');
  const [, [url, init]] = asked;
  assert.equal(url, `https://login.microsoftonline.com/${SET.AZURE_TENANT_ID}/oauth2/v2.0/token`);
  assert.equal(init.method, 'POST');
  assert.deepEqual(Object.fromEntries(init.body), {
    client_id: SET.AZURE_CLIENT_ID,
    grant_type: 'client_credentials',
    client_assertion_type: 'urn:ietf:params:oauth:client-assertion-type:jwt-bearer',
    client_assertion: 'made-up-token',
    scope: 'https://management.azure.com/.default',
  });
  assert.equal((await ran(['check'], { env: { ...SET, ...OIDC }, fetchUrl })).status, 0);
});

test('when Entra ID does not take the job, its reason is said and the token is not', async () => {
  const refused = services({ ok: false, status: 401, json: async () => ({ error: 'invalid_client', error_description: 'No matching record.\r\nTrace: 100%' }) });
  const said = await ran(['check'], { env: { ...SET, ...OIDC }, fetchUrl: refused.fetchUrl });
  assert.equal(said.status, 1);
  assert.equal(said.out, "::error::Microsoft Entra ID did not take this job's token (HTTP 401): invalid_client No matching record.%0ATrace: 100%25\n");
  const broken = services({
    ok: false,
    status: 502,
    json: async () => {
      throw new SyntaxError('not JSON');
    },
  });
  const unread = await ran(['check'], { env: { ...SET, ...OIDC }, fetchUrl: broken.fetchUrl });
  assert.equal(unread.status, 1);
  assert.match(unread.out, /HTTP 502\): undefined undefined/);
});

/** The trial with a compiler, a signature and a Windows that are made up. */
async function tried(t, { found, env = SET, fail = null } = {}) {
  const folder = temp(t);
  const compiled = [];
  const signedFiles = [];
  const deps = {
    env,
    run: async (file, args) => {
      if (fail) throw fail;
      compiled.push([file, ...args]);
      return { stdout: '', stderr: '' };
    },
    signFile: async (configuration) => signedFiles.push(configuration.path),
    signatures: async (files) => (found ? files.map((file) => ({ path: file, ...found })) : []),
  };
  return { folder, compiled, signedFiles, ...(await ran(['trial', folder], deps)) };
}

test('the trial compiles a program, signs it and takes the signature of the publisher, with a timestamp', async (t) => {
  const good = { status: 'Valid', name: 'Example Publisher', stamped: true };
  for (const root of [undefined, 'D:\\Win']) {
    const { status, out, folder, compiled, signedFiles } = await tried(t, { found: good, env: { ...SET, SystemRoot: root } });
    assert.deepEqual([status, out], [0, 'Signed and timestamped by "Example Publisher"\n']);
    const program = path.join(folder, 'axiboard-signing-trial.exe');
    assert.deepEqual(compiled, [[path.join(root ?? 'C:\\Windows', 'Microsoft.NET', 'Framework64', 'v4.0.30319', 'csc.exe'), '/nologo', `/out:${program}`, path.join(folder, 'axiboard-signing-trial.cs')]]);
    assert.match(fs.readFileSync(path.join(folder, 'axiboard-signing-trial.cs'), 'utf8'), /static void Main/);
    assert.deepEqual(signedFiles, [program]);
  }
});

test('the trial fails on another signature, on none, without the variables and when the compiler fails', async (t) => {
  for (const found of [{ status: 'NotSigned', name: '', stamped: false }, { status: 'Valid', name: 'Example Publisher', stamped: false }, { status: 'Valid', name: 'Another', stamped: true }, null]) {
    const { status, out } = await tried(t, { found });
    assert.equal(status, 1);
    assert.match(out, /^::error::The trial program is not validly signed and timestamped by "Example Publisher"\. Windows says: /);
  }
  const unsigned = await tried(t, { env: {} });
  assert.deepEqual([unsigned.status, unsigned.signedFiles], [1, []]);
  assert.match(unsigned.out, /needs the variables of the windows-signing environment/);
  const broken = await tried(t, { fail: Object.assign(new Error('Command failed'), { stdout: 'error CS0001' }) });
  assert.deepEqual([broken.status, broken.out], [1, '::error::Command failed%0Aerror CS0001\n']);
});

const RELEASE = {
  assets: [
    { name: 'Axiboard-Remote-1.2.3-win-x64.exe', browser_download_url: 'https://example.test/remote.exe' },
    { name: 'Axiboard-1.2.3-arm64.exe', browser_download_url: 'https://example.test/arm64.exe' },
    { name: 'Axiboard-1.2.3-x64.exe', browser_download_url: 'https://example.test/x64.exe' },
  ],
};

/** The publisher check with a release, a download and a Windows that are made up. */
async function held(t, { release = RELEASE, status = 200, found, env = SET } = {}) {
  const folder = temp(t);
  const asked = [];
  const downloaded = [];
  const judged = [];
  const deps = {
    env: { ...env, GITHUB_REPOSITORY: 'example/app' },
    fetchUrl: async (url, init) => {
      asked.push([url, init]);
      return { ok: status === 200, status, json: async () => release };
    },
    fetchFile: async (url) => {
      downloaded.push(url);
      return Buffer.from('MZ installer');
    },
    signatures: async (files) => {
      judged.push(...files);
      return found ? files.map((file) => ({ path: file, ...found })) : [];
    },
  };
  return { folder, asked, downloaded, judged, ...(await ran(['publisher', folder], deps)) };
}

test('the publisher of the last release, or none at all, lets the build go on', async (t) => {
  const same = await held(t, { found: { status: 'Valid', name: 'Example Publisher', stamped: true }, env: { ...SET, GITHUB_TOKEN: 'made-up' } });
  assert.deepEqual([same.status, same.out], [0, 'The last release is signed by "Example Publisher": its installed apps take an update signed by "Example Publisher".\n']);
  assert.deepEqual(same.asked, [['https://api.github.com/repos/example/app/releases/latest', { headers: { Authorization: 'bearer made-up' } }]]);
  assert.deepEqual(same.downloaded, ['https://example.test/x64.exe']);
  const installer = path.join(same.folder, 'Axiboard-1.2.3-x64.exe');
  assert.deepEqual(same.judged, [installer]);
  assert.equal(fs.readFileSync(installer, 'utf8'), 'MZ installer');
  const unsigned = await held(t, { found: { status: 'NotSigned', name: '', stamped: false } });
  assert.deepEqual([unsigned.status, unsigned.out], [0, 'The last release is not signed: its installed apps take an update signed by "Example Publisher".\n']);
  assert.deepEqual(unsigned.asked[0][1], { headers: {} });
  const none = await held(t, { status: 404 });
  assert.deepEqual([none.status, none.out, none.downloaded], [0, '::notice::No release is published yet: no installed app asks for a publisher.\n', []]);
});

test('another publisher, or a last release that cannot be read, stops', async (t) => {
  for (const found of [{ status: 'Valid', name: 'Another', stamped: true }, null]) {
    const { status, out } = await held(t, { found });
    assert.equal(status, 1);
    assert.match(out, /^::error::The last release is not signed by "Example Publisher" \(WINDOWS_SIGNING_PUBLISHER\)/);
  }
  const down = await held(t, { status: 500 });
  assert.deepEqual([down.status, down.out], [1, '::error::GitHub did not say which release is the last: HTTP 500\n']);
  const bare = await held(t, { release: { assets: [] } });
  assert.deepEqual([bare.status, bare.out], [1, '::error::The last published release has no installer of Axiboard for x64\n']);
  const without = await held(t, { env: {} });
  assert.deepEqual([without.status, without.asked], [1, []]);
  assert.match(without.out, /needs the variables of the windows-signing environment/);
});

const USAGE = 'usage: node scripts/windows-signing.mjs check | trial <folder> | publisher <folder>\n';

test('any other command is told how to call it', async () => {
  for (const argv of [[], ['check', 'more'], ['trial'], ['trial', 'a', 'b'], ['publisher'], ['publisher', 'a', 'b'], ['other'], ['other', 'a']]) {
    assert.deepEqual(await ran(argv, {}), { status: 2, out: '', warnings: USAGE });
  }
});

test('run as a command, its exit status says it', () => {
  const env = Object.fromEntries(Object.entries(process.env).filter(([name]) => !name.startsWith('WINDOWS_SIGNING_') && name !== 'REQUIRED'));
  const usage = spawnSync(process.execPath, [SCRIPT], { encoding: 'utf8', env });
  assert.deepEqual([usage.status, usage.stderr], [2, USAGE]);
  const check = spawnSync(process.execPath, [SCRIPT, 'check'], { encoding: 'utf8', env });
  assert.equal(check.status, 0);
  assert.match(check.stdout, /^::notice::/);
});
