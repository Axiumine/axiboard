// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// @ts-check
// after-pack-tinyasr.js — puts the program that runs TinyASR's speech models in
// the app, as resources/bin/tinyasr.wasm, with its licence next to it as
// tinyasr.LICENSE. It is WebAssembly: one file for every system and processor.
//
// TinyASR publishes no built program, so it is compiled here with cargo, from
// the commit the app is written for (TINYASR_REV in
// src/main/speech/tinyasr-program.ts). It has no packages of its own to pin.
// The result is kept in a cache, by commit and by the flags it is built with.
//
// A build that cannot make it stops, as for git-mq: otherwise the app would lack
// an engine that others have, and nobody would know. AXIBOARD_SKIP_TINYASR=1
// builds without it on purpose, and so does AXIBOARD_SKIP_SPEECH=1. The app for
// Windows on Arm carries none: nothing finds the voice there (after-pack-speech.js).
//
// `npm run tinyasr` makes the same file as build/tinyasr.wasm, where the app
// that runs from the sources looks for it.

const crypto = require('crypto');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { execFileSync } = require('child_process');
const { ARCH_NAMES, placeProgram, cacheRootOf, messageOf } = require('./after-pack-common');
// The commit is written in one place, the app's own. The .ts extension is what node loads here; the scripts config does
// not allow it in an import path.
// @ts-ignore TS5097
const { TINYASR_REV } = require('../src/main/speech/tinyasr-program.ts');

/** @typedef {import('./after-pack-common').PackContext} PackContext */

/**
 * The program and its licence, as paths.
 * @typedef {{ program: string, license: string }} TinyAsrBuild
 */

/**
 * Runs a program and waits for it (execFileSync, replaced in tests).
 * @typedef {(file: string, args: string[], options: { env: NodeJS.ProcessEnv, stdio: 'inherit' }) => unknown} Run
 */

const REPOSITORY = 'https://github.com/dkaraush/tinyasr';
const TARGET = 'wasm32-unknown-unknown';
/** Vectors, which every engine of Electron's age has: without them it is several times slower. */
const FLAGS = '-C target-feature=+simd128,+relaxed-simd';
/** What is compiled, and its licence: the repository also has the models, hundreds of megabytes. */
const WANTED = ['/src/', '/web/wasm/', '/Cargo.toml', '/LICENSE'];
const FROM_SOURCES = path.join(__dirname, '..', 'build', 'tinyasr.wasm');

/**
 * The source of TinyASR at the pinned commit, in `dir`: git checks what it fetches against the commit's hash.
 * @param {string} dir
 * @param {{ run: Run, env: NodeJS.ProcessEnv }} options
 */
function checkoutSource(dir, { run, env }) {
  /** @param {string[]} args */
  const git = (args) => run('git', args, { env, stdio: 'inherit' });
  git(['init', '-q', dir]);
  git(['-C', dir, 'sparse-checkout', 'set', '--no-cone', ...WANTED]);
  git(['-C', dir, 'fetch', '-q', '--depth', '1', '--filter=blob:none', REPOSITORY, TINYASR_REV]);
  git(['-C', dir, 'checkout', '-q', 'FETCH_HEAD']);
}

/**
 * Compile TinyASR into `files`.
 * @param {TinyAsrBuild} files
 * @param {{ run: Run, env: NodeJS.ProcessEnv }} options
 */
function compile({ program, license }, { run, env }) {
  // By its real path, which is the one that cargo gives the compiler.
  const tmp = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'tinyasr-')));
  try {
    const source = path.join(tmp, 'source');
    const target = path.join(tmp, 'target');
    checkoutSource(source, { run, env });
    run('cargo', ['build', '--release', '--manifest-path', path.join(source, 'web', 'wasm', 'Cargo.toml'), '--target', TARGET, '--target-dir', target], {
      // Four jobs unless told otherwise: a build leaves the computer usable. No path of this computer goes in the program.
      env: { ...env, CARGO_BUILD_JOBS: env.CARGO_BUILD_JOBS || '4', CARGO_PROFILE_RELEASE_STRIP: 'symbols', RUSTFLAGS: `${FLAGS} --remap-path-prefix=${source}=tinyasr` },
      stdio: 'inherit',
    });
    fs.mkdirSync(path.dirname(program), { recursive: true });
    fs.copyFileSync(path.join(source, 'LICENSE'), license);
    fs.copyFileSync(path.join(target, TARGET, 'release', 'tinyasr_web.wasm'), program);
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
}

