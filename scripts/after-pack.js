// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// @ts-check
// after-pack.js — electron-builder's afterPack hook (package.json
// build.afterPack). Every packed app gets the programs it carries in
// resources/bin: herdr-core (after-pack-herdr.js), which keeps the sessions
// running when the app quits, the GitHub CLI (after-pack-gh.js), which the
// Pull Requests view uses when the computer has no gh of its own, the GitLab
// CLI (after-pack-glab.js), which GitLab's views use when there is no glab, and,
// on macOS and Linux, git-mq (after-pack-git-mq.js), for the merge queue.
// after-pack-speech.js checks the dictation library npm brought,
// after-pack-core-ml.js builds the program that runs other speech models on a
// Mac, after-pack-tinyasr.js brings the one that runs TinyASR's on every system,
// and after-pack-screen.js the one that sees the screen of a Mac. Then
// after-pack-licenses.js adds the licences of everything in the app to
// resources/licenses, and checks that none is missing.

/**
 * @typedef {import('app-builder-lib').AfterPackContext} AfterPackContext
 * @typedef {{ afterPack: (context: AfterPackContext) => Promise<void> }} AfterPackStep
 */

// Each step module exports its afterPack function (also as a property of it).
const herdr = /** @type {AfterPackStep} */ (/** @type {unknown} */ (require('./after-pack-herdr')));
const gh = /** @type {AfterPackStep} */ (/** @type {unknown} */ (require('./after-pack-gh')));
const glab = /** @type {AfterPackStep} */ (/** @type {unknown} */ (require('./after-pack-glab')));
const gitMq = /** @type {AfterPackStep} */ (/** @type {unknown} */ (require('./after-pack-git-mq')));
const speech = /** @type {AfterPackStep} */ (/** @type {unknown} */ (require('./after-pack-speech')));
const coreMl = /** @type {AfterPackStep} */ (/** @type {unknown} */ (require('./after-pack-core-ml')));
const tinyAsr = /** @type {AfterPackStep} */ (/** @type {unknown} */ (require('./after-pack-tinyasr')));
const screen = /** @type {AfterPackStep} */ (/** @type {unknown} */ (require('./after-pack-screen')));
const licenses = /** @type {AfterPackStep} */ (/** @type {unknown} */ (require('./after-pack-licenses')));

/** @param {AfterPackContext} context */
async function afterPack(context) {
  await herdr.afterPack(context);
  await gh.afterPack(context);
  await glab.afterPack(context);
  await gitMq.afterPack(context);
  await speech.afterPack(context);
  await coreMl.afterPack(context);
  await tinyAsr.afterPack(context);
  await screen.afterPack(context);
  await licenses.afterPack(context);
}

module.exports = afterPack;
module.exports.default = afterPack;
