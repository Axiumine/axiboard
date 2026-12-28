// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// @ts-check
// after-pack-git-mq.js — puts git-mq, the program of the merge queue, in the
// app, as resources/bin/git-mq, with its licence next to it as git-mq.LICENSE
// (macOS and Linux; on Windows the merge queue does not use it). The app runs
// this copy before one installed on the computer
// (src/main/merge-queue/git-mq-program.ts).
//
// git-mq publishes no built programs, so it is compiled here with cargo, from
// the commit the app is written for (GIT_MQ_REV) and the packages pinned in
// scripts/git-mq/Cargo.lock (git-mq keeps no lock file of its own).
// scripts/git-mq/ratatui.patch is put on the source first: it moves git-mq to
// ratatui 0.30, off the lru 0.12 of ratatui 0.29 (GHSA-rhfx-m35p-ff5j). Drop it
// with a GIT_MQ_REV that is on ratatui 0.30 or later itself. Linux gets
// a static musl program, which runs whatever the glibc of the distribution. The
// result is kept in a cache so builds do not compile it again.
//
// A build that cannot make it stops, as for gh and glab, a local one too:
// otherwise an app built on a computer without Rust would lack it and nobody
// would know. AXIBOARD_SKIP_GIT_MQ=1 builds without it, on purpose.
//
// A new GIT_MQ_REV needs the lock file and the crates' licences again:
// node scripts/git-mq-licenses.js --update-lock (AGENTS.md, "Rules").

const crypto = require('crypto');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { execFileSync } = require('child_process');
const { ARCH_NAMES, placeProgram, cacheRootOf, messageOf } = require('./after-pack-common');

/** @typedef {import('./after-pack-common').PackContext} PackContext */

/**
 * The files of one build of git-mq, as paths.
 * @typedef {{ bin: string, license: string }} GitMqFiles
 */

/**
 * Runs a program and waits for it (execFileSync, replaced in tests).
 * @typedef {(file: string, args: string[], options: { env: NodeJS.ProcessEnv, stdio: 'inherit' }) => unknown} Run
 */

const REPOSITORY = 'https://github.com/stefanpenner/git-mq';
const LOCK = path.join(__dirname, 'git-mq', 'Cargo.lock');
const PATCH = path.join(__dirname, 'git-mq', 'ratatui.patch');
// The commit is written in one place, the app's own: it is read from there.
const REV_FILE = path.join(__dirname, '..', 'src', 'main', 'merge-queue', 'git-mq-program.ts');

/**
 * The commit of git-mq the app is written for.
 * @param {string} [source] the text of git-mq-program.ts
 * @returns {string}
 */
function pinnedRev(source = fs.readFileSync(REV_FILE, 'utf8')) {
  const found = /GIT_MQ_REV = '([0-9a-f]{40})'/.exec(source);
  if (!found) throw new Error('GIT_MQ_REV is not in src/main/merge-queue/git-mq-program.ts');
  return String(found[1]);
}

const GIT_MQ_REV = pinnedRev();

/**
 * The Rust target of an Electron platform and arch, or null when none is shipped.
 * @param {string} platform
 * @param {string} arch
 * @returns {string | null}
 */
function gitMqTarget(platform, arch) {
  const system = /** @type {Record<string, string>} */ ({ darwin: 'apple-darwin', linux: 'unknown-linux-musl' })[platform];
  const cpu = /** @type {Record<string, string>} */ ({ arm64: 'aarch64', x64: 'x86_64' })[arch];
  return system && cpu ? `${cpu}-${system}` : null;
}

/**
 * The source of git-mq at the pinned commit, patched, in `dir`: git checks what
 * it fetches against the commit's hash.
 * @param {string} dir
 * @param {{ run: Run, env: NodeJS.ProcessEnv }} options
 */
function checkoutSource(dir, { run, env }) {
  /** @param {string[]} args */
  const git = (args) => run('git', args, { env, stdio: 'inherit' });
  git(['init', '-q', dir]);
  git(['-C', dir, 'fetch', '-q', '--depth', '1', REPOSITORY, GIT_MQ_REV]);
  git(['-C', dir, 'checkout', '-q', 'FETCH_HEAD']);
  git(['-C', dir, 'apply', PATCH]);
}

/**
 * Compile git-mq for `target` into `root`, and put its licence there.
 * @param {string} target
 * @param {string} root
 * @param {{ run: Run, env: NodeJS.ProcessEnv, lock: string }} options
 */