/**
 * TinyASR from the cache, or compiled. It rejects with how to get what is missing.
 * @param {{ run?: Run, env?: NodeJS.ProcessEnv }} [options]
 * @returns {TinyAsrBuild}
 */
function buildTinyAsr({ run = execFileSync, env = process.env } = {}) {
  const flags = crypto.createHash('sha256').update(FLAGS).digest('hex').slice(0, 8);
  // nosemgrep: ajinabraham.njsscan.traversal.resolve_path_traversal.join_resolve_path_traversal -- the build's own cache and a pinned commit: no user input
  const root = path.join(cacheRootOf('tinyasr', env.TINYASR_CACHE), `${TINYASR_REV}-${flags}`);
  const files = { program: path.join(root, 'tinyasr.wasm'), license: path.join(root, 'LICENSE') };
  if (fs.existsSync(files.program) && fs.existsSync(files.license)) return files;
  try {
    compile(files, { run, env });
  } catch (err) {
    throw new Error(`TinyASR ${TINYASR_REV} could not be built (${messageOf(err)}). It is compiled with Rust: install cargo (https://rustup.rs) and run "rustup target add ${TARGET}", or set AXIBOARD_SKIP_TINYASR=1 to build without it on purpose.`, { cause: err });
  }
  return files;
}

/**
 * Why this app goes without it, or null.
 * @param {PackContext} context
 * @param {NodeJS.ProcessEnv} env
 * @returns {string | null}
 */
function whyWithout(context, env) {
  const skipped = ['AXIBOARD_SKIP_TINYASR', 'AXIBOARD_SKIP_SPEECH'].find((name) => env[name] === '1');
  if (skipped) return `left out (${skipped}=1)`;
  const system = `${context.electronPlatformName}-${ARCH_NAMES[context.arch] || String(context.arch)}`;
  return system === 'win32-arm64' ? `none for ${system}` : null;
}

/**
 * Copy TinyASR into the packed app; `build` is replaced in tests.
 * @param {PackContext} context
 * @param {{ build?: (options: { env: NodeJS.ProcessEnv }) => TinyAsrBuild, env?: NodeJS.ProcessEnv, log?: (line: string) => void }} [options]
 * @returns {Promise<string | null>} the path of the program in the app, or null when it has none
 */
async function afterPack(context, { build = buildTinyAsr, env = process.env, log = console.log } = {}) {
  const without = whyWithout(context, env);
  if (without !== null) {
    log(`  • TinyASR: ${without}`);
    return null;
  }
  const built = build({ env });
  const { dir, dest } = placeProgram(context, 'tinyasr.wasm', built.program);
  fs.copyFileSync(built.license, path.join(dir, 'tinyasr.LICENSE'));
  log(`  • TinyASR ${TINYASR_REV.slice(0, 7)} in ${path.relative(context.appOutDir, dest)}`);
  return dest;
}

/**
 * Put the program where the app that runs from the sources looks for it.
 * @param {{ build?: () => TinyAsrBuild, to?: string, log?: (line: string) => void, error?: (line: string) => void }} [options]
 * @returns {number} the exit code
 */
function main({ build = buildTinyAsr, to = FROM_SOURCES, log = console.log, error = console.error } = {}) {
  try {
    fs.copyFileSync(build().program, to);
    log(`TinyASR ${TINYASR_REV.slice(0, 7)} in ${to}`);
    return 0;
  } catch (err) {
    error(String(messageOf(err)));
    return 1;
  }
}

if (require.main === module) process.exitCode = main();

module.exports = afterPack;
module.exports.default = afterPack;
Object.assign(module.exports, { afterPack, buildTinyAsr, main, TINYASR_REV });
