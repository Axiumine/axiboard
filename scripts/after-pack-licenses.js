// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// @ts-check
// after-pack-licenses.js — puts the licences of what the app ships in
// resources/licenses, and stops the build when one is missing (run by
// scripts/after-pack.js after herdr-core and gh are in the app, and before
// the app is signed):
//
//   LICENSE.txt                      the product's licence (the repository's LICENSE)
//   THIRD-PARTY-NOTICES.txt          the packages and the copied work in the
//                                    app (third-party-notices.js)
//   herdr-core/                      put there by after-pack-herdr.js
//   electron/LICENSE                 on a Mac only: electron-builder removes
//   electron/LICENSES.chromium.html  them from the app (FFmpeg's notices are in
//                                    the second). On Windows and Linux they
//                                    stay beside the program, as
//                                    LICENSE.electron.txt and
//                                    LICENSES.chromium.html.
//
// gh's licence is bin/gh.LICENSE (after-pack-gh.js), glab's bin/glab.LICENSE (after-pack-glab.js), git-mq's
// bin/git-mq.LICENSE (after-pack-git-mq.js; its crates are in the notices). license-documents.js shows all of them in the app.

const fs = require('fs');
const os = require('os');
const path = require('path');
const { execFileSync } = require('child_process');
const { setTimeout: sleep } = require('timers/promises');
// after-pack-herdr.js adds these with Object.assign, which TypeScript does not follow: say what they are.
/** @type {{ ARCH_NAMES: Record<string, string>, resourcesDir: (where: { platform: string, appOutDir: string, productFilename: string }) => string }} */
const { ARCH_NAMES, resourcesDir } = require(path.join(__dirname, 'after-pack-herdr'));
const { OUTPUTS } = require('./third-party-notices');

/**
 * A part of an asar archive's header: a folder (`files`) or a file.
 * @typedef {{ files?: Record<string, AsarNode>, unpacked?: boolean, offset?: string | number, size?: number }} AsarNode
 */

/**
 * What the archive wait can be told, in milliseconds (replaced in tests).
 * @typedef {{ limit?: number, now?: () => number, pause?: (ms: number) => Promise<unknown> }} ArchiveWait
 */

/**
 * What electron-builder passes to an afterPack hook (only what this file reads).
 * @typedef {{ electronPlatformName: string, arch: number | string, appOutDir: string, packager: { appInfo: { productFilename: string } } }} PackContext
 */

/**
 * Where the data of a part of an archive's header ends. Unpacked files and links have none in the archive.
 * @param {AsarNode} node
 * @returns {number}
 */
function endOfData(node) {
  if (node.files) return Object.values(node.files).reduce((end, child) => Math.max(end, endOfData(child)), 0);
  const end = node.unpacked || 'link' in node ? 0 : Number(node.offset) + Number(node.size);
  return end > 0 ? end : 0; // not a number in a damaged header: reading that file says so
}

/**
 * Is an archive at least as long as its header says? Throws when the whole header is there and cannot be read.
 * @param {string} archive
 * @returns {boolean}
 */
function isComplete(archive) {
  const asar = require('@electron/asar');
  asar.uncache(archive); // it keeps the headers it has read
  const start = Buffer.alloc(8);
  /** @type {number} */
  let size;
  const fd = fs.openSync(archive, 'r');
  try {
    ({ size } = fs.fstatSync(fd));
    fs.readSync(fd, start, 0, start.length, 0);
  } finally {
    fs.closeSync(fd);
  }
  if (size < start.length) return false;
  // It starts with a 4 and the length of the rest of the header. Without the 4 it is damaged, and the library says how.
  const headerEnd = start.readUInt32LE(0) === 4 ? start.length + start.readUInt32LE(4) : 0;
  if (size < headerEnd) return false;
  return size >= headerEnd + endOfData(asar.getRawHeader(archive).header);
}

/**
 * Wait until an archive is complete. @electron/asar says it is done before its
 * last data is in the file, and then reads what is missing as NUL bytes. Its
 * times are in milliseconds, and are replaced in tests.
 * @param {string} archive
 * @param {ArchiveWait} [options]
 * @returns {Promise<void>}
 */
