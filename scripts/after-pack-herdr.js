// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// @ts-check
// after-pack-herdr.js — puts herdr-core in the app, as resources/bin/herdr-core
// (herdr-core.exe on Windows, with the ConPTY it ships beside it in
// resources/bin/conpty), where hc-engine.js finds it, and its licence and the
// notices of what it includes in resources/licenses/herdr-core (run by
// scripts/after-pack.js, electron-builder's afterPack hook). Sessions run in
// herdr-core so they keep running when the app quits; an app without it runs
// them inside itself, and a new version installed over one with it does not
// find the sessions it left running. So every build carries it: npm run
// build:*, the Release workflow and axiboard alike.
//
// The pinned version comes from releases.herdr.dev, checked against the
// SHA-256 in its manifest, and is kept in a cache so builds do not download it
// again. macOS, Linux and Windows on x64: herdr-core has no build for Windows
// on Arm, whose app runs its sessions inside itself.
//
// A build that cannot get it stops, rather than ship an app that loses its
// sessions. AXIBOARD_SKIP_HC=1 builds without it, on purpose.
//
// Each build also asks releases.herdr.dev for its latest herdr-core and says
// so when it is newer than HC_VERSION (a warning in GitHub Actions): then
// update HC_VERSION (AGENTS.md, "Rules"). A herdr-core installed on the
// computer still comes before the one in the app (hc-engine.js locateHc).

const crypto = require('crypto');
const fs = require('fs');
const os = require('os');
const path = require('path');
const zlib = require('zlib');
const { execFileSync } = require('child_process');

/**
 * The files of one herdr-core build, as paths: the program, its licence, the
 * notices of what it includes, and what goes beside the program (`support`,
 * in the same folders relative to it: Windows' ConPTY).
 * @typedef {{ bin: string, license: string, notices: string, support?: string[] }} HerdrFiles
 */

/**
 * How a build of herdr-core is packed: the archive, the program's name, and
 * the files it needs beside it, relative to it. The Windows build carries its
 * own ConPTY (conpty\conpty.dll, conpty\x64\OpenConsole.exe), which herdr-core
 * loads from beside its program: Windows' own drops input that agents answer
 * with. Its notices are a folder of files.
 * @param {string} target
 * @returns {{ archive: 'zip' | 'tar.gz', program: string, support: string[] }}
 */
function releaseLayout(target) {
  return target.startsWith('windows-')
    ? { archive: 'zip', program: 'herdr-core.exe', support: ['conpty/conpty.dll', 'conpty/x64/OpenConsole.exe'] }
    : { archive: 'tar.gz', program: 'herdr-core', support: [] };
}

/**
 * What electron-builder passes to an afterPack hook (only what this file reads).
 * @typedef {{ electronPlatformName: string, arch: number | string, appOutDir: string, packager: { appInfo: { productFilename: string } } }} PackContext
 */

const HC_VERSION = '0.1.23';
const RELEASES = 'https://releases.herdr.dev';
// electron-builder's Arch enum (builder-util), by number.
/** @type {Record<string, string>} */
const ARCH_NAMES = { 0: 'ia32', 1: 'x64', 2: 'armv7l', 3: 'arm64', 4: 'universal' };

/**
 * The herdr-core build for an Electron platform and arch ('macos-aarch64'), or null when there is none to ship.
 * @param {string} platform
 * @param {string} arch
 * @returns {string | null}
 */
function herdrTarget(platform, arch) {
  const system = /** @type {Record<string, string>} */ ({ darwin: 'macos', linux: 'linux', win32: 'windows' })[platform];
  const cpu = /** @type {Record<string, string>} */ ({ arm64: 'aarch64', x64: 'x86_64' })[arch];
  // herdr-core is built for Windows on x64 only.
  if (system === 'windows' && cpu !== 'x86_64') return null;
  return system && cpu ? `${system}-${cpu}` : null;
}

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
 * The cache of downloaded builds; on a Mac the one axiboard's fetch-hc.sh fills too.
 * @returns {string}
 */
function cacheRoot() {
  if (process.env.HC_CACHE) return process.env.HC_CACHE;
  if (process.platform === 'darwin') return path.join(os.homedir(), 'Library', 'Caches', 'axiboard', 'hc');
  if (process.platform === 'win32' && process.env.LOCALAPPDATA) return path.join(process.env.LOCALAPPDATA, 'axiboard', 'Cache', 'hc');
  return path.join(process.env.XDG_CACHE_HOME || path.join(os.homedir(), '.cache'), 'axiboard', 'hc');
}

