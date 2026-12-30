// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// @ts-check
// Signs a Windows build of Axiboard, and of Axiboard Remote, with Azure Artifact Signing (electron-builder's
// build.beforePack and build.win.signtoolOptions.sign).
//
// The certificate stays in Microsoft's service: SignTool asks it to sign through the dlib of Artifact Signing
// (scripts/sign-win-tools.mjs). No secret is kept: the job of the release proves who it is with GitHub's OIDC token
// (permissions id-token: write), which Microsoft Entra ID takes for the application that may sign (a federated
// credential). Such a token lasts minutes and a build signs about a hundred files: each attempt of each file asks for a
// new one.
//
// What is signed: every program and library in the app that its maker did not sign (gh, glab, herdr-core, ConPTY and two
// of Microsoft's DLLs keep theirs), with elevate.exe, the uninstallers and the installers, in SHA-256, with a timestamp:
// a certificate of Artifact Signing lasts three days, and the timestamp keeps a signature good after that.
//
// Without any WINDOWS_SIGNING_* variable nothing is signed here: a build made from the source, or on a branch, is as
// before. One with a certificate of its own (CSC_LINK, WIN_CSC_LINK, signtoolOptions.certificate*) is signed with it by
// electron-builder, as it is with no hook. Only a signed build names its publisher in app-update.yml (beforePack): an
// installed app that has one takes only an update signed by it (electron-updater), so a build with no signature must
// never name one.
import { closeSync, mkdtempSync, openSync, readSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { setTimeout as pause } from 'node:timers/promises';
import { retry, runProgram, signingTools } from './sign-win-tools.mjs';

export { retry };

/**
 * @typedef {import('./sign-win-tools.mjs').Env} Env
 * @typedef {import('./sign-win-tools.mjs').Run} Run
 * @typedef {{ signtool: string, dlib: string, dotnet: string }} Tools
 * @typedef {(deps: import('./sign-win-tools.mjs').ToolDeps) => Promise<Tools>} Load
 * @typedef {{ endpoint: string, account: string, profile: string, publisher: string, tenant: string, client: string }} Settings
 * @typedef {(url: string, init: { method?: string, headers?: Record<string, string>, body?: URLSearchParams }) => Promise<{ ok: boolean, status: number, json: () => Promise<unknown> }>} Fetch
 * @typedef {{ path: string, name?: string, site?: string | null, cscInfo?: unknown }} Configuration what electron-builder
 *   asks to sign; cscInfo is the certificate of its own that it found
 * @typedef {{ signingManager: { value: Promise<{ doSign: (configuration: Configuration, packager: Packager) => Promise<unknown> }> } }} Packager
 *   electron-builder's, as far as signing with that certificate asks for it
 * @typedef {{ publisherName?: string | string[] | null, certificateFile?: string | null, certificateSubjectName?: string | null, certificateSha1?: string | null }} SigntoolOptions
 * @typedef {{ platformSpecificBuildOptions: { signtoolOptions?: SigntoolOptions | null }, getCscLink: (name: string) => string | null | undefined }} WindowsPackager
 *   electron-builder's, as far as beforePack asks for it
 * @typedef {{
 *   env?: Env, platform?: string, run?: Run, fetchUrl?: Fetch, load?: Load,
 *   sleep?: (ms: number) => Promise<unknown>, log?: (line: string) => void,
 * }} SignDeps
 */

/** The variables of a signed build, those of the windows-signing environment of GitHub. None of them is a secret. */
export const SETTINGS = ['WINDOWS_SIGNING_ENDPOINT', 'WINDOWS_SIGNING_ACCOUNT', 'WINDOWS_SIGNING_PROFILE', 'WINDOWS_SIGNING_PUBLISHER', 'AZURE_TENANT_ID', 'AZURE_CLIENT_ID'];

// eslint-disable-next-line sonarjs/no-clear-text-protocols -- Microsoft's RFC 3161 timestamp service is plain HTTP, and its answer is signed
const TIMESTAMP = 'http://timestamp.acs.microsoft.com';

/** Every way of DefaultAzureCredential but the one of a federated token, so that no other login of the machine signs. */
const EXCLUDED = ['EnvironmentCredential', 'ManagedIdentityCredential', 'SharedTokenCacheCredential', 'VisualStudioCredential', 'VisualStudioCodeCredential', 'AzureCliCredential', 'AzurePowerShellCredential', 'AzureDeveloperCliCredential', 'InteractiveBrowserCredential'];

/**
 * A field of something that was answered or thrown.
 * @param {unknown} value
 * @param {string} name
 * @returns {unknown}
 */
export const partOf = (value, name) => Reflect.get(Object(value), name);

/**
 * All that a program that failed said.
 * @param {unknown} error
 */
export const saidBy = (error) =>
  ['message', 'stdout', 'stderr']
    .map((name) => partOf(error, name))
    .filter(Boolean)
    .join('\n');

/**
 * Whether this build is to be signed: one of the variables of the signing itself is set (the AZURE_ ones alone, which a
 * computer may have for other work, do not say it).
 * @param {Env} env
 */
export const wantsSigning = (env) => SETTINGS.some((name) => name.startsWith('WINDOWS_SIGNING_') && env[name]);

/**
 * @param {Env} env
 * @returns {Settings | null} null for a build that is not signed
 */
export function settingsOf(env) {
  if (!wantsSigning(env)) return null;
  const missing = SETTINGS.filter((name) => !env[name]);
  if (missing.length > 0) throw new Error(`Windows signing needs all of its variables, or none of the WINDOWS_SIGNING_ ones. Missing: ${missing.join(', ')}. See Code signing in docs/guide.md.`);
  const value = (/** @type {string} */ name) => String(env[name]);
  return {
    endpoint: value('WINDOWS_SIGNING_ENDPOINT'),
    account: value('WINDOWS_SIGNING_ACCOUNT'),
    profile: value('WINDOWS_SIGNING_PROFILE'),
    publisher: value('WINDOWS_SIGNING_PUBLISHER'),
    tenant: value('AZURE_TENANT_ID'),
    client: value('AZURE_CLIENT_ID'),
  };
}

/**
 * The token by which GitHub says which job this is, made out to Microsoft Entra ID. It is never written to a log.
 * @param {Env} env
 * @param {Fetch} [fetchUrl]
 */
export async function githubToken(env, fetchUrl = fetch) {
  const { ACTIONS_ID_TOKEN_REQUEST_URL: url, ACTIONS_ID_TOKEN_REQUEST_TOKEN: bearer } = env;
  if (!url || !bearer) throw new Error('No OIDC token can be asked of GitHub here: the job needs permissions id-token: write');
  const response = await fetchUrl(`${url}&audience=api%3A%2F%2FAzureADTokenExchange`, { headers: { Authorization: `bearer ${bearer}` } });
  if (!response.ok) throw new Error(`GitHub gave no OIDC token: HTTP ${response.status}`);
  const value = partOf(await response.json(), 'value');
  if (typeof value !== 'string' || value === '') throw new Error('GitHub gave no OIDC token: its answer has none');
  return value;
}

/**
 * Whether electron-builder is given a certificate to sign with, in one of the places where it looks for one.
 * @param {WindowsPackager} packager
 */
function hasOwnCertificate(packager) {
  const { certificateFile, certificateSubjectName, certificateSha1 } = packager.platformSpecificBuildOptions.signtoolOptions ?? {};
  return [certificateFile, certificateSubjectName, certificateSha1, packager.getCscLink('WIN_CSC_LINK')].some(Boolean);
}

/**
 * Writes the publisher that installed apps will ask of their updates.
 * @param {WindowsPackager} packager
 * @param {string | null} publisherName
 */
function namePublisher({ platformSpecificBuildOptions: options }, publisherName) {
  options.signtoolOptions = Object.assign(options.signtoolOptions ?? {}, { publisherName });
}

/**
 * electron-builder's beforePack: names the publisher for a build of Windows signed with Artifact Signing, and nobody for
 * one that is not signed. null, not nothing: with nothing, electron-builder would name the owner of any certificate it
 * finds, also one it did not sign with. A build signed with a certificate of its own is left to electron-builder, which
 * names its owner.
 * @param {{ electronPlatformName: string, packager: WindowsPackager }} context
 * @param {{ env?: Env, platform?: string }} [deps]
 */
export async function beforePack({ electronPlatformName, packager }, { env = process.env, platform = process.platform } = {}) {
  if (electronPlatformName !== 'win32') return;
  const settings = settingsOf(env);
  if (settings && platform !== 'win32') throw new Error('Windows signing runs on Windows: take the WINDOWS_SIGNING_* variables out of the environment to build unsigned');
  if (settings) namePublisher(packager, settings.publisher);
  else if (!hasOwnCertificate(packager)) namePublisher(packager, null);
}

/**
 * Whether a file is a program or a library of Windows, by its first bytes: node-pty's modules for the Mac are named
 * .node too.
 * @param {string} file
 */
export function isProgram(file) {
  const handle = openSync(file, 'r');
  try {
    const head = Buffer.alloc(2);
    readSync(handle, head, 0, 2, 0);
    return head.toString('latin1') === 'MZ';
  } finally {
    closeSync(handle);
  }
}

/**
 * The environment of SignTool: the job's, without what asks GitHub for tokens.
 * @param {Env} env
 * @returns {Env}
 */
const childEnv = (env) => Object.fromEntries(Object.entries(env).filter(([name]) => !name.startsWith('ACTIONS_ID_TOKEN_REQUEST_')));

/** @type {WeakMap<Load, Promise<Tools>>} */
const loaded = new WeakMap();

/**
 * The tools, downloaded once a build. A download that failed is asked for again by the next file.
 * @param {Required<SignDeps>} deps
 */
async function toolsOf({ load, env, run, sleep, log }) {
  const found = loaded.get(load) ?? load({ env, run, sleep, log });
  loaded.set(load, found);
  try {
    return await found;
  } catch (error) {
    loaded.delete(load);
    throw error;
  }
}

/**
 * @param {Configuration} configuration
 * @param {{ dlib: string, metadata: string }} files
 */
const signArgs = ({ path: file, name, site }, { dlib, metadata }) => ['sign', '/v', '/fd', 'SHA256', '/tr', TIMESTAMP, '/td', 'SHA256', '/dlib', dlib, '/dmdf', metadata, ...(name ? ['/d', name] : []), ...(site ? ['/du', site] : []), file];

/**
 * One attempt to sign a file: the token and the settings of the dlib in a folder of their own, removed after it.
 * @param {Configuration} configuration
 * @param {{ settings: Settings, tools: Tools } & Required<SignDeps>} how
 */
async function signOnce(configuration, { settings, tools, env, run, fetchUrl }) {
  const folder = mkdtempSync(path.join(env.RUNNER_TEMP || tmpdir(), 'axiboard-sign-'));
  try {
    const token = path.join(folder, 'token');
    writeFileSync(token, await githubToken(env, fetchUrl), { mode: 0o600 });
    const metadata = path.join(folder, 'metadata.json');
    const service = { Endpoint: settings.endpoint, CodeSigningAccountName: settings.account, CertificateProfileName: settings.profile, ExcludeCredentials: EXCLUDED };
    writeFileSync(metadata, JSON.stringify(service));
    const options = {
      env: { ...childEnv(env), AZURE_TENANT_ID: settings.tenant, AZURE_CLIENT_ID: settings.client, AZURE_FEDERATED_TOKEN_FILE: token, DOTNET_ROOT: tools.dotnet, DOTNET_ROOT_X64: tools.dotnet },
      timeout: 300_000,
      maxBuffer: 10 * 1024 * 1024,
    };
    await run(tools.signtool, signArgs(configuration, { dlib: tools.dlib, metadata }), options);
    // /tw: a signature with no timestamp fails, so that it is made again.
    await run(tools.signtool, ['verify', '/pa', '/tw', configuration.path], options);
  } catch (error) {
    throw new Error(`SignTool could not sign ${configuration.path}:\n${saidBy(error)}`, { cause: error });
  } finally {
    rmSync(folder, { recursive: true, force: true });
  }
}

/** @returns {Required<SignDeps>} */
const signDefaults = () => ({
  env: process.env,
  platform: process.platform,
  run: runProgram,
  fetchUrl: fetch,
  load: signingTools,
  sleep: pause,
  log: console.info,
});

/**
 * electron-builder's signtoolOptions.sign: signs one file, when this build is signed. electron-builder asks for one file
 * at a time. With no Artifact Signing, a certificate of the build's own signs as electron-builder would with no hook.
 * @param {Configuration} configuration
 * @param {Packager} [packager]
 * @param {SignDeps} [deps]
 * @returns {Promise<void>}
 */
export async function sign(configuration, packager, deps = {}) {
  const given = { ...signDefaults(), ...deps };
  const settings = settingsOf(given.env);
  if (!settings && !configuration.cscInfo) return;
  const file = configuration.path;
  if (!isProgram(file)) return;
  if (!settings) {
    const manager = await /** @type {Packager} */ (packager).signingManager.value;
    await manager.doSign(configuration, /** @type {Packager} */ (packager));
    return;
  }
  if (given.platform !== 'win32') throw new Error('Windows signing runs on Windows');
  const tools = await toolsOf(given);
  // What its maker signed keeps that signature: SignTool would replace it.
  const signed = await given.run(tools.signtool, ['verify', '/pa', file], { env: childEnv(given.env) }).then(
    () => true,
    () => false,
  );
  if (signed) return;
  await retry(() => signOnce(configuration, { ...given, settings, tools }), given);
  given.log(`  \u2022 signed with Azure Artifact Signing  file=${file}`);
}
