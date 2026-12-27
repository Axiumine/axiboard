// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// GitLab's controller: what it reads when the tab shows, when it reads again, the folder and the remote
// picked, and a status that cannot be read.
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { flush, PATH, PROJECT, ready, setUpWorld, target, tearDownWorld } from '../../../../testing/gitlab-kit';
import type { World } from '../../../../testing/gitlab-kit';
import { GitlabController, STATUS_STALE_MS } from './controller';
import { pageDeps } from './page-deps';

let world: World;
beforeEach(() => {
  world = setUpWorld();
});
afterEach(() => {
  tearDownWorld();
  vi.useRealTimers();
});

describe('opening', () => {
  test("reads the repositories once, then the shown one's status", async () => {
    const ctl = new GitlabController(PROJECT);
    expect(ctl.ready).toBe(false);
    await ctl.open();
    expect(ctl.ready).toBe(true);
    expect(ctl.state.repositories).toEqual([{ path: PATH }]);
    expect(world.api.getGitlabStatus).toHaveBeenCalledTimes(1);
    expect(ctl.repoStatus(PATH).status).toEqual(ready());
    await ctl.open();
    expect(world.api.getGitlabStatus).toHaveBeenCalledTimes(1);
  });

  test('reads the repositories again when the folders of the project changed', async () => {
    const ctl = new GitlabController(PROJECT);
    await ctl.open();
    world.repositories.push({ path: '/code/gadgets' });
    await ctl.open();
    expect(ctl.state.repositories?.map((repo) => repo.path)).toEqual([PATH, '/code/gadgets']);
  });

  test('a list of folders that could not be read is as none', async () => {
    pageDeps.loadRepositories = () => Promise.resolve();
    const ctl = new GitlabController(PROJECT);
    await ctl.open();
    expect(ctl.selectedRepo()).toBeNull();
    expect(world.api.getGitlabStatus).not.toHaveBeenCalled();
  });

  test('reads nothing for a folder that is no repository', async () => {
    world.repositories[0] = { path: PATH, git: false };
    await new GitlabController(PROJECT).open();
    expect(world.api.getGitlabStatus).not.toHaveBeenCalled();
  });

  test('takes the first repository when the one picked is gone, and none when there is none', async () => {
    const ctl = new GitlabController(PROJECT);
    ctl.state.selectedRepo = '/gone';
    await ctl.open();
    expect(ctl.selectedRepo()?.path).toBe(PATH);
    world.repositories.length = 0;
    const empty = new GitlabController({ id: 'p2' });
    await empty.open();
    expect(empty.selectedRepo()).toBeNull();
    await empty.loadShown();
  });
});

describe('reading again', () => {
  test('waits a minute for a status that is ready, and reads again after it', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    const ctl = new GitlabController(PROJECT);
    await ctl.open();
    vi.setSystemTime(Date.now() + STATUS_STALE_MS - 1);
    await ctl.loadShown();
    expect(world.api.getGitlabStatus).toHaveBeenCalledTimes(1);
    vi.setSystemTime(Date.now() + 2);
    await ctl.loadShown();
    expect(world.api.getGitlabStatus).toHaveBeenCalledTimes(2);
  });

  test('does not wait for a status that was not ready', async () => {
    world.api.getGitlabStatus.mockResolvedValue({ state: 'signed-out', target: target(), hosts: [], error: 'Sign in' });
    const ctl = new GitlabController(PROJECT);
    await ctl.open();
    await ctl.loadShown();
    expect(world.api.getGitlabStatus).toHaveBeenCalledTimes(2);
  });

  test('does not read a repository twice at once', async () => {
    let finish: (value: unknown) => void = () => {};
    world.api.getGitlabStatus.mockReturnValue(
      new Promise((resolve) => {
        finish = resolve;
      }),
    );
    const ctl = new GitlabController(PROJECT);
    const opening = ctl.open();
    await flush();
    await ctl.loadShown();
    expect(world.api.getGitlabStatus).toHaveBeenCalledTimes(1);
    expect(ctl.repoStatus(PATH).loading).toBe(true);
    finish(ready());
    await opening;
    expect(ctl.repoStatus(PATH).loading).toBe(false);
  });

  test('says a status that cannot be read, with its reason', async () => {
    world.api.getGitlabStatus.mockRejectedValue(new Error('the channel is gone'));
    const ctl = new GitlabController(PROJECT);
    await ctl.open();
    expect(ctl.repoStatus(PATH).status).toEqual({ state: 'failed', error: 'the channel is gone', code: 'glab-failed' });
    world.api.getGitlabStatus.mockRejectedValue(new Error(''));
    await ctl.load(PATH);
    expect(ctl.repoStatus(PATH).status).toMatchObject({ error: 'The GitLab status could not be read.' });
  });
});

describe('picking', () => {
  test('a repository is shown and read; a remote is kept for the folder and read with it', async () => {
    world.repositories.push({ path: '/code/gadgets' });
    const ctl = new GitlabController(PROJECT);
    await ctl.open();
    ctl.pickRepo('/code/gadgets');
    await flush();
    expect(ctl.selectedRepo()?.path).toBe('/code/gadgets');
    ctl.pickRemote('/code/gadgets', 'upstream');
    await flush();
    expect(world.api.getGitlabStatus).toHaveBeenLastCalledWith('p1', '/code/gadgets', { remote: 'upstream' });
    expect(new GitlabController(PROJECT).repoStatus('/code/gadgets').remote).toBe('upstream');
  });

  test('the listeners are told of a change, until they leave', () => {
    const ctl = new GitlabController(PROJECT);
    const heard = vi.fn();
    const leave = ctl.subscribe(heard);
    ctl.bump();
    expect(heard).toHaveBeenCalledTimes(1);
    expect(ctl.getVersion()).toBe(1);
    leave();
    ctl.bump();
    expect(heard).toHaveBeenCalledTimes(1);
  });

  test('another view of the same project, with a controller of its own, does not ask glab again for a minute', async () => {
    await new GitlabController(PROJECT).open();
    await new GitlabController(PROJECT).open();
    expect(world.api.getGitlabStatus).toHaveBeenCalledTimes(1);
  });
});
