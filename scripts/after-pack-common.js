// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// @ts-check
// after-pack-common.js — what after-pack-herdr.js, after-pack-gh.js and after-pack-glab.js share: where the packed app keeps its
// resources, how electron-builder numbers its archs, how two versions compare and how a file is downloaded.

const fs = require('fs');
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

module.exports = { ARCH_NAMES, resourcesDir, isNewerVersion, download, tarCommand, findFile };