/**
 * True when version `a` ('0.1.22') is newer than `b`.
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
 * The latest herdr-core on releases.herdr.dev, or null when it cannot be read: it never stops a build.
 * @returns {Promise<string | null>}
 */
async function latestHerdrCore() {
  try {
    const res = await fetch(`${RELEASES}/core/latest.json`, { signal: AbortSignal.timeout(10000) });
    if (!res.ok) return null;
    const { version } = await res.json();
    return typeof version === 'string' && /^\d+\.\d+\.\d+$/.test(version) ? version : null;
  } catch {
    return null;
  }
}

// Asked once per build, not once per packed arch.
/** @type {Promise<string | null> | null} */
let latestAsked = null;

/**
 * @param {string} url
 * @returns {Promise<Buffer>}
 */
async function download(url) {
  const res = await fetch(url);
  if (!res.ok) throw new Error(`${url}: HTTP ${res.status}`);
  return Buffer.from(await res.arrayBuffer());
}

const damagedZip = () => new Error('the zip archive is damaged');

/**
 * Where the end-of-central-directory record of a zip archive starts.
 * @param {Buffer} archive
 * @returns {number}
 */
function findZipEnd(archive) {
  let end = archive.length - 22;
  while (end >= 0 && archive.readUInt32LE(end) !== 0x06054b50) end -= 1;
  if (end < 0) throw new Error('not a zip archive');
  return end;
}

/**
 * The central-directory entry at `at`, and where the next one starts.
 * @param {Buffer} archive
 * @param {number} at
 */
function readZipEntry(archive, at) {
  if (at + 46 > archive.length || archive.readUInt32LE(at) !== 0x02014b50) throw damagedZip();
  const nameLength = archive.readUInt16LE(at + 28);
  return {
    method: archive.readUInt16LE(at + 10),
    packedSize: archive.readUInt32LE(at + 20),
    size: archive.readUInt32LE(at + 24),
    local: archive.readUInt32LE(at + 42),
    name: archive.toString('utf8', at + 46, at + 46 + nameLength),
    next: at + 46 + nameLength + archive.readUInt16LE(at + 30) + archive.readUInt16LE(at + 32),
  };
}

/**
 * The bytes of a stored or deflated entry; any other method stops it.
 * @param {Buffer} packed
 * @param {number} method
 * @param {string} name
 * @returns {Buffer}
 */
function unpackZipEntry(packed, method, name) {
  if (method === 0) return packed;
  if (method === 8) return zlib.inflateRawSync(packed);
  throw new Error(`the zip archive packs ${name} in a way this script does not read (method ${method})`);
}

/**
 * The file an entry holds, checked against its local header and its size.
 * @param {Buffer} archive
 * @param {{ method: number, packedSize: number, size: number, local: number, name: string }} entry
 * @returns {Buffer}
 */
function zipEntryBytes(archive, { method, packedSize, size, local, name }) {
  if (local + 30 > archive.length || archive.readUInt32LE(local) !== 0x04034b50) throw damagedZip();
  const start = local + 30 + archive.readUInt16LE(local + 26) + archive.readUInt16LE(local + 28);
  const packed = archive.subarray(start, start + packedSize);
  if (packed.length !== packedSize) throw damagedZip();
  const bytes = unpackZipEntry(packed, method, name);
  if (bytes.length !== size) throw damagedZip();
  return bytes;
}

/**
 * Write the files of a zip archive into `dest`: stored or deflated entries,
 * as herdr-core's Windows build is packed. Node reads it, so any computer can
 * pack the Windows app. A name that would land outside `dest` stops it.
 * @param {Buffer} archive
 * @param {string} dest
 */
function unzipInto(archive, dest) {
  const end = findZipEnd(archive);
  const root = path.resolve(dest);
  let at = archive.readUInt32LE(end + 16);
  for (let left = archive.readUInt16LE(end + 10); left > 0; left -= 1) {
    const entry = readZipEntry(archive, at);
    at = entry.next;
    if (entry.name.endsWith('/')) continue;
    const file = path.resolve(root, ...entry.name.split('/'));
    if (!file.startsWith(root + path.sep)) throw new Error(`the zip archive names a file outside it: ${entry.name}`);
    const bytes = zipEntryBytes(archive, entry);
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, bytes);
  }
}

