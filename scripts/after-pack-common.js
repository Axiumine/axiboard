// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// @ts-check
// after-pack-common.js — what after-pack-herdr.js, after-pack-gh.js and after-pack-glab.js share: where the packed app keeps its
// resources, how electron-builder numbers its archs, how two versions compare, how a file is downloaded, where the downloads are kept, how a checksum is read, how the latest version is asked, where a program is put in the app and how a release archive is checked and kept.

const crypto = require('crypto');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { execFileSync } = require('child_process');

/**
 * What electron-builder passes to an afterPack hook (only what the steps read).
 * @typedef {{ electronPlatformName: string, arch: number | string, appOutDir: string, packager: { appInfo: { productFilename: string } } }} PackContext
 */

// electron-builder's Arch enum (builder-util), by number.
/** @type {Record<string, string>} */
const ARCH_NAMES = { 0: 'ia32', 1: 'x64', 2: 'armv7l', 3: 'arm64', 4: 'universal' };

/**
 * Where the packed app keeps its resources (process.resourcesPath once it runs).
 * @param {{ platform: string, appOutDir: string, productFilename: string }} where
 * @returns {string}
 */
function resourcesDir({ platform, appOutDir, productFilename }) {
  return platform === 'darwin'
    ? path.join(appOutDir, `${productFilename}.app`, 'Contents', 'Resources')
    : path.join(appOutDir, 'resources');
}

/**
 * Copy a program into the `bin` folder of the packed app, executable by all and writable by its owner.
 * @param {PackContext} context
 * @param {string} exe The file name of the program in the app.
 * @param {string} source The program to copy.
 * @returns {{ dir: string, dest: string }} the `bin` folder of the app and the program's path in it
 */
function placeProgram(context, exe, source) {
  // nosemgrep: ajinabraham.njsscan.traversal.resolve_path_traversal.join_resolve_path_traversal -- the build's own folders and a fixed target table: no user input
  const platform = context.electronPlatformName;
  // nosemgrep: ajinabraham.njsscan.traversal.resolve_path_traversal.join_resolve_path_traversal -- the build's own folders and a fixed target table: no user input
  const dir = path.join(resourcesDir({ platform, appOutDir: context.appOutDir, productFilename: context.packager.appInfo.productFilename }), 'bin');
  const dest = path.join(dir, exe);
  fs.mkdirSync(dir, { recursive: true });
  fs.copyFileSync(source, dest);
  // eslint-disable-next-line sonarjs/file-permissions -- the program must be executable by all and writable by its owner, as the release's own is
  fs.chmodSync(dest, 0o755);
  return { dir, dest };
}

/**
 * True when version `a` ('2.106.0') is newer than `b`.
 * @param {string} a
 * @param {string} b
 * @returns {boolean}
 */
function isNewerVersion(a, b) {
  const pa = String(a).split('.').map(Number);
  const pb = String(b).split('.').map(Number);
  for (let i = 0; i < 3; i++) {
    if ((pa[i] || 0) !== (pb[i] || 0)) return (pa[i] || 0) > (pb[i] || 0);
  }
  return false;
}

/**
 * @param {string} url
 * @returns {Promise<Buffer>}
 */
async function download(url) {
  const res = await fetch(url);
  if (!res.ok) throw new Error(`${url}: HTTP ${res.status}`);
  return Buffer.from(await res.arrayBuffer());
}

/**
 * The tar that opens a release archive: bsdtar on a Mac and on Windows (zip too), GNU tar on Linux (tar.gz).
 * @returns {string}
 */
function tarCommand() {
  if (process.platform === 'win32') return path.join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'tar.exe');
  return 'tar';
}

/**
 * The first file called `name` in a folder called `inside` (or anywhere when `inside` is null) under `dir`.
 * @param {string} dir
 * @param {string} name
 * @param {string | null} [inside]
 * @returns {string | null}
 */
function findFile(dir, name, inside = null) {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      const found = findFile(full, name, inside);
      if (found) return found;
    } else if (entry.name === name && (inside === null || path.basename(dir) === inside)) {
      return full;
    }
  }
  return null;
}

