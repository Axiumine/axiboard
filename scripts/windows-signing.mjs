#!/usr/bin/env node
// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// @ts-check
// The Windows signing of the release (the windows-signing environment of GitHub), for the jobs of release.yml and of
// windows-signing.yml:
//
//   node scripts/windows-signing.mjs check            the six variables are all there and Microsoft Entra ID takes the job
//                                                     for the application that signs, or there is none (a build that is
//                                                     not signed): else the job stops. With REQUIRED=true (a tag) none is
//                                                     an error too.
//   node scripts/windows-signing.mjs trial <folder>   signs a program made on the spot in <folder>, and judges its
//                                                     signature (on Windows)
//   node scripts/windows-signing.mjs publisher <folder>  downloads into <folder> the installer of the last published release
//                                                     and stops when another publisher than WINDOWS_SIGNING_PUBLISHER
//                                                     signed it, as installed apps would refuse the next one. An
//                                                     unsigned release, or none, passes (on Windows)
//
// A check that passes puts AXIBOARD_WINDOWS_SIGNED=1 in the environment of the next steps.
// Node's modules alone: the check runs before, or without, npm ci.
import { appendFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import common from './after-pack-common.js';
import { errorLine, signaturesOf } from './check-win-release.mjs';
import { runProgram } from './sign-win-tools.mjs';
import { SETTINGS, githubToken, partOf, saidBy, settingsOf, sign, wantsSigning } from './sign-win.mjs';

/**
 * @typedef {import('./sign-win-tools.mjs').Env} Env
 * @typedef {import('./sign-win.mjs').Fetch} Fetch
 * @typedef {{
 *   env?: Env, write?: (line: string) => unknown, warn?: (line: string) => unknown, fetchUrl?: Fetch,
 *   run?: import('./sign-win-tools.mjs').Run,
 *   signFile?: (configuration: { path: string }, packager: undefined, deps: { env: Env }) => Promise<void>,
 *   signatures?: import('./check-win-release.mjs').Signatures,
 *   fetchFile?: (url: string) => Promise<Buffer>,
 * }} Deps
 */

const GUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** @type {[string, RegExp, string][]} */
const FORMS = [
  ['WINDOWS_SIGNING_ENDPOINT', /^https:\/\/[a-z0-9]+\.codesigning\.azure\.net\/?$/, 'the address of a region, https://<region>.codesigning.azure.net'],
  ['AZURE_TENANT_ID', GUID, 'the id of a tenant (a GUID)'],
  ['AZURE_CLIENT_ID', GUID, 'the id of an application (a GUID)'],
];

/**
 * @param {Env} env
 * @returns {string[]}
 */
function settingProblems(env) {
  const missing = SETTINGS.filter((name) => !env[name]);
  if (missing.length > 0) return [`The Windows builds are signed with Azure Artifact Signing: add these variables to the windows-signing environment (Settings > Environments): ${missing.join(' ')}. See Code signing in docs/guide.md.`];
  return FORMS.filter(([name, form]) => !form.test(String(env[name]))).map(([name, , wanted]) => `${name} is not ${wanted}.`);
}

/**
 * Signs in to Microsoft Entra ID with the job's token, as the signing will: that shows the federated credential in
 * seconds. The token asked for is of Azure's management, which needs no role: it proves who the job is, and no more.
 * @param {Env} env
 * @param {Fetch} fetchUrl
 */
async function proveIdentity(env, fetchUrl) {
  const body = new URLSearchParams({
    client_id: String(env.AZURE_CLIENT_ID),
    grant_type: 'client_credentials',
    client_assertion_type: 'urn:ietf:params:oauth:client-assertion-type:jwt-bearer',
    client_assertion: await githubToken(env, fetchUrl),
    scope: 'https://management.azure.com/.default',
  });
  const response = await fetchUrl(`https://login.microsoftonline.com/${env.AZURE_TENANT_ID}/oauth2/v2.0/token`, { method: 'POST', body });
  if (response.ok) return;
  const answer = await response.json().catch(() => null);
  throw new Error(`Microsoft Entra ID did not take this job's token (HTTP ${response.status}): ${String(partOf(answer, 'error'))} ${String(partOf(answer, 'error_description'))}`);
}

/**
 * @param {Required<Deps>} deps
 * @returns {Promise<number>}
 */
async function check({ env, write, fetchUrl }) {
  if (!wantsSigning(env) && env.REQUIRED !== 'true') {
    write('::notice::No WINDOWS_SIGNING_* variable here: the Windows builds are not signed.\n');
    return 0;
  }
  const problems = settingProblems(env);
  if (problems.length === 0) await proveIdentity(env, fetchUrl);
  for (const problem of problems) write(errorLine(problem));
  if (problems.length > 0) return 1;
  if (env.GITHUB_ENV) appendFileSync(env.GITHUB_ENV, 'AXIBOARD_WINDOWS_SIGNED=1\n');
  write('The Windows builds are signed: Microsoft Entra ID takes this job.\n');
  return 0;
}

/**
 * @param {string} folder
 * @param {Required<Deps>} deps
 * @returns {Promise<number>}
 */
async function trial(folder, { env, write, run, signFile, signatures }) {
  const settings = settingsOf(env);
  if (!settings) {
    write(errorLine('The trial signs: it needs the variables of the windows-signing environment.'));
    return 1;
  }
  const source = path.join(folder, 'axiboard-signing-trial.cs');
  const program = path.join(folder, 'axiboard-signing-trial.exe');
  writeFileSync(source, 'internal static class Trial\n{ private static void Main() { } }\n');
  // The C# compiler of the .NET Framework, which every Windows has.
  const compiler = path.join(env.SystemRoot || 'C:\\Windows', 'Microsoft.NET', 'Framework64', 'v4.0.30319', 'csc.exe');
  await run(compiler, ['/nologo', `/out:${program}`, source], {});
  await signFile({ path: program }, undefined, { env });
  const [found] = await signatures([program], { env, run });
  if (found?.status !== 'Valid' || !found.stamped || found.name !== settings.publisher) {
    write(errorLine(`The trial program is not validly signed and timestamped by "${settings.publisher}". Windows says: ${JSON.stringify(found ?? null)}`));
    return 1;
  }
  write(`Signed and timestamped by "${found.name}"\n`);
  return 0;
}

/** The desktop app's installer for x64 among the files of a release. Axiboard Remote does not update itself. */
const INSTALLER = /^Axiboard-\d+\.\d+\.\d+-x64\.exe$/;

/**
 * Downloads into `folder` the installer of the last published release of this repository (GITHUB_REPOSITORY).
 * @param {string} folder
 * @param {Required<Deps>} deps
 * @returns {Promise<string | null>} null when nothing was published
 */
async function lastInstaller(folder, { env, fetchUrl, fetchFile }) {
  /** @type {Record<string, string>} */
  const headers = env.GITHUB_TOKEN ? { Authorization: `bearer ${env.GITHUB_TOKEN}` } : {};
  const response = await fetchUrl(`https://api.github.com/repos/${env.GITHUB_REPOSITORY}/releases/latest`, { headers });
  if (response.status === 404) return null;
  if (!response.ok) throw new Error(`GitHub did not say which release is the last: HTTP ${response.status}`);
  const assets = [partOf(await response.json(), 'assets')].flat();
  const asset = assets.find((found) => INSTALLER.test(String(partOf(found, 'name'))));
  if (!asset) throw new Error('The last published release has no installer of Axiboard for x64');
  const installer = path.join(folder, String(partOf(asset, 'name')));
  writeFileSync(installer, await fetchFile(String(partOf(asset, 'browser_download_url'))));
  return installer;
}

/**
 * An installed app takes an update only from the publisher it was signed by (electron-updater): after another name, as a
 * new identity validation may give, no installed copy updates again.
 * @param {string} folder
 * @param {Required<Deps>} deps
 * @returns {Promise<number>}
 */
async function publisher(folder, deps) {
  const { env, write, run, signatures } = deps;
  const settings = settingsOf(env);
  if (!settings) {
    write(errorLine('The publisher is checked for a signed build: it needs the variables of the windows-signing environment.'));
    return 1;
  }
  const installer = await lastInstaller(folder, deps);
  if (!installer) {
    write('::notice::No release is published yet: no installed app asks for a publisher.\n');
    return 0;
  }
  const [found] = await signatures([installer], { env, run });
  if (found?.status !== 'NotSigned' && found?.name !== settings.publisher) {
    write(errorLine(`The last release is not signed by "${settings.publisher}" (WINDOWS_SIGNING_PUBLISHER): its installed apps would refuse every update. See Code signing in docs/guide.md. Windows says: ${JSON.stringify(found ?? null)}`));
    return 1;
  }
  const signed = found.status === 'NotSigned' ? 'not signed' : `signed by "${found.name}"`;
  write(`The last release is ${signed}: its installed apps take an update signed by "${settings.publisher}".\n`);
  return 0;
}

/**
 * What a command line asks for, or undefined when it is none of these.
 * @param {string[]} argv
 * @returns {((deps: Required<Deps>) => Promise<number>) | undefined}
 */
function commandOf([command, folder, ...more]) {
  if (more.length > 0) return undefined;
  if (command === 'check') return folder === undefined ? check : undefined;
  if (!folder) return undefined;
  if (command === 'trial') return (deps) => trial(folder, deps);
  return command === 'publisher' ? (deps) => publisher(folder, deps) : undefined;
}

/**
 * @param {string[]} argv
 * @param {Deps} [given]
 * @returns {Promise<number>}
 */
export async function main(argv, given = {}) {
  /** @type {Required<Deps>} */
  const deps = {
    env: process.env,
    write: (line) => process.stdout.write(line),
    warn: (line) => process.stderr.write(line),
    fetchUrl: fetch,
    run: runProgram,
    signFile: sign,
    signatures: signaturesOf,
    fetchFile: common.download,
    ...given,
  };
  const command = commandOf(argv);
  if (!command) {
    deps.warn('usage: node scripts/windows-signing.mjs check | trial <folder> | publisher <folder>\n');
    return 2;
  }
  try {
    return await command(deps);
  } catch (error) {
    deps.write(errorLine(saidBy(error)));
    return 1;
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main(process.argv.slice(2)).then((status) => {
    process.exitCode = status;
  });
}