/**
 * A folder of notices as one text, as the app shows them: each file under its
 * name, herdr-core's own first.
 * @param {string} folder
 * @returns {string}
 */
function joinedNotices(folder) {
  const own = (/** @type {string} */ name) => Number(name.startsWith('herdr-core'));
  return fs.readdirSync(folder)
    .filter(name => fs.statSync(path.join(folder, name)).isFile())
    .sort((a, b) => own(b) - own(a) || a.localeCompare(b, 'en'))
    .map(name => `==> ${name} <==\n\n${fs.readFileSync(path.join(folder, name), 'utf8').trimEnd()}\n`)
    .join('\n');
}

/**
 * The herdr-core archive of `target`, downloaded and checked against the manifest's checksum.
 * @param {string} version
 * @param {string} target
 * @returns {Promise<Buffer>}
 */
async function downloadHerdrArchive(version, target) {
  const manifest = JSON.parse((await download(`${RELEASES}/core/${version}/manifest.json`)).toString('utf8'));
  const entry = manifest.targets && manifest.targets[target];
  if (!entry || !entry.url || !entry.sha256) throw new Error(`herdr-core ${version} has no ${target} build`);
  const archive = await download(entry.url);
  const sha = crypto.createHash('sha256').update(archive).digest('hex');
  if (sha !== entry.sha256) throw new Error(`herdr-core ${version} ${target}: checksum mismatch`);
  return archive;
}

/**
 * Unpack the archive into `tmp`. The Windows build's notices are a folder: the app shows one text.
 * @param {Buffer} archive
 * @param {string} kind the layout's archive kind ('zip' or a tarball)
 * @param {string} tmp
 */
function unpackHerdrArchive(archive, kind, tmp) {
  if (kind === 'zip') {
    unzipInto(archive, tmp);
  } else {
    fs.writeFileSync(path.join(tmp, 'hc.tar.gz'), archive);
    execFileSync('tar', ['-xzf', 'hc.tar.gz'], { cwd: tmp });
  }
  const notices = path.join(tmp, 'THIRD-PARTY-NOTICES');
  if (fs.existsSync(notices) && fs.statSync(notices).isDirectory()) {
    const text = joinedNotices(notices);
    fs.rmSync(notices, { recursive: true, force: true });
    fs.writeFileSync(notices, text);
  }
}

/**
 * Move every file the cache `dir` should hold from the unpacked `tmp` into it.
 * @param {{ files: string[], bin: string, tmp: string, dir: string, version: string, target: string }} where
 */
function installHerdrFiles({ files, bin, tmp, dir, version, target }) {
  const inArchive = (/** @type {string} */ file) => path.join(tmp, path.relative(dir, file));
  for (const file of files) {
    if (!fs.existsSync(inArchive(file))) throw new Error(`herdr-core ${version} ${target}: the archive has no ${path.relative(dir, file).split(path.sep).join('/')}`);
  }
  for (const file of files) {
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.copyFileSync(inArchive(file), `${file}.tmp`);
    fs.chmodSync(`${file}.tmp`, file === bin ? 0o755 : 0o644);
    fs.renameSync(`${file}.tmp`, file);
  }
}

/**
 * herdr-core for `target` from the cache, or downloaded and checked:
 * { bin, license, notices, support }. A cache with the program alone (older
 * builds and axiboard's fetch-hc.sh left it so) is downloaded again.
 * @param {string} target
 * @param {{ version?: string, cache?: string }} [options]
 * @returns {Promise<HerdrFiles>}
 */
async function fetchHerdrCore(target, { version = HC_VERSION, cache = cacheRoot() } = {}) {
  const layout = releaseLayout(target);
  const dir = path.join(cache, version, target);
  const support = layout.support.map(rel => path.join(dir, ...rel.split('/')));
  const fetched = { bin: path.join(dir, layout.program), license: path.join(dir, 'LICENSE'), notices: path.join(dir, 'THIRD-PARTY-NOTICES'), support };
  // The program goes in last: a cache that has it has the rest.
  const files = [fetched.license, fetched.notices, ...support, fetched.bin];
  if (files.every(file => fs.existsSync(file))) return fetched;
  const archive = await downloadHerdrArchive(version, target);
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'herdr-core-'));
  try {
    unpackHerdrArchive(archive, layout.archive, tmp);
    installHerdrFiles({ files, bin: fetched.bin, tmp, dir, version, target });
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
  return fetched;
}

