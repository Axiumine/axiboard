// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The Windows signature (scripts/sign-win.mjs): nothing without the variables, everything that its maker did not sign with
// them, a new OIDC token for each attempt, and a publisher in app-update.yml for a signed build alone. A certificate of
// the build's own is left to electron-builder.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { createRequire } = require('node:module');
const pkg = require('../package.json');
const remote = require('../companion/desktop/package.json');

// electron-builder's own signing, at the version that builds the app.
const builder = createRequire(require.resolve('electron-builder'));
const { WindowsSignToolManager } = builder('app-builder-lib/out/codeSign/windowsSignToolManager');

const load = () => import('../scripts/sign-win.mjs');

const SET = {
  WINDOWS_SIGNING_ENDPOINT: 'https://weu.codesigning.azure.net',
  WINDOWS_SIGNING_ACCOUNT: 'example-account',
  WINDOWS_SIGNING_PROFILE: 'example-profile',
  WINDOWS_SIGNING_PUBLISHER: 'Example Publisher',
  AZURE_TENANT_ID: '00000000-0000-4000-8000-000000000001',
  AZURE_CLIENT_ID: '00000000-0000-4000-8000-000000000002',
};
const OIDC = { ACTIONS_ID_TOKEN_REQUEST_URL: 'https://token.example.test/request?api=1', ACTIONS_ID_TOKEN_REQUEST_TOKEN: 'made-up-bearer' };
const TOOLS = { signtool: 'C:/tools/signtool.exe', dlib: 'C:/tools/Dlib.dll', dotnet: 'C:/tools/dotnet' };

/** A folder with a program and a file of another system named as one. */
function files(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'sign-win-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const program = path.join(dir, 'app.exe');
  const mach = path.join(dir, 'pty.node');
  fs.writeFileSync(program, 'MZ and the rest');
  fs.writeFileSync(mach, Buffer.from([0xcf, 0xfa, 0xed, 0xfe]));
  return { dir, program, mach };
}

/** A token service that counts what it gave. */
function tokens() {
  const asked = [];
  const fetchUrl = async (url, init) => {
    asked.push([url, init]);
    return { ok: true, status: 200, json: async () => ({ value: `made-up-token-${asked.length}` }) };
  };
  return { asked, fetchUrl };
}

/**
 * A SignTool: `signed` says whether the file is signed already, `failures` how many signatures fail. What it was given,
 * with the files the dlib reads, is kept.
 */
function signtool({ signed = false, failures = 0 } = {}) {
  const calls = [];
  let left = failures;
  const run = async (file, args, options) => {
    calls.push({ file, args, options });
    if (args[0] === 'verify') {
      if (!args.includes('/tw') && !signed) throw new Error('No signature found');
      return { stdout: '', stderr: '' };
    }
    calls.at(-1).token = fs.readFileSync(options.env.AZURE_FEDERATED_TOKEN_FILE, 'utf8');
    calls.at(-1).metadata = JSON.parse(fs.readFileSync(args[args.indexOf('/dmdf') + 1], 'utf8'));
    if (left-- > 0) throw Object.assign(new Error('Command failed'), { stdout: 'SignTool Error', stderr: '403 Forbidden' });
    return { stdout: '', stderr: '' };
  };
  return { calls, run };
}

function setup(t, { env = {}, tool = signtool(), more = {} } = {}) {
  const { program, mach, dir } = files(t);
  const { asked, fetchUrl } = tokens();
  const waits = [];
  const lines = [];
  let loads = 0;
  const deps = {
    env: { ...SET, ...OIDC, RUNNER_TEMP: dir, Path: 'kept', ...env },
    platform: 'win32',
    run: tool.run,
    fetchUrl,
    load: async () => {
      loads += 1;
      return TOOLS;
    },
    sleep: async (ms) => waits.push(ms),
    log: (line) => lines.push(line),
    ...more,
  };
  return { program, mach, dir, deps, calls: tool.calls, asked, waits, lines, loads: () => loads };
}

