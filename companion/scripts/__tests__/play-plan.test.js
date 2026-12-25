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
const { plan, releasePassed } = require('../play/plan.cjs');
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
const passed = () => Promise.resolve(true);

describe('releasePassed', () => {
  const env = { GITHUB_API_URL: 'https://api.example.test', GITHUB_REPOSITORY: 'o/r', GH_TOKEN: 't' };
  const answer = (value) => jest.fn(() => Promise.resolve(value));

  it.each([
    [0, false],
    [2, true],
  ])('with %i runs that passed on the tag: %p', async (count, result) => {
    const fetchFn = answer({ ok: true, json: () => Promise.resolve({ total_count: count }) });
    await expect(releasePassed(env, 'v1.2.0', fetchFn)).resolves.toBe(result);
    const [url, { headers }] = fetchFn.mock.calls[0];
    expect(url).toBe(
      'https://api.example.test/repos/o/r/actions/workflows/release.yml/runs?branch=v1.2.0&status=success&per_page=1',
    );
    expect(headers.authorization).toBe('Bearer t');
  });

  it('fails when GitHub does not answer', async () => {
    await expect(releasePassed(env, 'v1.2.0', answer({ ok: false, status: 403 }))).rejects.toThrow('403');
  });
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
    const { outputs } = await plan({ cwd: repo, askStore, askRelease: passed });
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
    const { outputs } = await plan({ cwd: repo, askStore: store(version), askRelease: passed });
    expect(outputs).toEqual({ release, tag: 'v1.2.0', sha, version: '1.2.0' });
  });
  it('takes the highest version, not the newest tag', async () => {
    git('tag', 'v1.10.0');
    commit();
    git('tag', 'v1.9.0');
    mainIsHere();
    const { outputs } = await plan({ cwd: repo, askStore: store('1.0.0'), askRelease: passed });
    expect(outputs.tag).toBe('v1.10.0');
  });

  it('leaves out a tag that is not on main', async () => {
    git('tag', 'v1.0.0');
    commit();
    git('tag', 'v1.1.0');
    const { outputs } = await plan({ cwd: repo, askStore: store(null), askRelease: passed });
    expect(outputs.tag).toBe('v1.0.0');
  });
  it('waits for release.yml to pass on the tag, and asks only for a tag that is newer', async () => {
    git('tag', 'v1.2.0');
    const askRelease = jest.fn(() => Promise.resolve(false));
    const waiting = await plan({ cwd: repo, askStore: store('1.1.0'), askRelease });
    expect(waiting.outputs.release).toBe('false');
    expect(askRelease).toHaveBeenCalledWith('v1.2.0');
    askRelease.mockClear();
    await plan({ cwd: repo, askStore: store('1.2.0'), askRelease });
    expect(askRelease).not.toHaveBeenCalled();
  });

  it('fails when the store cannot be asked', async () => {
    git('tag', 'v1.0.0');
    const askStore = () => Promise.reject(new Error('403 no permission'));
    await expect(plan({ cwd: repo, askStore, askRelease: passed })).rejects.toThrow('403 no permission');
  });
});
