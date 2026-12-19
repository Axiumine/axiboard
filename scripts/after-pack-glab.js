// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// @ts-check
// after-pack-glab.js — puts the GitLab CLI in the app, as resources/bin/glab
// (glab.exe on Windows), with its licence next to it as glab.LICENSE. The
// GitLab tab runs glab (src/main/gitlab/glab.ts): a glab installed on the
// computer comes first, and this copy is what the tab uses when there is none,
// so the tab works on a computer without glab too.
//
// The pinned version comes from GitLab's release of gitlab-org/cli, checked
// against the SHA-256 in that release's checksums.txt, and is kept in a cache
// so builds do not download it again. Run by scripts/after-pack.js
// (package.json build.afterPack), for every build.
//
// A build that cannot get it stops, rather than ship an app whose GitLab tab
// needs a glab the computer may not have. AXIBOARD_SKIP_GLAB=1 builds without
// it, on purpose.
//
// Each build also asks GitLab for the latest glab and says so when it is newer
// than GLAB_VERSION (a warning in GitHub Actions): then update GLAB_VERSION, in
// a commit of its own (AGENTS.md, "Rules").

const crypto = require('crypto');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { execFileSync } = require('child_process');
const { ARCH_NAMES, resourcesDir, isNewerVersion, download, tarCommand, findFile } = require('./after-pack-common');

/**
 * A glab build for an Electron platform and arch.
 * @typedef {{ name: string, ext: string, exe: string }} GlabTarget
 */

/**
 * The glab files of one build, as paths.
 * @typedef {{ bin: string, license: string }} GlabFiles
 */

/** @typedef {import('./after-pack-common').PackContext} PackContext */

const GLAB_VERSION = '1.140.0';
const RELEASES = 'https://gitlab.com/gitlab-org/cli/-/releases';
const LATEST_API = 'https://gitlab.com/api/v4/projects/gitlab-org%2Fcli/releases/permalink/latest';

/**
 * The glab build for an Electron platform and arch, or null when there is none
 * to ship: { name: 'darwin_arm64', ext: 'tar.gz', exe: 'glab' }.
 * @param {string} platform
 * @param {string} arch
 * @returns {GlabTarget | null}
 */
function glabTarget(platform, arch) {
  const system = /** @type {Record<string, string>} */ ({ darwin: 'darwin', linux: 'linux', win32: 'windows' })[platform];
  const cpu = /** @type {Record<string, string>} */ ({ arm64: 'arm64', x64: 'amd64' })[arch];
  if (!system || !cpu) return null;
  return {
    name: `${system}_${cpu}`,
    ext: platform === 'win32' ? 'zip' : 'tar.gz',
    exe: platform === 'win32' ? 'glab.exe' : 'glab',
  };
}

/**
 * The release asset of a target: glab_1.140.0_darwin_arm64.tar.gz.
 * @param {GlabTarget} target
 * @param {string} [version]
 * @returns {string}
 */
function assetName(target, version = GLAB_VERSION) {
  return `glab_${version}_${target.name}.${target.ext}`;
}

/**
 * The cache of downloaded builds.
 * @returns {string}
 */
function cacheRoot() {
  if (process.env.GLAB_CACHE) return process.env.GLAB_CACHE;
  if (process.platform === 'darwin') return path.join(os.homedir(), 'Library', 'Caches', 'axiboard', 'glab');
  if (process.platform === 'win32') return path.join(process.env.LOCALAPPDATA || path.join(os.homedir(), 'AppData', 'Local'), 'axiboard', 'glab');
  return path.join(process.env.XDG_CACHE_HOME || path.join(os.homedir(), '.cache'), 'axiboard', 'glab');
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
 * The latest glab on GitLab, or null when it cannot be read: it never stops a build.
 * @returns {Promise<string | null>}
 */
async function latestGlab() {
  try {
    const res = await fetch(LATEST_API, { headers: { Accept: 'application/json', 'User-Agent': 'axiboard-build' }, signal: AbortSignal.timeout(10000) });
    if (!res.ok) return null;
    const { tag_name: tag } = await res.json();
    const version = typeof tag === 'string' ? tag.replace(/^v/, '') : '';
    return /^\d+\.\d+\.\d+$/.test(version) ? version : null;
  } catch {
    return null;
  }
}

// Asked once per build, not once per packed arch.
/** @type {Promise<string | null> | null} */
let latestAsked = null;

/**
 * glab for `target` from the cache, or downloaded and checked: { bin, license }.
 * @param {GlabTarget} target
 * @param {{ version?: string, cache?: string }} [options]
 * @returns {Promise<GlabFiles>}
 */
async function fetchGlab(target, { version = GLAB_VERSION, cache = cacheRoot() } = {}) {
  // nosemgrep: ajinabraham.njsscan.traversal.resolve_path_traversal.join_resolve_path_traversal -- the build's own folders and a fixed target table: no user input
  const dir = path.join(cache, version, target.name);
  // nosemgrep: ajinabraham.njsscan.traversal.resolve_path_traversal.join_resolve_path_traversal -- the build's own folders and a fixed target table: no user input
  const out = path.join(dir, target.exe);
  const license = path.join(dir, 'LICENSE');
  if (fs.existsSync(out) && fs.existsSync(license)) return { bin: out, license };
  const asset = assetName(target, version);
  const sums = (await download(`${RELEASES}/v${version}/downloads/checksums.txt`)).toString('utf8');
  const want = checksumFor(sums, asset);
  if (!want) throw new Error(`glab ${version} has no ${asset}`);
  const archive = await download(`${RELEASES}/v${version}/downloads/${asset}`);
  const sha = crypto.createHash('sha256').update(archive).digest('hex');
  if (sha !== want) throw new Error(`glab ${version} ${target.name}: checksum mismatch`);
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'glab-'));
  try {
    const file = path.join(tmp, asset);
    fs.writeFileSync(file, archive);
    const unpacked = path.join(tmp, 'x');
    fs.mkdirSync(unpacked);
    execFileSync(tarCommand(), ['-xf', file, '-C', unpacked]);
    const bin = findFile(unpacked, target.exe, 'bin');
    if (!bin) throw new Error(`glab ${version} ${target.name}: the archive has no bin/${target.exe}`);
    const licenseFile = findFile(unpacked, 'LICENSE');
    fs.mkdirSync(dir, { recursive: true });
    fs.copyFileSync(bin, `${out}.tmp`);
    // eslint-disable-next-line sonarjs/file-permissions -- the program must be executable by its owner and readable by all, as the release's own is
    fs.chmodSync(`${out}.tmp`, 0o755);
    fs.renameSync(`${out}.tmp`, out);
    if (licenseFile) fs.copyFileSync(licenseFile, license);
    else fs.writeFileSync(license, 'GitLab CLI, MIT License: https://gitlab.com/gitlab-org/cli/-/blob/main/LICENSE\n');
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
  return { bin: out, license };
}

