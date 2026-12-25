/** @jest-environment node */
// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
/**
 * What the nightly run releases (docs/releasing.md): the last release tag on main, and only when the store is
 * older. `plan` runs on a scratch repository with a stand-in for the store.
 */
const { spawnSync } = require('node:child_process');
const { mkdtempSync, rmSync } = require('node:fs');
const { tmpdir } = require('node:os');
const { join } = require('node:path');
const { plan, PACKAGE } = require('../play/plan.cjs');
const { compareVersions, lastReleaseTag, versionOfTag } = require('../play/versions.cjs');
describe('versions', () => {
  it('takes the first name that is a release tag', () => {
    const others = ['android/v9.0.0', 'v1.0', 'v1.0.0-beta', 'v01.0.0', '1.0.0', 'v1.0.0\nx'];
    expect(lastReleaseTag([...others, 'v2.0.0', 'v3.0.0'])).toBe('v2.0.0');
    expect(lastReleaseTag(others)).toBeUndefined();
  });
  it('reads the version of a tag', () => {
    expect(versionOfTag('v10.20.30')).toBe('10.20.30');
    expect(() => versionOfTag('main')).toThrow('is not a release tag');
  });
  it.each([
    ['1.9.0', '1.10.0', -1],
    ['1.0.9', '1.1.0', -1],
    ['1.0.0', '1.0.0', 0],
    ['2.0.0', '1.99.99', 1],
  ])('compares %s with %s by number', (a, b, sign) => {
    expect(Math.sign(compareVersions(a, b))).toBe(sign);
    expect(Math.sign(compareVersions(b, a))).toBe(sign === 0 ? 0 : -sign);
  });
});
it('asks for the app of app.json', () => {
  expect(PACKAGE).toBe('com.axiumine.axiboard.mobile');
});

describe('plan', () => {
  let repo = '';
  let minute = 0;
  const git = (...args) => {
    const date = `2026-12-24T04:${String(minute).padStart(2, '0')}:00Z`;
    const result = spawnSync('git', args, {
      cwd: repo,
      encoding: 'utf8',
      env: {
        NODE_ENV: 'test',
        PATH: process.env.PATH ?? '',
        HOME: repo,
        GIT_CONFIG_NOSYSTEM: '1',
        GIT_AUTHOR_NAME: 't',
        GIT_AUTHOR_EMAIL: 't@example.test',
        GIT_COMMITTER_NAME: 't',
        GIT_COMMITTER_EMAIL: 't@example.test',
        GIT_AUTHOR_DATE: date,
        GIT_COMMITTER_DATE: date,
      },
    });
    if (result.status !== 0) throw new Error(result.stderr);
    return result.stdout.trim();
  };
  /** A commit one minute later, on the branch that is checked out; returns its hash. */
  const commit = () => {
    minute += 1;
    git('commit', '-q', '--allow-empty', '-m', `commit ${minute}`);
    return git('rev-parse', 'HEAD');
  };
  const mainIsHere = () => git('update-ref', 'refs/remotes/origin/main', 'HEAD');
  const store = (version) => jest.fn(() => Promise.resolve(version));
  beforeEach(() => {
    minute = 0;
    repo = mkdtempSync(join(tmpdir(), 'release-plan-'));
    git('init', '-q');
    commit();
    mainIsHere();
  });
  afterEach(() => {
    rmSync(repo, { recursive: true, force: true });
  });
  it('releases nothing, and does not ask the store, without a release tag', async () => {
    git('tag', 'something');
    const askStore = store(null);
    const { outputs } = await plan({ cwd: repo, askStore });
    expect(outputs).toEqual({ release: 'false' });
    expect(askStore).not.toHaveBeenCalled();
  });
  it.each([
    [null, 'true'],
    ['1.1.9', 'true'],
    ['1.2.0', 'false'],
    ['1.10.0', 'false'],
  ])('with %p on the store and the tag v1.2.0: release=%s', async (version, release) => {
    const sha = commit();
    git('tag', '-a', 'v1.2.0', '-m', 'annotated');
    mainIsHere();
    const { outputs } = await plan({ cwd: repo, askStore: store(version) });
    expect(outputs).toEqual({ release, tag: 'v1.2.0', sha, version: '1.2.0' });
  });
  it('takes the highest version, not the newest tag', async () => {
    git('tag', 'v1.10.0');
    commit();
    git('tag', 'v1.9.0');
    mainIsHere();
    const { outputs } = await plan({ cwd: repo, askStore: store('1.0.0') });
    expect(outputs.tag).toBe('v1.10.0');
  });

  it('leaves out a tag that is not on main', async () => {
    git('tag', 'v1.0.0');
    commit();
    git('tag', 'v1.1.0');
    const { outputs } = await plan({ cwd: repo, askStore: store(null) });
    expect(outputs.tag).toBe('v1.0.0');
  });
  it('fails when the store cannot be asked', async () => {
    git('tag', 'v1.0.0');
    const askStore = () => Promise.reject(new Error('403 no permission'));
    await expect(plan({ cwd: repo, askStore })).rejects.toThrow('403 no permission');
  });
});