async function waitUntilComplete(archive, { limit = 30_000, now = () => performance.now(), pause = sleep } = {}) {
  const deadline = now() + limit;
  while (!isComplete(archive)) {
    if (now() >= deadline) throw new Error(`${archive} is still not complete after ${limit / 1000} seconds`);
    await pause(20);
  }
}

/**
 * The packages inside a packed app, as name@version, once its archive is
 * complete. Not by their place: electron-builder does not always put them
 * where npm does.
 * @param {string} archive
 * @param {ArchiveWait} [wait]
 * @returns {Promise<string[]>}
 */
async function packedPackages(archive, wait) {
  const asar = require('@electron/asar');
  await waitUntilComplete(archive, wait);
  /** @type {string[]} */
  const found = [];
  // The library types ask for a second argument (its options), which it does not need.
  for (const entry of asar.listPackage(archive, { isPack: false })) {
    // The pattern's one group, the package's folder, is there whenever the entry matches.
    // eslint-disable-next-line security/detect-unsafe-regex -- linear: anchored, ".*" steps back to the last "/node_modules/", and what follows cannot cross a "/"
    const folder = /^\/(node_modules\/(?:.*\/node_modules\/)?(?:@[^/]+\/)?[^/]+)\/package\.json$/.exec(entry.split(path.sep).join('/'))?.[1];
    if (folder === undefined) continue;
    /** @type {{ name: string, version: string }} */
    const manifest = JSON.parse(asar.extractFile(archive, path.join(...folder.split('/'), 'package.json')).toString('utf8'));
    found.push(`${manifest.name}@${manifest.version}`);
  }
  return [...new Set(found)];
}

/**
 * The licences of the Electron the app is made from: the installed one for an
 * app of this computer's system and arch, and that arch's download for another.
 * @param {{ platform: string, arch: string }} target
 * @param {{ download?: (options: Parameters<typeof import('@electron/get').downloadArtifact>[0]) => Promise<string> }} [options]
 * @returns {Promise<{ license: Buffer, chromium: Buffer }>}
 */
async function fetchElectronLicenses({ platform, arch }, { download = (options) => require('@electron/get').downloadArtifact(options) } = {}) {
  const { version } = require('electron/package.json');
  /** @param {string} dir */
  const read = (dir) => ({ license: fs.readFileSync(path.join(dir, 'LICENSE')), chromium: fs.readFileSync(path.join(dir, 'LICENSES.chromium.html')) });
  if (platform === process.platform && arch === process.arch) return read(path.join(path.dirname(require.resolve('electron/package.json')), 'dist'));
  const zip = await download({
    version,
    artifactName: 'electron',
    checksums: require('electron/checksums.json'),
    platform,
    arch,
  });
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'electron-licenses-'));
  try {
    // Only a Mac builds the Mac app, and its tar opens a zip.
    // eslint-disable-next-line sonarjs/no-os-command-from-path -- tar is the system's, on the Mac that builds
    execFileSync('tar', ['-xf', zip, '-C', tmp, 'LICENSE', 'LICENSES.chromium.html']);
    return read(tmp);
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
}

/**
 * Stops the build when the notices were not made, or do not cover a package the app holds.
 * @param {(name: string) => string} generated the path of a file npm run bundle makes for the licences
 * @param {string} archive
 * @param {ArchiveWait | undefined} wait
 * @returns {Promise<void>}
 */
async function checkNoticesCover(generated, archive, wait) {
  for (const name of [OUTPUTS.notices, OUTPUTS.packages]) {
    // nosemgrep: ajinabraham.njsscan.traversal.resolve_path_traversal.join_resolve_path_traversal -- paths of the build itself (electron-builder's context, constants), no user input
    if (!fs.existsSync(generated(name))) throw new Error(`build/licenses/${name} is missing: npm run bundle makes it`);
  }
  /** @type {Set<string>} */
  const covered = new Set(JSON.parse(fs.readFileSync(generated(OUTPUTS.packages), 'utf8')));
  const uncovered = (await packedPackages(archive, wait)).filter((p) => !covered.has(p));
  if (uncovered.length) {
    throw new Error(`The app has packages that its third-party notices do not cover (run npm run bundle again):\n  ${uncovered.join('\n  ')}`);
  }
}

