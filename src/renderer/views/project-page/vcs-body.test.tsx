// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { ShellProject } from './shell-state';
import { renderVcsBody, shownTab } from './vcs-body';
import { resetVcs, refreshVcs } from './vcs-presence';
import { partly, unchecked } from '../../../../testing/stand-in';

const stand = vi.hoisted(() => ({
  call: { projectTab: vi.fn(), setProjectTab: vi.fn(), renderProjectGitWorkspace: vi.fn() },
  own: { renderGitCompareWindow: vi.fn(), renderGitFileWindow: vi.fn(), renderGitChangesWindow: vi.fn() },
}));
vi.mock('./shell-page', () => ({ call: stand.call }));
vi.mock('./shell-calls', () => ({ own: stand.own }));

const project = partly<ShellProject>({ id: 'p1', root: '/p', folders: [] });
const body = document.createElement('div');

beforeEach(() => {
  vi.clearAllMocks();
  resetVcs();
});

describe('the body of the Git and Mercurial tabs', () => {
  it('draws the workspace or the window, scoped on the Mercurial tab', () => {
    renderVcsBody(project, body, { tab: 'git', win: null });
    expect(stand.call.renderProjectGitWorkspace).toHaveBeenLastCalledWith(project, body);
    for (const [win, draw] of [
      ['compare', stand.own.renderGitCompareWindow],
      ['file', stand.own.renderGitFileWindow],
      ['changes', stand.own.renderGitChangesWindow],
    ] as const) {
      renderVcsBody(project, body, { tab: 'hg', win: unchecked({ [win]: {} }) });
      expect(draw).toHaveBeenLastCalledWith({ ...project, id: 'hg:p1' }, body);
    }
  });

  it('moves off a tab the project lost, and keeps that', async () => {
    stand.call.projectTab.mockReturnValue('git');
    expect(shownTab(project)).toBe('git');
    expect(stand.call.setProjectTab).not.toHaveBeenCalled();
    Object.assign(window, { api: { getProjectVcs: () => Promise.resolve({ ok: true, git: false, hg: true }) } });
    await refreshVcs(project);
    expect(shownTab(project)).toBe('hg');
    expect(stand.call.setProjectTab).toHaveBeenCalledWith(project, 'hg');
  });
});
