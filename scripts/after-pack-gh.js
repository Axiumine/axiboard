// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// @ts-check
// after-pack-gh.js — puts the GitHub CLI in the app, as resources/bin/gh
// (gh.exe on Windows), with its licence next to it as gh.LICENSE. The Git
// tab's Pull Requests view runs gh (pull-requests.js): a gh installed on the
// computer comes first, and this copy is what the view uses when there is
// none, so the view works on a computer without gh too.
//
// The pinned version comes from GitHub's release of cli/cli, checked against
// the SHA-256 in that release's checksums file, and is kept in a cache so
// builds do not download it again. Run by scripts/after-pack.js (package.json
// build.afterPack), for every build: npm run build:*, the Release workflow and
// axiboard alike.
//
// A build that cannot get it stops, rather than ship an app whose Pull
// Requests view needs a gh the computer may not have. AXIBOARD_SKIP_GH=1
// builds without it, on purpose.
//
// Each build also asks GitHub for the latest gh and says so when it is newer
// than GH_VERSION (a warning in GitHub Actions): then update GH_VERSION, in a
// commit of its own (AGENTS.md, "Rules").

const fs = require('fs');
const path = require('path');
const { ARCH_NAMES, resourcesDir, placeProgram, keepRelease, isNewerVersion, download, cacheRootOf, checksumFor, latestVersionAt, messageOf } = require('./after-pack-common');

/**
 * A gh build for an Electron platform and arch.
 * @typedef {{ name: string, ext: string, exe: string }} GhTarget
 */

/**
 * The gh files of one build, as paths. `license` is empty when there is none to copy.
 * @typedef {{ bin: string, license: string }} GhFiles
 */

/** @typedef {import('./after-pack-common').PackContext} PackContext */

const GH_VERSION = '2.108.0';
const RELEASES = 'https://github.com/cli/cli/releases/download';
const LATEST_API = 'https://api.github.com/repos/cli/cli/releases/latest';

/**
 * The gh build for an Electron platform and arch, or null when there is none
 * to ship: { name: 'macOS_arm64', ext: 'zip', exe: 'gh' }.
 * @param {string} platform
 * @param {string} arch
 * @returns {GhTarget | null}
 */
function ghTarget(platform, arch) {
  /** @type {Record<string, string>} */
  const systems = { darwin: 'macOS', linux: 'linux', win32: 'windows' };
  /** @type {Record<string, string>} */
  const cpus = { arm64: 'arm64', x64: 'amd64' };
  const system = systems[platform];
  const cpu = cpus[arch];
  if (!system || !cpu) return null;
  return {
    name: `${system}_${cpu}`,
    ext: platform === 'linux' ? 'tar.gz' : 'zip',
    exe: platform === 'win32' ? 'gh.exe' : 'gh',
  };
}

/**
 * The release asset of a target: gh_2.106.0_macOS_arm64.zip.
 * @param {GhTarget} target
 * @param {string} [version]
 * @returns {string}
 */
function assetName(target, version = GH_VERSION) {
  return `gh_${version}_${target.name}.${target.ext}`;
}

/**
 * The cache of downloaded builds.
 * @returns {string}
 */
function cacheRoot() {
  return cacheRootOf('gh', process.env.GH_CACHE);
}

/**
 * The latest gh on GitHub, or null when it cannot be read: it never stops a build.
 * @param {{ env?: NodeJS.ProcessEnv }} [options]
 * @returns {Promise<string | null>}
 */
async function latestGh({ env = process.env } = {}) {
  const token = env.GH_TOKEN || env.GITHUB_TOKEN;
  /** @type {Record<string, string>} */
  const headers = { Accept: 'application/vnd.github+json', 'User-Agent': 'axiboard-build' };
  if (token) headers.Authorization = `Bearer ${token}`;
  return latestVersionAt(LATEST_API, headers);
}

// Asked once per build, not once per packed arch.
/** @type {Promise<string | null> | null} */
let latestAsked = null;

/**
 * gh for `target` from the cache, or downloaded and checked: { bin, license }.
 * @param {GhTarget} target
 * @param {{ version?: string, cache?: string }} [options]
 * @returns {Promise<GhFiles>}
 */
