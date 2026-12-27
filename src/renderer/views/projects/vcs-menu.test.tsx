// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { afterEach, describe, expect, it, vi } from 'vitest';
import { refreshVcs, resetVcs } from '../project-page/vcs-presence';
import type { PProject } from './types';
import { vcsMenuItems } from './vcs-menu';
import { partly, unchecked } from '../../../../testing/stand-in';

const alerted = vi.hoisted(() => vi.fn<(message: string) => void>());
vi.mock('../../ui/overlay-target', () => ({ alertOnTarget: alerted }));

const project = partly<PProject>({ id: 'p1', root: '/p', folders: [] });
const tabItem = (_project: PProject, tab: string) => ({ label: tab });
const labels = () => vcsMenuItems(project, tabItem).map((item) => (item && typeof item === 'object' && 'label' in item ? item.label : ''));

async function presence(answer: object, init: unknown = { ok: true }) {
  const initProjectFolderGit = vi.fn(() => Promise.resolve(init));
  Object.assign(window, { api: { getProjectVcs: () => Promise.resolve({ ok: true, ...answer }), initProjectFolderGit } });
  await refreshVcs(project, { force: true });
  return initProjectFolderGit;
}

afterEach(() => {
  resetVcs();
  alerted.mockReset();
});

async function clickInit() {
  const first = unchecked<{ onClick: () => void }>(vcsMenuItems(project, tabItem)[0]);
  first.onClick();
  await new Promise((resolve) => setTimeout(resolve, 0));
}

describe('the Git and Mercurial entries of a project menu', () => {
  it('lists the tabs the project has', async () => {
    await presence({ git: true, hg: false });
    expect(labels()).toEqual(['git']);
    await presence({ git: true, hg: true });
    expect(labels()).toEqual(['git', 'hg']);
  });

  it('offers git init to a project without Git, and says why it failed', async () => {
    const init = await presence({ git: false, hg: true });
    expect(labels()).toEqual(['Initialize Git in the project folder', 'hg']);
    await clickInit();
    expect(init).toHaveBeenCalledWith('p1');
    expect(alerted).not.toHaveBeenCalled();
    await presence({ git: false, hg: false }, { ok: false, error: 'no folder' });
    await clickInit();
    await presence({ git: false, hg: false }, null);
    await clickInit();
    expect(alerted.mock.calls).toEqual([['no folder'], ['git init failed']]);
  });
});