/**
 * Copy the program, what it loads from beside it (Windows' ConPTY, in the same folders) and the licences into the app's resources.
 * @param {PackContext} context
 * @param {string} platform
 * @param {string} target
 * @param {HerdrFiles} fetched
 * @returns {string} the path of the program copied into the app
 */
function copyHerdrCoreInto(context, platform, target, fetched) {
  // nosemgrep: ajinabraham.njsscan.traversal.resolve_path_traversal.join_resolve_path_traversal -- the build's own output folder, from electron-builder's pack context: no user input
  const resources = resourcesDir({ platform, appOutDir: context.appOutDir, productFilename: context.packager.appInfo.productFilename });
  const dest = path.join(resources, 'bin', releaseLayout(target).program);
  const licenses = path.join(resources, 'licenses', 'herdr-core');
  fs.mkdirSync(path.dirname(dest), { recursive: true });
  fs.mkdirSync(licenses, { recursive: true });
  fs.copyFileSync(fetched.bin, dest);
  fs.chmodSync(dest, 0o755);
  for (const file of fetched.support || []) {
    const to = path.join(path.dirname(dest), path.relative(path.dirname(fetched.bin), file));
    fs.mkdirSync(path.dirname(to), { recursive: true });
    fs.copyFileSync(file, to);
  }
  fs.copyFileSync(fetched.license, path.join(licenses, 'LICENSE'));
  fs.copyFileSync(fetched.notices, path.join(licenses, 'THIRD-PARTY-NOTICES'));
  return dest;
}

/**
 * Say, as a warning in GitHub Actions, that a newer herdr-core is out.
 * @param {(() => Promise<string | null | undefined>) | undefined} latest
 * @param {NodeJS.ProcessEnv} env
 * @param {(line: string) => void} log
 */
async function warnWhenHerdrCoreIsOlder(latest, env, log) {
  const newest = await (latest ? latest() : (latestAsked ||= latestHerdrCore()));
  if (!newest || !isNewerVersion(newest, HC_VERSION)) return;
  const message = `herdr-core ${newest} is out, the app carries ${HC_VERSION}: update HC_VERSION in scripts/after-pack-herdr.js`;
  log(env.GITHUB_ACTIONS === 'true' ? `::warning::${message}` : `  • ${message}`);
}

/**
 * Copy herdr-core and its licences into the packed app; `fetchBinary` and `latest` are replaced in tests.
 * @param {PackContext} context
 * @param {{ fetchBinary?: (target: string) => Promise<HerdrFiles>, latest?: () => Promise<string | null | undefined>, env?: NodeJS.ProcessEnv, log?: (line: string) => void }} [options]
 * @returns {Promise<string | null>} the path of the herdr-core copied into the app, or null when none is shipped
 */
async function afterPack(context, { fetchBinary = fetchHerdrCore, latest, env = process.env, log = console.log } = {}) {
  const platform = context.electronPlatformName;
  const arch = ARCH_NAMES[context.arch] || String(context.arch);
  if (env.AXIBOARD_SKIP_HC === '1') {
    log(`  • herdr-core left out (AXIBOARD_SKIP_HC=1): sessions will run inside the app`);
    return null;
  }
  const target = herdrTarget(platform, arch);
  if (!target) {
    log(`  • herdr-core: none for ${platform}-${arch}; sessions run inside the app there`);
    return null;
  }
  let fetched;
  try {
    fetched = await fetchBinary(target);
  } catch (err) {
    throw new Error(`herdr-core ${HC_VERSION} for ${target} could not be fetched (${/** @type {Error} */ (err).message}). Without it the app loses its sessions on quit; set AXIBOARD_SKIP_HC=1 to build without it on purpose.`);
  }
  const dest = copyHerdrCoreInto(context, platform, target, fetched);
  log(`  • herdr-core ${HC_VERSION} (${target}) in ${path.relative(context.appOutDir, dest)}`);
  await warnWhenHerdrCoreIsOlder(latest, env, log);
  return dest;
}

module.exports = afterPack;
module.exports.default = afterPack;
Object.assign(module.exports, { ARCH_NAMES, afterPack, herdrTarget, releaseLayout, resourcesDir, fetchHerdrCore, unzipInto, isNewerVersion, latestHerdrCore, HC_VERSION });
