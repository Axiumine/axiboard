#!/usr/bin/env node
// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// @ts-check
// What a signed Windows release must be before its files are uploaded (release.yml, on the machine that built them):
//
//   node scripts/check-win-release.mjs <folder>     the folder electron-builder wrote to (dist, or companion/dist/desktop)
//
// Every program and library of every unpacked app (win*-unpacked), every installer and the uninstaller inside each must
// carry a valid signature with a timestamp (Get-AuthenticodeSignature), and those that are ours must be signed by
// WINDOWS_SIGNING_PUBLISHER: the installers, the uninstallers, the app's program and elevate.exe. Where the build wrote
// latest.yml, each app's app-update.yml must name that publisher, which the installed app then asks of every update.
// Each problem is an error of GitHub Actions. Exit status: 0 fine, 1 a problem, 2 a wrong command.
//
// Node's modules alone, but js-yaml, loaded only where there is a latest.yml: Axiboard Remote's build has none.
import { existsSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { runProgram, sevenZip } from './sign-win-tools.mjs';
import { isProgram, partOf, saidBy } from './sign-win.mjs';

/**
 * @typedef {import('./sign-win-tools.mjs').Env} Env
 * @typedef {import('./sign-win-tools.mjs').Run} Run
 * @typedef {{ path: string, status: string, name: string, stamped: boolean }} Signature
 * @typedef {{ file: string, label: string, ours: boolean }} Wanted a file to judge, and whether the signature must be ours
 * @typedef {{ wanted: Wanted[], problems: string[] }} Found
 * @typedef {(files: string[], deps: { env: Env, run: Run }) => Promise<Signature[]>} Signatures
 * @typedef {{ env?: Env, run?: Run, signatures?: Signatures, findZip?: (deps: { env: Env, run: Run }) => Promise<string> }} ReleaseDeps
 */

const SIGNED = new Set(['.exe', '.dll', '.node']);

// What Windows PowerShell says of each file of the list: the status of its signature, the name of the signer (the CN of
// the certificate) and whether it has a timestamp.
const SCRIPT = `$ErrorActionPreference = 'Stop'
$ProgressPreference = 'SilentlyContinue'
[Console]::OutputEncoding = [System.Text.Encoding]::UTF8
$files = Get-Content -LiteralPath $env:AXIBOARD_SIGNED_LIST -Raw -Encoding UTF8 | ConvertFrom-Json
$found = foreach ($file in $files) {
  $signature = Get-AuthenticodeSignature -LiteralPath $file
  $name = ''
  if ($signature.SignerCertificate) { $name = $signature.SignerCertificate.GetNameInfo('SimpleName', $false) }
  [pscustomobject]@{ path = $file; status = [string]$signature.Status; name = $name; stamped = [bool]$signature.TimeStamperCertificate }
}
ConvertTo-Json -Compress -InputObject @($found)
`;

/**
 * An error of GitHub Actions, on one line as it asks.
 * @param {string} text
 */
export const errorLine = (text) => `::error::${text.replaceAll('%', '%25').replaceAll('\r', '').replaceAll('\n', '%0A')}\n`;

/**
 * The signature of each file, as Windows judges it.
 * @param {string[]} files
 * @param {{ env?: Env, run?: Run }} [deps]
 * @returns {Promise<Signature[]>}
 */
export async function signaturesOf(files, deps = {}) {
  const { env, run } = { env: process.env, run: runProgram, ...deps };
  const folder = mkdtempSync(path.join(env.RUNNER_TEMP || tmpdir(), 'axiboard-signatures-'));
  try {
    const list = path.join(folder, 'files.json');
    writeFileSync(list, JSON.stringify(files));
    // The module folders of PowerShell 7, inherited from the shell of a step, keep Windows PowerShell from its own.
    const kept = Object.entries(env).filter(([name]) => name.toLowerCase() !== 'psmodulepath');
    const powershell = path.join(env.SystemRoot || 'C:\\Windows', 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe');
    const command = ['-NoProfile', '-NonInteractive', '-EncodedCommand', Buffer.from(SCRIPT, 'utf16le').toString('base64')];
    const { stdout } = await run(powershell, command, { env: { ...Object.fromEntries(kept), AXIBOARD_SIGNED_LIST: list }, maxBuffer: 10 * 1024 * 1024 });
    /** @type {Signature[]} */
    const found = JSON.parse(stdout);
    return found;
  } finally {
    rmSync(folder, { recursive: true, force: true });
  }
}

/** @param {string} dist */
const installersIn = (dist) =>
  readdirSync(dist, { withFileTypes: true })
    .filter((entry) => entry.isFile() && entry.name.endsWith('.exe'))
    .map((entry) => path.join(dist, entry.name));

/** @param {string} dist */
const unpackedIn = (dist) =>
  readdirSync(dist, { withFileTypes: true })
    .filter((entry) => entry.isDirectory() && entry.name.startsWith('win') && entry.name.endsWith('-unpacked'))
    .map((entry) => path.join(dist, entry.name));

/**
 * Every program and library of an unpacked app, and which of them must be signed by us.
 * @param {string} app
 * @returns {Found}
 */
function appFiles(app) {
  const programs = readdirSync(app, { recursive: true, withFileTypes: true })
    .filter((entry) => entry.isFile() && SIGNED.has(path.extname(entry.name).toLowerCase()))
    .map((entry) => path.join(entry.parentPath, entry.name))
    .filter((file) => isProgram(file));
  const own = programs.filter((file) => path.dirname(file) === app && file.toLowerCase().endsWith('.exe'));
  const elevate = path.join(app, 'resources', 'elevate.exe');
  const problems = [];
  if (own.length === 0) problems.push(`${app} has no program of its own`);
  if (!programs.includes(elevate)) problems.push(`${elevate} is missing`);
  return { wanted: programs.map((file) => ({ file, label: file, ours: file === elevate || own.includes(file) })), problems };
}

/**
 * Takes the uninstaller out of an installer, to judge it too. What comes out says whether that went well, not the exit
 * status of 7-Zip: the signature after the end of the archive is a warning to it.
 * @param {string} installer
 * @param {{ folder: string, zip: string, run: Run }} tools
 * @returns {Promise<Found>}
 */
async function uninstallerOf(installer, { folder, zip, run }) {
  const out = mkdtempSync(path.join(folder, 'uninstaller-'));
  const said = await run(zip, ['e', installer, `-o${out}`, '-y', '-r', 'Uninstall *.exe'], {}).then(
    () => '',
    (/** @type {unknown} */ error) => saidBy(error),
  );
  const files = readdirSync(out);
  if (files.length !== 1) return { wanted: [], problems: [`${installer}: ${files.length} uninstallers came out of it, not one. ${said}`] };
  return { wanted: [{ file: path.join(out, String(files[0])), label: `the uninstaller of ${installer}`, ours: true }], problems: [] };
}

/**
 * @param {string[]} installers
 * @param {string} folder
 * @param {Required<ReleaseDeps>} deps
 * @returns {Promise<Found>}
 */
async function installerFiles(installers, folder, { env, run, findZip }) {
  const wanted = installers.map((file) => ({ file, label: file, ours: true }));
  const problems = [];
  const zip = installers.length > 0 ? await findZip({ env, run }) : '';
  for (const installer of installers) {
    const inside = await uninstallerOf(installer, { folder, zip, run });
    wanted.push(...inside.wanted);
    problems.push(...inside.problems);
  }
  return { wanted, problems };
}

/**
 * What is wrong with the signature of one file.
 * @param {Wanted} file
 * @param {Signature | undefined} found
 * @param {string} publisher
 * @returns {string[]}
 */
function judged({ label, ours }, found, publisher) {
  if (!found) return [`${label}: Windows said nothing of its signature`];
  if (found.status !== 'Valid') return [`${label} is not validly signed: ${found.status}`];
  if (!found.stamped) return [`${label} is signed with no timestamp: its signature ends with the certificate`];
  if (ours && found.name !== publisher) return [`${label} is signed by "${found.name}", not by "${publisher}"`];
  return [];
}

/**
 * Where installed apps update themselves (latest.yml), each app must ask the publisher of its updates.
 * @param {string} dist
 * @param {string[]} apps
 * @param {string} publisher
 * @returns {string[]}
 */
function feedProblems(dist, apps, publisher) {
  if (!existsSync(path.join(dist, 'latest.yml'))) return [];
  /** @type {typeof import('js-yaml')} */
  const yaml = createRequire(import.meta.url)('js-yaml');
  return apps.flatMap((app) => {
    const file = path.join(app, 'resources', 'app-update.yml');
    if (!existsSync(file)) return [`${file} is missing: the app would not update itself`];
    const named = [partOf(yaml.load(readFileSync(file, 'utf8')), 'publisherName')].flat();
    return named.includes(publisher) ? [] : [`${file} does not name "${publisher}" as the publisher`];
  });
}

/**
 * @param {string} dist
 * @param {string} publisher
 * @param {ReleaseDeps} [deps]
 * @returns {Promise<string[]>}
 */
export async function releaseProblems(dist, publisher, deps = {}) {
  const given = { env: process.env, run: runProgram, signatures: signaturesOf, findZip: sevenZip, ...deps };
  const installers = installersIn(dist);
  const apps = unpackedIn(dist);
  const folder = mkdtempSync(path.join(given.env.RUNNER_TEMP || tmpdir(), 'axiboard-release-'));
  try {
    const found = [await installerFiles(installers, folder, given), ...apps.map((app) => appFiles(app))];
    const wanted = found.flatMap((part) => part.wanted);
    const signatures =
      wanted.length > 0
        ? await given.signatures(
            wanted.map(({ file }) => file),
            { env: given.env, run: given.run },
          )
        : [];
    const byPath = new Map(signatures.map((signature) => [signature.path, signature]));
    return [...(installers.length > 0 ? [] : [`No installer in ${dist}`]), ...(apps.length > 0 ? [] : [`No unpacked app in ${dist}`]), ...found.flatMap((part) => part.problems), ...wanted.flatMap((file) => judged(file, byPath.get(file.file), publisher)), ...feedProblems(dist, apps, publisher)];
  } finally {
    rmSync(folder, { recursive: true, force: true });
  }
}

/**
 * @param {string[]} argv
 * @param {ReleaseDeps & { write?: (line: string) => unknown }} [given]
 * @returns {Promise<number>}
 */
export async function main(argv, given = {}) {
  const { write, ...deps } = { write: (/** @type {string} */ line) => process.stdout.write(line), env: process.env, ...given };
  const [dist] = argv;
  if (!dist || argv.length !== 1) {
    write('usage: node scripts/check-win-release.mjs <folder>\n');
    return 2;
  }
  const publisher = deps.env.WINDOWS_SIGNING_PUBLISHER;
  if (!publisher) {
    write(errorLine('WINDOWS_SIGNING_PUBLISHER is not set: it names who the files must be signed by.'));
    return 1;
  }
  try {
    const problems = await releaseProblems(path.resolve(dist), publisher, deps);
    for (const problem of problems) write(errorLine(problem));
    if (problems.length > 0) return 1;
    write(`${dist}: signed by "${publisher}" and timestamped\n`);
    return 0;
  } catch (error) {
    write(errorLine(saidBy(error)));
    return 1;
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main(process.argv.slice(2)).then((status) => {
    process.exitCode = status;
  });
}
