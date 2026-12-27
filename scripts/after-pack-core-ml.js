// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// @ts-check
// after-pack-core-ml.js — builds the program that writes what is said with a
// Core ML model (mac/speech, in Swift) into the packed app for a Mac, as
// Contents/Resources/bin/axiboard-speech: dictation uses it for the models that
// another app of the Mac has already. scripts/sign-mac.mjs signs it as the other
// programs in the app.
//
// It needs Xcode, or its command line tools, as after-pack-screen.js does. A
// build that cannot make it stops; AXIBOARD_SKIP_SPEECH=1 builds without
// dictation, and without this. The other systems have no Core ML.

const fs = require('fs');
const path = require('path');
const { execFileSync } = require('child_process');
const { ARCH_NAMES, resourcesDir, messageOf } = require('./after-pack-common');

/** @typedef {import('./after-pack-common').PackContext} PackContext */

/**
 * Runs a program and waits for it (execFileSync, replaced in tests).
 * @typedef {(file: string, args: string[], options: { stdio: 'inherit' }) => unknown} Run
 */

const SOURCE = path.join(__dirname, '..', 'mac', 'speech', 'source');
/** What src/main/speech/core-ml.ts starts. */
const EXECUTABLE = 'axiboard-speech';

/**
 * Builds the program as `file`, not signed yet.
 * @param {string} file
 * @param {Run} [run]
 */
function buildCoreMlProgram(file, run = execFileSync) {
  const files = fs
    .readdirSync(SOURCE)
    .filter((name) => name.endsWith('.swift'))
    .sort()
    .map((name) => path.join(SOURCE, name));
  // The oldest macOS that runs the models; the app runs on older ones, without them.
  const options = ['-swift-version', '5', '-O', '-j4', '-module-name', 'AxiboardSpeech', '-target', 'arm64-apple-macos14.0'];
  fs.mkdirSync(path.dirname(file), { recursive: true });
  run('/usr/bin/xcrun', ['swiftc', ...options, ...files, '-o', file], { stdio: 'inherit' });
}

/**
 * electron-builder's afterPack step.
 * @param {PackContext} context
 * @param {{ run?: Run, env?: NodeJS.ProcessEnv, log?: (line: string) => void }} [tools]
 * @returns {Promise<void>}
 */
async function afterPack(context, { run = execFileSync, env = process.env, log = console.log } = {}) {
  const { electronPlatformName: platform, appOutDir, packager } = context;
  const arch = ARCH_NAMES[context.arch] || String(context.arch);
  if (platform !== 'darwin' || arch !== 'arm64' || env.AXIBOARD_SKIP_SPEECH === '1') return;
  try {
    // nosemgrep: ajinabraham.njsscan.traversal.resolve_path_traversal.join_resolve_path_traversal -- the build's own output folder, from electron-builder's pack context: no user input
    buildCoreMlProgram(path.join(resourcesDir({ platform, appOutDir, productFilename: packager.appInfo.productFilename }), 'bin', EXECUTABLE), run);
    log(`  • the program for Core ML speech models  file=${EXECUTABLE}`);
  } catch (err) {
    throw new Error(`The program for Core ML speech models (mac/speech) could not be built: ${messageOf(err)}. It needs Xcode or its command line tools (xcode-select --install); AXIBOARD_SKIP_SPEECH=1 builds without dictation.`, { cause: err });
  }
}

module.exports = { afterPack, buildCoreMlProgram };
