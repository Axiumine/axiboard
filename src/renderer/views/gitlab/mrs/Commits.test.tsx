// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The commits tab of a merge request's page.
import { fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { commit, ctxOf, makeCtl, setUpWorld, tearDownWorld } from '../../../../../testing/gitlab-mrs-kit';
import type { World } from '../../../../../testing/gitlab-mrs-kit';
import { Commits } from './Commits';
import * as controller from './mr-controller';

let world: World;
beforeEach(() => {
  world = setUpWorld();
});
afterEach(() => {
  tearDownWorld();
  vi.restoreAllMocks();
});

test('lists the commits with who wrote them, and a short id that opens the commit on GitLab', () => {
  const ctx = ctxOf(makeCtl().ctl);
  ctx.detail.commits.data = [commit('aaaa1111bbbb'), commit('cccc2222dddd', { url: null })];
  const { container } = render(<Commits ctx={ctx} />);
  expect([...container.querySelectorAll('.pr-commit-title')].map((title) => title.textContent)).toEqual(['Commit aa', 'Commit cc']);
  expect(container.querySelector('.pr-commit-meta')?.textContent).toContain('Ann');
  fireEvent.click(screen.getByRole('button', { name: 'aaaa1111' }));
  expect(world.api.openExternal).toHaveBeenCalledWith('https://gitlab.com/c/aaaa1111bbbb');
  expect(container.querySelectorAll('button.pr-sha')).toHaveLength(1);
  expect(container.querySelector('span.pr-sha')?.textContent).toBe('cccc2222');
});

test('with none says so, while reading says so, and a failure offers to try again; a cut list points to GitLab', () => {
  const ctx = ctxOf(makeCtl().ctl);
  ctx.detail.commits.data = [];
  expect(render(<Commits ctx={ctx} />).container.textContent).toContain('No commits.');
  const reading = ctxOf(makeCtl().ctl, { detail: { tab: 'commits' } });
  expect(render(<Commits ctx={reading} />).container.textContent).toContain('Reading commits…');
  const load = vi.spyOn(controller, 'loadPart').mockResolvedValue(undefined);
  const failed = ctxOf(makeCtl().ctl);
  failed.detail.commits.error = 'Gone';
  render(<Commits ctx={failed} />);
  fireEvent.click(screen.getByRole('button', { name: 'Try again' }));
  expect(load).toHaveBeenCalledWith(failed.ctl, 12, 'commits');
  const cut = ctxOf(makeCtl().ctl);
  Object.assign(cut.detail.commits, { data: [commit('aaaa1111bbbb')], truncated: true });
  render(<Commits ctx={cut} />);
  fireEvent.click(screen.getByRole('button', { name: 'Open all on GitLab' }));
  expect(world.api.openExternal).toHaveBeenCalledWith(`${cut.head.url}/commits`);
});