test('without a WINDOWS_SIGNING_ variable nothing is signed, whatever else the computer has', async (t) => {
  const { sign, settingsOf, wantsSigning } = await load();
  const { program, deps, calls } = setup(t, { env: { ...Object.fromEntries(Object.keys(SET).map((name) => [name, ''])), AZURE_TENANT_ID: 'of-other-work' } });
  await sign({ path: program }, undefined, deps);
  assert.deepEqual(calls, []);
  assert.equal(settingsOf({}), null);
  assert.equal(wantsSigning({ AZURE_CLIENT_ID: 'x', WINDOWS_SIGNING_ACCOUNT: '' }), false);
  assert.equal(wantsSigning({ WINDOWS_SIGNING_PROFILE: 'x' }), true);
});

test('with a part of the variables it stops, naming what is missing', async () => {
  const { settingsOf } = await load();
  assert.throws(() => settingsOf({ WINDOWS_SIGNING_ENDPOINT: 'e', AZURE_TENANT_ID: 't' }), /Missing: WINDOWS_SIGNING_ACCOUNT, WINDOWS_SIGNING_PROFILE, WINDOWS_SIGNING_PUBLISHER, AZURE_CLIENT_ID\./);
  assert.deepEqual(settingsOf(SET), {
    endpoint: SET.WINDOWS_SIGNING_ENDPOINT,
    account: 'example-account',
    profile: 'example-profile',
    publisher: 'Example Publisher',
    tenant: SET.AZURE_TENANT_ID,
    client: SET.AZURE_CLIENT_ID,
  });
});

test('a file that is not a program of Windows is left, and signing runs on Windows alone', async (t) => {
  const { sign, isProgram } = await load();
  const { program, mach, deps, calls } = setup(t);
  assert.equal(isProgram(program), true);
  assert.equal(isProgram(mach), false);
  await sign({ path: mach }, undefined, deps);
  await assert.rejects(sign({ path: program }, undefined, { ...deps, platform: 'linux' }), /Windows signing runs on Windows/);
  assert.deepEqual(calls, []);
});

test('a file its maker signed keeps that signature', async (t) => {
  const { sign } = await load();
  const { program, deps, calls, asked } = setup(t, { tool: signtool({ signed: true }) });
  await sign({ path: program }, undefined, deps);
  assert.deepEqual(
    calls.map(({ args }) => args),
    [['verify', '/pa', program]],
  );
  assert.equal(calls[0].options.env.ACTIONS_ID_TOKEN_REQUEST_TOKEN, undefined);
  assert.deepEqual(asked, []);
});

test('an unsigned file is signed through the dlib with a token of its own, timestamped and verified', async (t) => {
  const { sign } = await load();
  const { program, dir, deps, calls, asked, lines } = setup(t);
  await sign({ path: program, name: 'Axiboard', site: 'https://example.test' }, undefined, deps);
  const [, signing, verify] = calls;
  const metadata = signing.args[signing.args.indexOf('/dmdf') + 1];
  assert.equal(signing.file, TOOLS.signtool);
  assert.deepEqual(signing.args, ['sign', '/v', '/fd', 'SHA256', '/tr', 'http://timestamp.acs.microsoft.com', '/td', 'SHA256', '/dlib', TOOLS.dlib, '/dmdf', metadata, '/d', 'Axiboard', '/du', 'https://example.test', program]);
  assert.deepEqual(verify.args, ['verify', '/pa', '/tw', program]);
  assert.deepEqual(signing.metadata, {
    Endpoint: SET.WINDOWS_SIGNING_ENDPOINT,
    CodeSigningAccountName: 'example-account',
    CertificateProfileName: 'example-profile',
    ExcludeCredentials: ['EnvironmentCredential', 'ManagedIdentityCredential', 'SharedTokenCacheCredential', 'VisualStudioCredential', 'VisualStudioCodeCredential', 'AzureCliCredential', 'AzurePowerShellCredential', 'AzureDeveloperCliCredential', 'InteractiveBrowserCredential'],
  });
  assert.equal(signing.token, 'made-up-token-1');
  assert.equal(asked.length, 1);
  const { env, timeout, maxBuffer } = signing.options;
  assert.deepEqual([timeout, maxBuffer], [300_000, 10 * 1024 * 1024]);
  assert.equal(env.ACTIONS_ID_TOKEN_REQUEST_URL, undefined);
  assert.equal(env.ACTIONS_ID_TOKEN_REQUEST_TOKEN, undefined);
  assert.deepEqual([env.Path, env.AZURE_TENANT_ID, env.AZURE_CLIENT_ID, env.DOTNET_ROOT, env.DOTNET_ROOT_X64], ['kept', SET.AZURE_TENANT_ID, SET.AZURE_CLIENT_ID, TOOLS.dotnet, TOOLS.dotnet]);
  assert.equal(fs.existsSync(env.AZURE_FEDERATED_TOKEN_FILE), false);
  assert.equal(path.dirname(path.dirname(env.AZURE_FEDERATED_TOKEN_FILE)), dir);
  assert.deepEqual(lines, [`  \u2022 signed with Azure Artifact Signing  file=${program}`]);
});

