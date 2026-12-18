// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The GitLab tab as the project page calls it: the body's class, one tree for each body, and the tree a project leaves behind.
import { act } from 'react';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { flush, setUpWorld, tearDownWorld } from '../../../../testing/gitlab-kit';
import { isMounted, mountIsland, unmountIsland } from '../../app/mount';
import { GITLAB_BODY_CLASS, renderGitlabTab } from './mount';

vi.mock('../../app/mount', async (importOriginal) => {
  const real = await importOriginal<typeof import('../../app/mount')>();
  return { ...real, mountIsland: vi.fn(real.mountIsland), unmountIsland: vi.fn(real.unmountIsland) };
});

beforeEach(() => { setUpWorld(); });
afterEach(() => {
  tearDownWorld();
  vi.clearAllMocks();
  document.body.innerHTML = '';
});

const newBody = (): HTMLElement => document.body.appendChild(document.createElement('div'));

async function draw(project: string, body: HTMLElement): Promise<void> {
  act(() => { renderGitlabTab({ id: project }, body); });
  await flush();
}

describe('the body', () => {
  test('gets the classes of the GitLab tab and the view drawn in it', async () => {
    const body = newBody();
    await draw('mount-a', body);
    expect(body.className).toBe(GITLAB_BODY_CLASS);
    expect(body.querySelector('#gitlab-view')).not.toBeNull();
    expect(mountIsland).toHaveBeenCalledWith(body, expect.anything(), { sync: true });
  });

  test('a body drawn into again keeps its tree', async () => {
    const body = newBody();
    await draw('mount-b', body);
    await draw('mount-b', body);
    expect(unmountIsland).not.toHaveBeenCalledWith(body);
    expect(isMounted(body)).toBe(true);
  });
});

describe('the trees left behind', () => {
  test('a project drawn into a new body retires the tree of its old one', async () => {
    const old = newBody();
    const fresh = newBody();
    await draw('mount-c', old);
    await draw('mount-c', fresh);
    expect(unmountIsland).toHaveBeenCalledWith(old);
    expect(isMounted(old)).toBe(false);
    expect(isMounted(fresh)).toBe(true);
  });

  test('another project\'s tree stays while its body is on the page, and is retired once it has left', async () => {
    const other = newBody();
    const mine = newBody();
    await draw('mount-d', other);
    await draw('mount-e', mine);
    expect(isMounted(other)).toBe(true);
    other.remove();
    await draw('mount-f', newBody());
    expect(unmountIsland).toHaveBeenCalledWith(other);
    expect(isMounted(other)).toBe(false);
  });
});
