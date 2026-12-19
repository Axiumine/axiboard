// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// @ts-check
// after-pack-common.js — what after-pack-herdr.js, after-pack-gh.js and after-pack-glab.js share: where the packed app keeps its
// resources, how electron-builder numbers its archs, how two versions compare, how a file is downloaded, where the downloads are kept, how a checksum is read and how the latest version is asked.

const fs = require('fs');
const os = require('os');
const path = require('path');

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
    const { tag_name: tag } = await res.json();
    const version = typeof tag === 'string' ? tag.replace(/^v/, '') : '';
    return /^\d+\.\d+\.\d+$/.test(version) ? version : null;
  } catch {
    return null;
  }
}

module.exports = { ARCH_NAMES, resourcesDir, isNewerVersion, download, tarCommand, findFile, cacheRootOf, checksumFor, latestVersionAt };
