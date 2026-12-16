// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// @ts-check
// after-pack-common.js — what after-pack-herdr.js and after-pack-gh.js share: where the packed app keeps its
// resources, how electron-builder numbers its archs, how two versions compare and how a file is downloaded.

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

module.exports = { ARCH_NAMES, resourcesDir, isNewerVersion, download };
