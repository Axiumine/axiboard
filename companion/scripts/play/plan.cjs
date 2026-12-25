// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Decides whether the nightly run releases (docs/releasing.md): the last release tag on main is released only when the version
// on the internal testing track of Google Play is older. Prints `key=value` lines for $GITHUB_OUTPUT (release, and with a tag also
// tag, sha and version) and the reason on standard error.
//
//   node scripts/play/plan.cjs
//
// Environment: the login of scripts/play/play.cjs. Needs the full history with its tags.
'use strict';

const { execFileSync } = require('node:child_process');
const { join } = require('node:path');

const play = require('./play.cjs');
const { compareVersions, lastReleaseTag, versionOfTag } = require('./versions.cjs');

const PACKAGE = require('../../app.json').expo.android.package;

/**
 * The output of git in `cwd`. A git hook hands its own GIT_DIR down to what it starts, which would make git read that
 * repository instead.
 */
function git(cwd, args) {
  const env = Object.fromEntries(Object.entries(process.env).filter(([name]) => !name.startsWith('GIT_')));
  return execFileSync('git', args, { cwd, encoding: 'utf8', env });
}

/** The tags on main, the highest version first: versions only go up. */
function tagsOnMain(cwd) {
  const args = [
    'for-each-ref',
    '--merged=refs/remotes/origin/main',
    '--sort=-version:refname',
    '--format=%(refname:strip=2)',
    'refs/tags',
  ];
  return git(cwd, args).split('\n').filter(Boolean);
}

/**
 * @param {{ cwd: string, askStore: () => Promise<string | null> }} source `askStore` answers the version on the store, or null
 *   when it has none
 * @returns {Promise<{ outputs: Record<string, string>, reason: string }>}
 */
async function plan({ cwd, askStore }) {
  const tag = lastReleaseTag(tagsOnMain(cwd));
  if (tag === undefined) {
    return { outputs: { release: 'false' }, reason: 'there is no release tag on main' };
  }
  const version = versionOfTag(tag);
  const sha = git(cwd, ['rev-parse', '--verify', `refs/tags/${tag}^{commit}`]).trim();
  const decide = (release, reason) => ({
    outputs: { release: String(release), tag, sha, version },
    reason,
  });
  const store = await askStore();
  if (store === null) return decide(true, `the store has no version yet, ${tag} is released`);
  return compareVersions(store, version) < 0
    ? decide(true, `the store has ${store}, ${tag} is released`)
    : decide(false, `the store has ${store}, ${tag} is not newer`);
}

module.exports = { plan, PACKAGE };

if (require.main === module) {
  const root = join(__dirname, '..', '..');
  plan({ cwd: root, askStore: () => play.storeVersion(process.env, PACKAGE) }).then(
    ({ outputs, reason }) => {
      process.stderr.write(`release plan: ${reason}\n`);
      for (const [key, value] of Object.entries(outputs)) process.stdout.write(`${key}=${value}\n`);
    },
    (error) => {
      process.stderr.write(`release plan: ${error.message}\n`);
      process.exitCode = 1;
    },
  );
}