async function fetchGh(target, { version = GH_VERSION, cache = cacheRoot() } = {}) {
  // nosemgrep: ajinabraham.njsscan.traversal.resolve_path_traversal.join_resolve_path_traversal -- the builder's own cache folder, the pinned version and a fixed target table: no user input
  const dir = path.join(cache, version, target.name);
  // nosemgrep: ajinabraham.njsscan.traversal.resolve_path_traversal.join_resolve_path_traversal -- the folder built above and gh or gh.exe from a fixed table: no user input
  const out = path.join(dir, target.exe);
  const license = path.join(dir, 'LICENSE');
  if (fs.existsSync(out) && fs.existsSync(license)) return { bin: out, license };
  const asset = assetName(target, version);
  const sums = (await download(`${RELEASES}/v${version}/gh_${version}_checksums.txt`)).toString('utf8');
  const want = checksumFor(sums, asset);
  if (!want) throw new Error(`gh ${version} has no ${asset}`);
  const archive = await download(`${RELEASES}/v${version}/${asset}`);
  return keepRelease({ tool: 'gh', version, target, asset, archive, want, dir, noLicense: 'GitHub CLI, MIT License: https://github.com/cli/cli/blob/trunk/LICENSE\n' });
}

/**
 * The gh of `target`, or an error that says how to build without it.
 * @param {GhTarget} target
 * @param {(target: GhTarget) => Promise<GhFiles>} fetchBinary
 * @returns {Promise<GhFiles>}
 */
async function fetchedGh(target, fetchBinary) {
  try {
    return await fetchBinary(target);
  } catch (err) {
    throw new Error(`gh ${GH_VERSION} for ${target.name} could not be fetched (${messageOf(err)}). Set AXIBOARD_SKIP_GH=1 to build without it on purpose.`, { cause: err });
  }
}

/**
 * The latest gh, asked by the first build that wants it.
 * @param {NodeJS.ProcessEnv} env
 */
function askedLatest(env) {
  latestAsked ||= latestGh({ env });
  return latestAsked;
}

/**
 * Say, as a warning in GitHub Actions, that a newer gh is out.
 * @param {(() => Promise<string | null | undefined>) | undefined} latest
 * @param {NodeJS.ProcessEnv} env
 * @param {(line: string) => void} log
 */
async function warnWhenGhIsOlder(latest, env, log) {
  const newest = await (latest ? latest() : askedLatest(env));
  if (!newest || !isNewerVersion(newest, GH_VERSION)) return;
  const message = `gh ${newest} is out, the app carries ${GH_VERSION}: update GH_VERSION in scripts/after-pack-gh.js`;
  log(env.GITHUB_ACTIONS === 'true' ? `::warning::${message}` : `  • ${message}`);
}

/**
 * Copy gh into the packed app; `fetchBinary` and `latest` are replaced in tests.
 * @param {PackContext} context
 * @param {{ fetchBinary?: (target: GhTarget) => Promise<GhFiles>, latest?: () => Promise<string | null | undefined>, env?: NodeJS.ProcessEnv, log?: (line: string) => void }} [options]
 * @returns {Promise<string | null>} the path of the gh copied into the app, or null when none is shipped
 */
async function afterPack(context, { fetchBinary = fetchGh, latest, env = process.env, log = console.log } = {}) {
  const platform = context.electronPlatformName;
  const arch = ARCH_NAMES[context.arch] || String(context.arch);
  if (env.AXIBOARD_SKIP_GH === '1') {
    log(`  • gh left out (AXIBOARD_SKIP_GH=1): the Pull Requests view needs one installed on the computer`);
    return null;
  }
  const target = ghTarget(platform, arch);
  if (!target) {
    log(`  • gh: none for ${platform}-${arch}; the Pull Requests view needs one installed on the computer there`);
    return null;
  }
  const fetched = await fetchedGh(target, fetchBinary);
  const { dir, dest } = placeProgram(context, target.exe, fetched.bin);
  if (fetched.license) fs.copyFileSync(fetched.license, path.join(dir, 'gh.LICENSE'));
  log(`  • gh ${GH_VERSION} (${target.name}) in ${path.relative(context.appOutDir, dest)}`);
  await warnWhenGhIsOlder(latest, env, log);
  return dest;
}

module.exports = afterPack;
module.exports.default = afterPack;
Object.assign(module.exports, { afterPack, ghTarget, assetName, resourcesDir, checksumFor, fetchGh, isNewerVersion, latestGh, GH_VERSION });
