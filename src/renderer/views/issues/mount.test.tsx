// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The Issues view as the Git tab calls it: the body's class, one tree for each body, and the tree a project leaves behind.
import { act } from 'react';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { flush, setUpWorld, tearDownWorld } from '../../../../testing/issues-kit';
import { isMounted, mountIsland, unmountIsland } from '../../app/mount';
import { ISSUES_BODY_CLASS, renderProjectIssuesTab } from './mount';

vi.mock('../../app/mount', async (importOriginal) => {
  const real = await importOriginal<typeof import('../../app/mount')>();
  return { ...real, mountIsland: vi.fn(real.mountIsland), unmountIsland: vi.fn(real.unmountIsland) };
});

beforeEach(() => {
  setUpWorld();
});
afterEach(() => {
  tearDownWorld();
  vi.clearAllMocks();
  document.body.innerHTML = '';
});

const newBody = (): HTMLElement => document.body.appendChild(document.createElement('div'));

async function draw(project: string, body: HTMLElement): Promise<void> {
  act(() => {
    renderProjectIssuesTab({ id: project }, body);
  });
  await flush();
}

describe('the body', () => {
  test('gets the classes of the Issues view and the view drawn in it', async () => {
    const body = newBody();
    await draw('mount-a', body);
    expect(body.className).toBe(ISSUES_BODY_CLASS);
    expect(body.querySelector('#iss-list')).not.toBeNull();
    expect(mountIsland).toHaveBeenCalledWith(body, expect.anything(), { sync: true });
  });

  test('a body drawn into again keeps its tree', async () => {
    const body = newBody();
    await draw('mount-b', body);
    await draw('mount-b', body);
    expect(unmountIsland).not.toHaveBeenCalledWith(body);
    expect(isMounted(body)).toBe(true);
    expect(mountIsland).toHaveBeenCalledTimes(2);
    expect(vi.mocked(mountIsland).mock.calls.every(([where]) => where === body)).toBe(true);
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

  test("another project's tree stays while its body is on the page", async () => {
    const other = newBody();
    const mine = newBody();
    await draw('mount-d', other);
    await draw('mount-e', mine);
    expect(unmountIsland).not.toHaveBeenCalledWith(other);
    expect(isMounted(other)).toBe(true);
    expect(isMounted(mine)).toBe(true);
  });

  test("another project's tree is retired once its body has left the page", async () => {
    const gone = newBody();
    const mine = newBody();
    await draw('mount-f', gone);
    gone.remove();
    await draw('mount-g', mine);
    expect(unmountIsland).toHaveBeenCalledWith(gone);
    expect(isMounted(gone)).toBe(false);
    expect(isMounted(mine)).toBe(true);
    // The project that left is not asked about again.
    vi.mocked(unmountIsland).mockClear();
    await draw('mount-g', mine);
    expect(unmountIsland).not.toHaveBeenCalledWith(gone);
  });
});
