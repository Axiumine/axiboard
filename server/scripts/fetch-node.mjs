#!/usr/bin/env node
// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The Node that Axiboard Server runs on: the version and the SHA-256 of server/node-version.json, the only place that
// names them. It is downloaded once, checked, and kept in a cache, as the rest of the repository is on another Node.
// The hooks (scripts/check-server.ts), CI and the packages use it.
//
//   node server/scripts/fetch-node.mjs [x64|arm64]   prints the folder of that Node (its bin/node), this computer's
//                                                    architecture when none is given
//
// The cache is AXIBOARD_NODE_CACHE, or else axiboard/node in XDG_CACHE_HOME or in ~/.cache.
// Exit status: 0 done, 1 when it cannot be had.
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';

/** @typedef {{ version: string, sha256: Record<string, string> }} Pin */
/** @typedef {(url: string) => Promise<{ ok: boolean, status: number, arrayBuffer: () => Promise<ArrayBuffer> }>} Get */

/** @type {Pin} */
export const PIN = JSON.parse(readFileSync(new URL('../node-version.json', import.meta.url), 'utf8'));

/** @param {NodeJS.ProcessEnv} env */
export function cacheDir(env) {
  return env.AXIBOARD_NODE_CACHE || join(env.XDG_CACHE_HOME || join(homedir(), '.cache'), 'axiboard', 'node');
}

/**
 * The archive of `url`, refused when its SHA-256 is not `sha`.
 * @param {string} url
 * @param {string} sha
 * @param {Get} get
 */
async function download(url, sha, get) {
  const answer = await get(url);
  if (!answer.ok) throw new Error(`${url} answered ${answer.status}`);
  const bytes = Buffer.from(await answer.arrayBuffer());
  const found = createHash('sha256').update(bytes).digest('hex');
  if (found !== sha) throw new Error(`${url} is not the pinned file: its SHA-256 is ${found}`);
  return bytes;
}

/**
 * Unpacks the archive beside its place, then moves it there in one step: a download cut short leaves nothing that looks
 * whole. Another process that got there first is left as it is.
 * @param {Buffer} bytes
 * @param {string} cache
 * @param {string} name
 */
function unpack(bytes, cache, name) {
  const scratch = mkdtempSync(join(cache, '.unpack-'));
  try {
    const archive = join(scratch, 'node.tar.gz');
    writeFileSync(archive, bytes);
    // eslint-disable-next-line sonarjs/no-os-command-from-path -- tar from the PATH: every Linux has it
    execFileSync('tar', ['-xzf', archive, '-C', scratch]);
    renameSync(join(scratch, name), join(cache, name));
  } catch (error) {
    if (!existsSync(join(cache, name, 'bin', 'node'))) throw error;
  } finally {
    rmSync(scratch, { recursive: true, force: true });
  }
}

/**
 * The folder of the pinned Node for `arch`, downloaded when the cache does not have it.
 * @param {{ cache: string, arch?: string, pin?: Pin, get?: Get }} asked
 */
export async function fetchNode({ cache, arch = process.arch, pin = PIN, get = fetch }) {
  const platform = `linux-${arch}`;
  const sha = pin.sha256[platform];
  if (!sha) throw new Error(`server/node-version.json pins no Node for ${platform}`);
  const name = `node-v${pin.version}-${platform}`;
  const folder = join(cache, name);
  if (existsSync(join(folder, 'bin', 'node'))) return folder;
  mkdirSync(cache, { recursive: true });
  unpack(await download(`https://nodejs.org/dist/v${pin.version}/${name}.tar.gz`, sha, get), cache, name);
  return folder;
}

/**
 * Prints the folder, or what stopped it. Answers the exit status.
 * @param {string[]} argv
 * @param {{ env?: NodeJS.ProcessEnv, get?: Get, out?: (line: string) => void, err?: (line: string) => void }} [given]
 */
export async function main(argv, given = {}) {
  const { env = process.env, get = fetch, out = console.log, err = console.error } = given;
  const [arch] = argv;
  try {
    out(await fetchNode({ cache: cacheDir(env), arch, get }));
    return 0;
  } catch (error) {
    err(`fetch-node: ${error instanceof Error ? error.message : String(error)}`);
    return 1;
  }
}

// Run, not imported.
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  process.exitCode = await main(process.argv.slice(2));
}