/**
 * The latest glab, asked once per build.
 * @returns {Promise<string | null>}
 */
function latestOnce() {
  if (!latestAsked) latestAsked = latestGlab();
  return latestAsked;
}

/**
 * The glab build to ship for this pack, or null (with the reason logged) when there is none.
 * @param {PackContext} context
 * @param {NodeJS.ProcessEnv} env
 * @param {(line: string) => void} log
 * @returns {GlabTarget | null}
 */
function targetToShip(context, env, log) {
  const platform = context.electronPlatformName;
  const arch = ARCH_NAMES[context.arch] || String(context.arch);
  if (env.AXIBOARD_SKIP_GLAB === '1') {
    log('  • glab left out (AXIBOARD_SKIP_GLAB=1): the GitLab tab needs one installed on the computer');
    return null;
  }
  const target = glabTarget(platform, arch);
  if (!target) log(`  • glab: none for ${platform}-${arch}; the GitLab tab needs one installed on the computer there`);
  return target;
}

/**
 * Say that `newest` is out, as a warning in GitHub Actions, when it is newer than the pinned version.
 * @param {string | null | undefined} newest
 * @param {NodeJS.ProcessEnv} env
 * @param {(line: string) => void} log
 */
function warnWhenNewer(newest, env, log) {
  if (!newest || !isNewerVersion(newest, GLAB_VERSION)) return;
  const message = `glab ${newest} is out, the app carries ${GLAB_VERSION}: update GLAB_VERSION in scripts/after-pack-glab.js`;
  log(env.GITHUB_ACTIONS === 'true' ? `::warning::${message}` : `  • ${message}`);
}

/**
 * Copy glab into the packed app; `fetchBinary` and `latest` are replaced in tests.
 * @param {PackContext} context
 * @param {{ fetchBinary?: (target: GlabTarget) => Promise<GlabFiles>, latest?: () => Promise<string | null | undefined>, env?: NodeJS.ProcessEnv, log?: (line: string) => void }} [options]
 * @returns {Promise<string | null>} the path of the glab copied into the app, or null when none is shipped
 */
async function afterPack(context, { fetchBinary = fetchGlab, latest = latestOnce, env = process.env, log = console.log } = {}) {
  const target = targetToShip(context, env, log);
  if (!target) return null;
  /** @type {GlabFiles} */
  let fetched;
  try {
    fetched = await fetchBinary(target);
  } catch (err) {
    throw new Error(`glab ${GLAB_VERSION} for ${target.name} could not be fetched (${/** @type {Error} */ (err).message}). Set AXIBOARD_SKIP_GLAB=1 to build without it on purpose.`, { cause: err });
  }
  // nosemgrep: ajinabraham.njsscan.traversal.resolve_path_traversal.join_resolve_path_traversal -- the build's own folders and a fixed target table: no user input
  const platform = context.electronPlatformName;
  // nosemgrep: ajinabraham.njsscan.traversal.resolve_path_traversal.join_resolve_path_traversal -- the build's own folders and a fixed target table: no user input
  const dir = path.join(resourcesDir({ platform, appOutDir: context.appOutDir, productFilename: context.packager.appInfo.productFilename }), 'bin');
  const dest = path.join(dir, target.exe);
  fs.mkdirSync(dir, { recursive: true });
  fs.copyFileSync(fetched.bin, dest);
  // eslint-disable-next-line sonarjs/file-permissions -- the program must be executable by its owner and readable by all, as the release's own is
  fs.chmodSync(dest, 0o755);
  fs.copyFileSync(fetched.license, path.join(dir, 'glab.LICENSE'));
  log(`  • glab ${GLAB_VERSION} (${target.name}) in ${path.relative(context.appOutDir, dest)}`);
  warnWhenNewer(await latest(), env, log);
  return dest;
}

module.exports = afterPack;
module.exports.default = afterPack;
Object.assign(module.exports, { afterPack, glabTarget, assetName, checksumFor, fetchGlab, latestGlab, GLAB_VERSION });