test('without a name or an address SignTool is given neither, and the tools are downloaded once', async (t) => {
  const { sign } = await load();
  const { program, deps, calls, loads } = setup(t);
  delete deps.env.RUNNER_TEMP;
  await sign({ path: program }, undefined, deps);
  await sign({ path: program }, undefined, deps);
  assert.equal(loads(), 1);
  assert.equal(calls[1].args.includes('/d'), false);
  assert.equal(calls[1].args.includes('/du'), false);
});

test('a signature that fails is made again with a new token, and after three the build stops with what SignTool said', async (t) => {
  const { sign } = await load();
  const once = setup(t, { tool: signtool({ failures: 1 }) });
  await sign({ path: once.program }, undefined, once.deps);
  assert.deepEqual(once.waits, [15_000]);
  assert.deepEqual(
    once.calls.filter(({ args }) => args[0] === 'sign').map(({ token }) => token),
    ['made-up-token-1', 'made-up-token-2'],
  );
  const never = setup(t, { tool: signtool({ failures: 3 }) });
  await assert.rejects(sign({ path: never.program }, undefined, never.deps), (error) => {
    assert.match(error.message, /SignTool could not sign .*app\.exe:\nCommand failed\nSignTool Error\n403 Forbidden/);
    return true;
  });
  assert.deepEqual(never.waits, [15_000, 45_000]);
  assert.deepEqual(
    fs.readdirSync(never.dir).filter((name) => name.startsWith('axiboard-sign-')),
    [],
  );
});

test('a job that may not ask for a token stops, saying which permission it needs', async (t) => {
  const { sign } = await load();
  const { program, deps } = setup(t, { env: { ACTIONS_ID_TOKEN_REQUEST_TOKEN: '' } });
  await assert.rejects(sign({ path: program }, undefined, deps), /the job needs permissions id-token: write/);
});

test('tools that could not be downloaded are asked for again by the next file', async (t) => {
  const { sign } = await load();
  let loads = 0;
  const failing = async () => {
    loads += 1;
    if (loads === 1) throw new Error('nuget is down');
    return TOOLS;
  };
  const { program, deps } = setup(t, { more: { load: failing } });
  await assert.rejects(sign({ path: program }, undefined, deps), /nuget is down/);
  await sign({ path: program }, undefined, deps);
  assert.equal(loads, 2);
});

test("GitHub's token is asked for Entra ID, and an answer without one stops", async () => {
  const { githubToken } = await load();
  const { asked, fetchUrl } = tokens();
  assert.equal(await githubToken(OIDC, fetchUrl), 'made-up-token-1');
  assert.deepEqual(asked, [['https://token.example.test/request?api=1&audience=api%3A%2F%2FAzureADTokenExchange', { headers: { Authorization: 'bearer made-up-bearer' } }]]);
  await assert.rejects(githubToken({ ACTIONS_ID_TOKEN_REQUEST_TOKEN: 'b' }, fetchUrl), /id-token: write/);
  await assert.rejects(
    githubToken(OIDC, async () => ({ ok: false, status: 500, json: async () => ({}) })),
    /GitHub gave no OIDC token: HTTP 500/,
  );
  for (const answer of [{}, { value: '' }, null]) {
    await assert.rejects(
      githubToken(OIDC, async () => ({ ok: true, status: 200, json: async () => answer })),
      /its answer has none/,
    );
  }
});

/** What beforePack is given: electron-builder's options of Windows, and the certificate it is told of. */
const packing = (signtoolOptions, link) => ({ platformSpecificBuildOptions: { signtoolOptions }, getCscLink: (name) => (name === 'WIN_CSC_LINK' ? link : undefined) });