function compile(target, root, { run, env, lock }) {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'git-mq-'));
  try {
    const source = path.join(tmp, 'source');
    checkoutSource(source, { run, env });
    fs.copyFileSync(lock, path.join(source, 'Cargo.lock'));
    run('cargo', ['install', '--locked', '--force', '--path', source, '--root', root, '--target', target], {
      // Four jobs unless told otherwise: a build leaves the computer usable.
      env: { ...env, CARGO_BUILD_JOBS: env.CARGO_BUILD_JOBS || '4', CARGO_PROFILE_RELEASE_STRIP: 'symbols', CARGO_TARGET_DIR: path.join(tmp, 'target') },
      stdio: 'inherit',
    });
    fs.copyFileSync(path.join(source, 'LICENSE'), path.join(root, 'LICENSE'));
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
}

/**
 * git-mq for `target` from the cache, or compiled: { bin, license }. The cache
 * is by commit, lock file, patch and target.
 * @param {string} target
 * @param {{ run?: Run, env?: NodeJS.ProcessEnv, lock?: string }} [options]
 * @returns {GitMqFiles}
 */
function buildGitMq(target, { run = execFileSync, env = process.env, lock = LOCK } = {}) {
  const pinned = [lock, PATCH].map((file) => fs.readFileSync(file, 'utf8').replace(/\r\n/g, '\n')).join('');
  const packages = crypto.createHash('sha256').update(pinned).digest('hex').slice(0, 12);
  // nosemgrep: ajinabraham.njsscan.traversal.resolve_path_traversal.join_resolve_path_traversal -- the build's own cache, a pinned commit and a fixed target table: no user input
  const root = path.join(cacheRootOf('git-mq', env.GIT_MQ_CACHE), `${GIT_MQ_REV}-${packages}`, target);
  const files = { bin: path.join(root, 'bin', 'git-mq'), license: path.join(root, 'LICENSE') };
  if (!fs.existsSync(files.bin) || !fs.existsSync(files.license)) compile(target, root, { run, env, lock });
  return files;
}

/**
 * The Rust target to ship for this pack, or null (with the reason logged) when there is none.
 * @param {PackContext} context
 * @param {NodeJS.ProcessEnv} env
 * @param {(line: string) => void} log
 * @returns {string | null}
 */
function targetToShip(context, env, log) {
  const platform = context.electronPlatformName;
  const arch = ARCH_NAMES[context.arch] || String(context.arch);
  if (env.AXIBOARD_SKIP_GIT_MQ === '1') {
    log('  • git-mq left out (AXIBOARD_SKIP_GIT_MQ=1): the merge queue needs one installed on the computer');
    return null;
  }
  const target = gitMqTarget(platform, arch);
  if (!target) log(`  • git-mq: none for ${platform}-${arch}`);
  return target;
}

/**
 * Copy git-mq into the packed app; `build` is replaced in tests.
 * @param {PackContext} context
 * @param {{ build?: (target: string, options: { env: NodeJS.ProcessEnv }) => GitMqFiles, env?: NodeJS.ProcessEnv, log?: (line: string) => void }} [options]
 * @returns {Promise<string | null>} the path of the git-mq copied into the app, or null when none is shipped
 */
async function afterPack(context, { build = buildGitMq, env = process.env, log = console.log } = {}) {
  const target = targetToShip(context, env, log);
  if (!target) return null;
  /** @type {GitMqFiles} */
  let built;
  try {
    built = build(target, { env });
  } catch (err) {
    throw new Error(`git-mq ${GIT_MQ_REV} for ${target} could not be built (${messageOf(err)}). It is compiled with Rust: install cargo (https://rustup.rs) and run "rustup target add ${target}", or set AXIBOARD_SKIP_GIT_MQ=1 to build without it on purpose.`, { cause: err });
  }
  const { dir, dest } = placeProgram(context, 'git-mq', built.bin);
  fs.copyFileSync(built.license, path.join(dir, 'git-mq.LICENSE'));
  log(`  • git-mq ${GIT_MQ_REV.slice(0, 7)} (${target}) in ${path.relative(context.appOutDir, dest)}`);
  return dest;
}

module.exports = afterPack;
module.exports.default = afterPack;
Object.assign(module.exports, { afterPack, gitMqTarget, pinnedRev, checkoutSource, buildGitMq, GIT_MQ_REV, LOCK, PATCH });
