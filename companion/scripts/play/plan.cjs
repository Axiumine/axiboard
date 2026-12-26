// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Decides whether the nightly run releases (docs/releasing.md): the last release tag on main goes to a store only when the
// version there is older and release.yml, with its gates, passed on the tag. Prints `key=value` lines for $GITHUB_OUTPUT (release, and with a tag also tag, sha and version)
// and the reason on standard error.
//
//   node scripts/play/plan.cjs play     Google Play, the internal testing track; environment: scripts/play/play.cjs
//   node scripts/play/plan.cjs apple    App Store Connect; environment: scripts/play/app-store.cjs
//
// Needs the full history with its tags, and GH_TOKEN with actions: read.
'use strict';

const { execFileSync } = require('node:child_process');
const { join } = require('node:path');

const appStore = require('./app-store.cjs');
const play = require('./play.cjs');
const { compareVersions, lastReleaseTag, versionOfTag } = require('./versions.cjs');

const { android, ios } = require('../../app.json').expo;

/** What asks each store for the version it has. */
const STORES = {
  play: () => play.storeVersion(process.env, android.package),
  apple: () => appStore.storeVersion(process.env, ios.bundleIdentifier),
};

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

/** Whether release.yml passed on `tag`: its gates are not run again for a store. */
async function releasePassed(env, tag, fetchFn = fetch) {
  const query = new URLSearchParams({ branch: tag, status: 'success', per_page: '1' });
  const runs = `${env.GITHUB_API_URL}/repos/${env.GITHUB_REPOSITORY}/actions/workflows/release.yml/runs`;
  const response = await fetchFn(`${runs}?${query}`, { headers: { authorization: `Bearer ${env.GH_TOKEN}` } });
  if (!response.ok) throw new Error(`GitHub does not say whether release.yml passed: ${response.status}`);
  return (await response.json()).total_count > 0;
}

/**
 * @param {{ cwd: string, askStore: () => Promise<string | null>, askRelease: (tag: string) => Promise<boolean> }} source
 *   `askStore` answers the version on the store, or null when it has none; `askRelease` whether release.yml passed
 * @returns {Promise<{ outputs: Record<string, string>, reason: string }>}
 */
async function plan({ cwd, askStore, askRelease }) {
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
  if (store !== null && compareVersions(store, version) >= 0) {
    return decide(false, `the store has ${store}, ${tag} is not newer`);
  }
  if (!(await askRelease(tag))) return decide(false, `release.yml has not passed on ${tag} yet`);
  return decide(true, `the store has ${store ?? 'no version'}, ${tag} is released`);
}

module.exports = { plan, releasePassed };

if (require.main === module) {
  const root = join(__dirname, '..', '..');
  const askStore = STORES[process.argv[2]];
  if (askStore === undefined) throw new Error(`usage: plan.cjs <${Object.keys(STORES).join('|')}>`);
  plan({ cwd: root, askStore, askRelease: (tag) => releasePassed(process.env, tag) }).then(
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