test('the publisher is named for a signed build of Windows, and nobody for an unsigned one', async () => {
  const { beforePack } = await load();
  const named = async (electronPlatformName, env, { options = { sign: 'x' }, link } = {}) => {
    const packager = packing(options, link);
    await beforePack({ electronPlatformName, packager }, { env, platform: 'win32' });
    return packager.platformSpecificBuildOptions.signtoolOptions;
  };
  assert.deepEqual(await named('darwin', SET), { sign: 'x' });
  assert.deepEqual(await named('win32', SET), { sign: 'x', publisherName: 'Example Publisher' });
  assert.deepEqual(await named('win32', SET, { link: 'own.pfx' }), { sign: 'x', publisherName: 'Example Publisher' });
  assert.deepEqual(await named('win32', {}), { sign: 'x', publisherName: null });
  assert.deepEqual(await named('win32', {}, { link: '' }), { sign: 'x', publisherName: null });
  assert.deepEqual(await named('win32', {}, { options: null }), { publisherName: null });
  await assert.rejects(beforePack({ electronPlatformName: 'win32', packager: packing({}) }, { env: SET, platform: 'linux' }), /Windows signing runs on Windows/);
});

test('with a certificate of its own and no variables, electron-builder is left to name its owner', async () => {
  const { beforePack } = await load();
  const own = [{ link: 'own.pfx' }, { options: { certificateFile: 'own.pfx' } }, { options: { certificateSubjectName: 'Example' } }, { options: { certificateSha1: 'ab12' } }];
  for (const { options = { sign: 'x' }, link } of own) {
    const packager = packing(options, link);
    await beforePack({ electronPlatformName: 'win32', packager }, { env: {}, platform: 'win32' });
    assert.deepEqual(packager.platformSpecificBuildOptions.signtoolOptions, options);
    assert.equal('publisherName' in options, false);
  }
});

test('with a certificate of its own and no variables, electron-builder signs as it would with no hook', async (t) => {
  const { sign } = await load();
  const { program, mach, deps, calls } = setup(t, { env: Object.fromEntries(Object.keys(SET).map((name) => [name, ''])) });
  const signed = [];
  const packager = { signingManager: { value: Promise.resolve({ doSign: async (...given) => signed.push(given) }) } };
  const configuration = { path: program, cscInfo: { file: 'own.pfx' } };
  await sign(configuration, packager, deps);
  await sign({ path: mach, cscInfo: { file: 'own.pfx' } }, packager, deps);
  assert.deepEqual(signed, [[configuration, packager]]);
  assert.deepEqual(calls, []);
  assert.equal(typeof WindowsSignToolManager.prototype.doSign, 'function');
});

test('with no settings the hooks do nothing on this computer', async (t) => {
  const { beforePack, sign } = await load();
  const kept = Object.fromEntries(Object.keys(SET).map((name) => [name, process.env[name]]));
  for (const name of Object.keys(SET)) delete process.env[name];
  t.after(() => {
    for (const [name, value] of Object.entries(kept)) if (value !== undefined) process.env[name] = value;
  });
  const packager = { platformSpecificBuildOptions: {}, getCscLink: () => undefined };
  await beforePack({ electronPlatformName: 'win32', packager });
  assert.deepEqual(packager.platformSpecificBuildOptions, { signtoolOptions: { publisherName: null } });
  await sign({ path: 'no-such-file' });
});

test("electron-builder names no publisher when there is no certificate, and the signed build's one whatever it finds", async () => {
  const { beforePack } = await load();
  for (const [env, link, expected] of [
    [{}, undefined, null],
    [SET, 'a-certificate.pfx', ['Example Publisher']],
  ]) {
    const packager = { platformSpecificBuildOptions: structuredClone(pkg.build.win), getCscLink: () => link, getCscPassword: () => '' };
    const manager = new WindowsSignToolManager(packager);
    await beforePack({ electronPlatformName: 'win32', packager }, { env, platform: 'win32' });
    assert.deepEqual(await manager.computedPublisherName.value, expected);
  }
});

test('both apps sign every program and library through this hook, once, and name no publisher of their own', () => {
  for (const { build } of [pkg, remote]) {
    assert.equal(build.beforePack, './scripts/sign-win.mjs');
    assert.deepEqual(build.win.signExts, ['.dll', '.node']);
    assert.deepEqual(build.win.signtoolOptions, { sign: './scripts/sign-win.mjs', signingHashAlgorithms: ['sha256'] });
    assert.equal(build.win.azureSignOptions, undefined);
    assert.equal(build.win.publisherName, undefined);
  }
});
