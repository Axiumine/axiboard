// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// @ts-check
// The programs that sign a Windows build with Azure Artifact Signing (scripts/sign-win.mjs), and the 7-Zip that opens an
// installer to check it (scripts/check-win-release.mjs). Each is a pinned release of its maker, downloaded for the
// build, checked against its SHA-256 and unpacked in a folder that is removed when the process ends: nothing is
// installed on the computer and nothing stays on it.
//
// SignTool, and the dlib through which it signs with Artifact Signing, come from NuGet (the versions Microsoft's own
// Azure/artifact-signing-action takes). The dlib needs .NET 10: that runtime is unzipped beside them, and SignTool is
// told where it is (DOTNET_ROOT). electron-builder's own setting for Artifact Signing (azureSignOptions) is not used: it
// installs a PowerShell module of no pinned version for the user of the machine that builds.
//
// Change a version in a commit of its own, with the SHA-256 of the new file.
//
// Node's modules and after-pack-common.js alone: Axiboard Remote's build has none of this repository's packages.
import { execFile } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { setTimeout as pause } from 'node:timers/promises';
import { promisify } from 'node:util';
import common from './after-pack-common.js';

/**
 * @typedef {Record<string, string | undefined>} Env
 * @typedef {(file: string, args: string[], options: import('node:child_process').ExecFileOptions) => Promise<{ stdout: string, stderr: string }>} Run
 * @typedef {'signtool' | 'dlib' | 'dotnet' | 'sevenZip'} ToolName
 * @typedef {{ url: string, sha256: string, file: string }} Tool a download, and its program in it
 * @typedef {{
 *   env?: Env, run?: Run, fetchFile?: (url: string) => Promise<Buffer>, sleep?: (ms: number) => Promise<unknown>,
 *   log?: (line: string) => void, pins?: Record<ToolName, Tool>,
 * }} ToolDeps
 */

/** @type {Record<ToolName, Tool>} */
export const TOOLS = {
  signtool: {
    url: 'https://api.nuget.org/v3-flatcontainer/microsoft.windows.sdk.buildtools/10.0.26100.4188/microsoft.windows.sdk.buildtools.10.0.26100.4188.nupkg',
    sha256: '180deb372659029864c10a0c04787833234d64aacd1d2c0661d2c00295d8e022',
    file: 'bin/10.0.26100.0/x64/signtool.exe',
  },
  dlib: {
    url: 'https://api.nuget.org/v3-flatcontainer/microsoft.artifactsigning.client/1.0.151/microsoft.artifactsigning.client.1.0.151.nupkg',
    sha256: '35375a4bc4e1102da729fc3d8d9925f774c3baae6b8b7ff6398d948ca9ab0d8a',
    file: 'bin/x64/Azure.CodeSigning.Dlib.dll',
  },
  dotnet: {
    url: 'https://builds.dotnet.microsoft.com/dotnet/Runtime/10.0.16/dotnet-runtime-10.0.16-win-x64.zip',
    sha256: 'd1259eddbd6dcbceee3ec848373bbd22dffc49961807fea1912e2da29ce61e74',
    file: 'dotnet.exe',
  },
  sevenZip: {
    url: 'https://github.com/ip7z/7zip/releases/download/26.06/7z2606-x64.msi',
    sha256: '6dc822569e777d9a3ecd5ffcbc22b55600af87e6c5d9810a64e8566cf5a4af9f',
    file: '7z.exe',
  },
};

const runFile = promisify(execFile);

/**
 * Runs a program, with no shell, and gives what it wrote.
 * @type {Run}
 */
export const runProgram = (file, args, options) => runFile(file, args, { ...options, encoding: 'utf8' });

/**
 * Runs `task` again when it fails, after a wait, three times in all: a download or a service that fails once may answer
 * the next time. Every error is tried again: what SignTool and the service say is not read.
 * @template T
 * @param {() => Promise<T>} task
 * @param {{ waits?: number[], sleep?: (ms: number) => Promise<unknown>, log?: (line: string) => void }} [options]
 * @returns {Promise<T>}
 */