/**
 * Electron's licences: a Mac app is given them; elsewhere they are beside the program already, and must be there.
 * @param {PackContext} context
 * @param {string} licenses the app's folder of licences
 * @param {typeof fetchElectronLicenses} fetchElectron
 * @returns {Promise<string[]>} the files that must be there
 */
async function electronLicenses(context, licenses, fetchElectron) {
  const { electronPlatformName: platform, appOutDir } = context;
  if (platform !== 'darwin') return [path.join(appOutDir, 'LICENSE.electron.txt'), path.join(appOutDir, 'LICENSES.chromium.html')];
  const { license, chromium } = await fetchElectron({ platform, arch: ARCH_NAMES[context.arch] || String(context.arch) });
  fs.mkdirSync(path.join(licenses, 'electron'), { recursive: true });
  fs.writeFileSync(path.join(licenses, 'electron', 'LICENSE'), license);
  fs.writeFileSync(path.join(licenses, 'electron', 'LICENSES.chromium.html'), chromium);
  return [];
}

/**
 * The licences that must be there for the programs the app carries.
 * @param {string} resources
 * @param {string} platform
 * @returns {string[]}
 */
function carriedLicenses(resources, platform) {
  const bin = path.join(resources, 'bin');
  /** @param {string} name */
  const carries = (name) => fs.existsSync(path.join(bin, platform === 'win32' ? `${name}.exe` : name));
  /** @type {string[]} */
  const needed = [];
  if (carries('gh')) needed.push(path.join(bin, 'gh.LICENSE'));
  if (carries('glab')) needed.push(path.join(bin, 'glab.LICENSE'));
  if (fs.existsSync(path.join(bin, 'git-mq'))) needed.push(path.join(bin, 'git-mq.LICENSE'));
  if (carries('herdr-core')) needed.push(path.join(resources, 'licenses', 'herdr-core', 'LICENSE'), path.join(resources, 'licenses', 'herdr-core', 'THIRD-PARTY-NOTICES'));
  return needed;
}

/**
 * Put the licences in the packed app; the options are replaced in tests.
 * @param {PackContext} context
 * @param {{ appDir?: string, fetchElectronLicenses?: typeof fetchElectronLicenses, archiveWait?: ArchiveWait, log?: (line: string) => void }} [options]
 * @returns {Promise<string>} the folder the licences went to
 */
async function afterPack(context, { appDir = path.join(__dirname, '..'), fetchElectronLicenses: fetchElectron = fetchElectronLicenses, archiveWait, log = console.log } = {}) {
  const platform = context.electronPlatformName;
  const { appOutDir } = context;
  // nosemgrep: ajinabraham.njsscan.traversal.resolve_path_traversal.join_resolve_path_traversal -- paths of the build itself (electron-builder's context, constants), no user input
  const resources = resourcesDir({ platform, appOutDir, productFilename: context.packager.appInfo.productFilename });
  const licenses = path.join(resources, 'licenses');

  /** @param {string} name */
  const generated = (name) => path.join(appDir, 'build', 'licenses', name);
  await checkNoticesCover(generated, path.join(resources, 'app.asar'), archiveWait);

  fs.mkdirSync(licenses, { recursive: true });
  // A Windows checkout may have CRLF line ends: every app gets the file as it is in the repository.
  const license = fs.readFileSync(path.join(appDir, 'LICENSE'), 'utf8').replace(/\r\n/g, '\n');
  fs.writeFileSync(path.join(licenses, 'LICENSE.txt'), license);
  fs.copyFileSync(generated(OUTPUTS.notices), path.join(licenses, OUTPUTS.notices));

  const needed = [...(await electronLicenses(context, licenses, fetchElectron)), ...carriedLicenses(resources, platform)];
  const missing = needed.filter((file) => !fs.existsSync(file)).map((file) => path.relative(appOutDir, file).split(path.sep).join('/'));
  if (missing.length) throw new Error(`The app lacks the licences of what it carries:\n  ${missing.join('\n  ')}`);

  log(`  • licences in ${path.relative(appOutDir, licenses)}`);
  return licenses;
}

module.exports = afterPack;
module.exports.default = afterPack;
Object.assign(module.exports, { afterPack, packedPackages, fetchElectronLicenses });