/**
 * Check a release archive against its checksum, unpack it and keep the program (the `exe` found in a bin folder of it)
 * and the licence of the tool in `dir`, which is the tool's cache folder for this build.
 * @param {{ tool: string, version: string, target: { name: string, exe: string }, asset: string, archive: Buffer, want: string, dir: string, noLicense: string }} release
 *   `noLicense` is the text written as the licence when the archive has none.
 * @returns {{ bin: string, license: string }}
 */
function keepRelease({ tool, version, target, asset, archive, want, dir, noLicense }) {
  const sha = crypto.createHash('sha256').update(archive).digest('hex');
  if (sha !== want) throw new Error(`${tool} ${version} ${target.name}: checksum mismatch`);
  const out = path.join(dir, target.exe);
  const license = path.join(dir, 'LICENSE');
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), `${tool}-`));
  try {
    const file = path.join(tmp, asset);
    fs.writeFileSync(file, archive);
    const unpacked = path.join(tmp, 'x');
    fs.mkdirSync(unpacked);
    execFileSync(tarCommand(), ['-xf', file, '-C', unpacked]);
    const bin = findFile(unpacked, target.exe, 'bin');
    if (!bin) throw new Error(`${tool} ${version} ${target.name}: the archive has no bin/${target.exe}`);
    const licenseFile = findFile(unpacked, 'LICENSE');
    fs.mkdirSync(dir, { recursive: true });
    fs.copyFileSync(bin, `${out}.tmp`);
    // eslint-disable-next-line sonarjs/file-permissions -- the program must be executable by all and writable by its owner, as the release's own is
    fs.chmodSync(`${out}.tmp`, 0o755);
    fs.renameSync(`${out}.tmp`, out);
    if (licenseFile) fs.copyFileSync(licenseFile, license);
    else fs.writeFileSync(license, noLicense);
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
  return { bin: out, license };
}

/**
 * The cache of the builds of a tool that were downloaded: where the system keeps caches, in a folder of the tool's.
 * @param {string} tool
 * @param {string | undefined} given What the tool's own variable (GH_CACHE, GLAB_CACHE) says, when set.
 * @returns {string}
 */
function cacheRootOf(tool, given) {
  if (given) return given;
  if (process.platform === 'darwin') return path.join(os.homedir(), 'Library', 'Caches', 'axiboard', tool);
  if (process.platform === 'win32') return path.join(process.env.LOCALAPPDATA || path.join(os.homedir(), 'AppData', 'Local'), 'axiboard', tool);
  return path.join(process.env.XDG_CACHE_HOME || path.join(os.homedir(), '.cache'), 'axiboard', tool);
}

/**
 * The SHA-256 the checksums file gives `asset`, or null.
 * @param {string | Buffer} text
 * @param {string} asset
 * @returns {string | null}
 */
function checksumFor(text, asset) {
  for (const line of String(text).split('\n')) {
    const m = /^([0-9a-f]{64})\s+\*?(\S+)\s*$/i.exec(line.trim());
    if (m && m[2] === asset) return String(m[1]).toLowerCase();
  }
  return null;
}

/**
 * The version a release API names as its latest (a tag like v1.2.3), or null when it cannot be read: it never stops a build.
 * @param {string} url
 * @param {Record<string, string>} headers
 * @returns {Promise<string | null>}
 */
async function latestVersionAt(url, headers) {
  try {
    const res = await fetch(url, { headers, signal: AbortSignal.timeout(10000) });
    if (!res.ok) return null;
    /** @type {{ tag_name?: unknown }} */
    const { tag_name: tag } = await res.json();
    const version = typeof tag === 'string' ? tag.replace(/^v/, '') : '';
    return /^\d+\.\d+\.\d+$/.test(version) ? version : null;
  } catch {
    return null;
  }
}

/**
 * What `err.message` reads, of anything that was thrown.
 * @param {unknown} err
 * @returns {unknown}
 */
function messageOf(err) {
  return Reflect.get(Object(err), 'message');
}

module.exports = { ARCH_NAMES, resourcesDir, placeProgram, keepRelease, isNewerVersion, download, tarCommand, findFile, cacheRootOf, checksumFor, latestVersionAt, messageOf };