export async function retry(task, { waits = [15_000, 45_000], sleep = pause, log = console.warn } = {}) {
  for (const wait of waits) {
    try {
      return await task();
    } catch (error) {
      log(`  \u2022 failed, another attempt in ${wait / 1000} s: ${String(common.messageOf(error))}`);
      await sleep(wait);
    }
  }
  return task();
}

/** @returns {Required<ToolDeps>} */
const toolDefaults = () => ({ env: process.env, run: runProgram, fetchFile: common.download, sleep: pause, log: console.info, pins: TOOLS });

/** @type {string[]} */
const folders = [];

function removeFolders() {
  for (const folder of folders) rmSync(folder, { recursive: true, force: true });
}

/**
 * A folder for the downloads of this process, removed when it ends.
 * @param {Env} env
 */
function newFolder(env) {
  const folder = mkdtempSync(path.join(env.RUNNER_TEMP || tmpdir(), 'axiboard-signing-'));
  if (folders.push(folder) === 1) process.once('exit', removeFolders);
  return folder;
}

/**
 * @param {string} archive a zip (a nupkg is one) or an msi
 * @param {string} dir
 * @param {Required<ToolDeps>} deps
 */
async function unpack(archive, dir, { env, run }) {
  if (!archive.endsWith('.msi')) {
    await run(common.tarCommand(), ['-xf', archive, '-C', dir], {});
    return;
  }
  // An administrative install lays the files out and installs nothing. msiexec reads the quotes of its arguments itself.
  const msiexec = path.join(env.SystemRoot || 'C:\\Windows', 'System32', 'msiexec.exe');
  await run(msiexec, ['/a', `"${archive}"`, '/qn', `TARGETDIR="${dir}"`], { windowsVerbatimArguments: true });
}

/**
 * Downloads a pinned tool into `folder`, checks it and unpacks it.
 * @param {ToolName} name
 * @param {string} folder
 * @param {Required<ToolDeps>} deps
 * @returns {Promise<string>} the path of its program
 */
async function fetchTool(name, folder, deps) {
  const { url, sha256, file } = deps.pins[name];
  const content = await retry(() => deps.fetchFile(url), deps);
  if (createHash('sha256').update(content).digest('hex') !== sha256) throw new Error(`${name}: ${url} is not the pinned file: its SHA-256 differs`);
  const archive = path.join(folder, `${name}${path.extname(url)}`);
  writeFileSync(archive, content);
  const dir = path.join(folder, name);
  mkdirSync(dir);
  await unpack(archive, dir, deps);
  // 7-Zip's msi lays it out under the folder of programs, whatever that is called; the others have one place.
  const program = name === 'sevenZip' ? common.findFile(dir, file) : path.join(dir, ...file.split('/'));
  if (!program || !existsSync(program)) throw new Error(`${name}: ${url} holds no ${file}`);
  return program;
}

/**
 * SignTool, the dlib of Artifact Signing and the folder of the .NET that runs it.
 * @param {ToolDeps} [deps]
 * @returns {Promise<{ signtool: string, dlib: string, dotnet: string }>}
 */
export async function signingTools(deps = {}) {
  const given = { ...toolDefaults(), ...deps };
  const folder = newFolder(given.env);
  const signtool = await fetchTool('signtool', folder, given);
  const dlib = await fetchTool('dlib', folder, given);
  const dotnet = path.dirname(await fetchTool('dotnet', folder, given));
  return { signtool, dlib, dotnet };
}

/**
 * The path of a 7z.exe, which reads what an NSIS installer holds (electron-builder's 7za does not).
 * @param {ToolDeps} [deps]
 * @returns {Promise<string>}
 */
export async function sevenZip(deps = {}) {
  const given = { ...toolDefaults(), ...deps };
  return fetchTool('sevenZip', newFolder(given.env), given);
}
