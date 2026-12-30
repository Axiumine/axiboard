// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The sessions split in one page, in the sidebar's drawers as they are drawn: a heading with the name of the
// session at the top left of the page, its sessions indented under it, the heading's two buttons, a folded
// group, and the drag of Pinned around a group. The page's other functions are the golden tests' World.
import { act, fireEvent, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { NOW, createWorld } from '../../../../testing/golden/r20a/list-world';
import type { World } from '../../../../testing/golden/r20a/list-world';
import type { TileNode } from '../tiles/tile-layout-model';
import { refreshProjectDrawers } from './drawers-render';
import { setListEnv } from './list-env';
import type { ListEnv } from './list-env';
import { renderProjectList } from './list-render';
import { foldSplit, splitFolded } from './split-folds';
import { first } from '../../../../testing/must';
import { unchecked } from '../../../../testing/stand-in';
import { wireProjectPage } from '../../app/wire/project-page';
import { wireProjects } from '../../app/wire/projects';

wireProjectPage();
wireProjects();

let world: World;
let before: ListEnv;
let layouts: Record<string, string[]>;

const tree = (ids: string[]): TileNode => ids.slice(1).reduce<TileNode>((a, id) => ({ split: 'row', ratio: 0.5, a, b: { session: id } }), { session: ids[0] ?? '' });

/** The sidebar's list with these drawers open, its pages split as `split` says ({ layout id: sessions, top left first }). */
function show(split: Record<string, string[]>, ui: Record<string, unknown> = { expandedProjects: { p3: true } }): void {
  layouts = split;
  Object.assign(world.projectsUi, ui);
  act(() => {
    renderProjectList();
  });
}
const groupOf = (name: string): HTMLElement => screen.getByRole('group', { name: `Split: ${name}` });
const rowsIn = (element: ParentNode): (string | undefined)[] => [...element.querySelectorAll<HTMLElement>('.pane-session')].map((row) => row.dataset.sessionId);
const drawer = (): HTMLElement => first(document, '.proj-drawer');
const opened = (): unknown[] => world.effects.filter((e) => unchecked<{ name: string }>(e).name === 'selectSession').map((e) => unchecked<{ args: unknown[] }>(e).args[0]);

beforeEach(() => {
  vi.useFakeTimers({ now: NOW, toFake: ['Date'] });
  world = createWorld(document);
  sessionStorage.clear();
  Object.assign(world, { splitLayouts: () => Object.entries(layouts).map(([id, ids]) => ({ id, tree: tree(ids) })) });
  before = setListEnv(unchecked<ListEnv>(world));
});
afterEach(() => {
  setListEnv(before);
  document.body.replaceChildren();
  vi.useRealTimers();
});

test('the sessions of a page are under the name of the one at its top left, the first one too', () => {
  show({ L1: ['c16', 'c15'] });
  const group = groupOf('Work on c16');
  expect(rowsIn(group)).toEqual(['c16', 'c15']);
  expect(within(group).getByText('2')).toHaveClass('pane-split-count');
  // It is a group of Now, where one of them runs; its heading is not a section's.
  expect(group.previousElementSibling).toHaveTextContent('Now2');
  expect(group.querySelector('.pane-sec')).toBeNull();
});

test('a list without a split has no group', () => {
  show({});
  expect(screen.queryByRole('group')).toBeNull();
});

test('the name follows the page: another pane at the top left, then one session alone', () => {
  show({ L1: ['c16', 'c15'] });
  layouts = { L1: ['c15', 'c16'] };
  act(() => {
    refreshProjectDrawers();
  });
  expect(rowsIn(groupOf('Work on c15'))).toEqual(['c15', 'c16']);
  layouts = {};
  act(() => {
    refreshProjectDrawers();
  });
  expect(screen.queryByRole('group')).toBeNull();
  expect(rowsIn(drawer())).toContain('c16');
});

test('its arrow folds it and opens it again; folded, it says what its sessions are doing', () => {
  show({ L1: ['c16', 'c15'] });
  const rows = (): HTMLElement => first(groupOf('Work on c16'), '.pane-split-rows');
  expect(groupOf('Work on c16').querySelector('.proj-dot')).toBeNull();
  fireEvent.click(screen.getByRole('button', { name: 'Hide the sessions of Work on c16' }));
  expect(rows()).not.toBeVisible();
  expect(groupOf('Work on c16').querySelector('.proj-dot')).toHaveClass('running');
  expect(splitFolded('L1')).toBe(true);

  const unfold = screen.getByRole('button', { name: 'Show the sessions of Work on c16' });
  expect(unfold).toHaveAttribute('aria-expanded', 'false');
  fireEvent.click(unfold);
  expect(rows()).toBeVisible();
  expect(splitFolded('L1')).toBe(false);
});

test('folded, a page whose sessions do nothing has no dot, and the one on screen keeps its mark', () => {
  foldSplit('L1', true);
  foldSplit('L2', true);
  show({ L1: ['c1', 'c2'], L2: ['c3', 'c4'] });
  expect(groupOf('Work on c1').querySelector('.proj-dot')).toBeNull();
  expect(groupOf('Work on c1').querySelector('.here')).toBeNull();
  world.activeSessionId = 'c2';
  act(() => {
    refreshProjectDrawers();
  });
  expect(groupOf('Work on c1').querySelector('.pane-split-head')).toHaveClass('here');
  expect(groupOf('Work on c3').querySelector('.here')).toBeNull();
});

test('a click on the name shows the page, with the session on screen, or the first that runs', () => {
  show({ L1: ['c16', 'c15'] });
  fireEvent.click(screen.getByRole('button', { name: 'Work on c16' }));
  expect(opened()).toEqual(['<session c15>']);
  world.activeSessionId = 'c16';
  fireEvent.click(screen.getByRole('button', { name: 'Work on c16' }));
  expect(opened()).toEqual(['<session c15>', '<session c16>']);
});

test('a long section is never cut in the middle of a group', () => {
  // "Older" has twelve sessions, and shows eight.
  show({ L1: ['c8', 'c9', 'c10'] });
  expect(rowsIn(groupOf('Work on c8'))).toEqual(['c8', 'c9', 'c10']);
  expect(screen.getByRole('button', { name: '+ 2 older' })).toBeInTheDocument();
});

test('in Pinned only the starred sessions are dragged, and a folded group keeps its place in the order', () => {
  foldSplit('L1', true);
  show({ L1: ['c15', 'c14'] });
  const ordered = [...drawer().querySelectorAll<HTMLElement>('[data-order-group]')];
  expect(ordered.map((row) => [row.dataset.orderGroup, row.dataset.orderId])).toEqual([
    ['pinned:p3', 'c14'],
    ['pinned:p3', 'c13'],
  ]);
  expect(rowsIn(groupOf('Work on c15'))).toEqual(['c15', 'c14']);
});

test('outside every project the sessions of a page are a group too, with the newest ones when one of them is', () => {
  // The folder has thirteen sessions, and shows four: m1 is the newest, m13 the oldest.
  show({ L1: ['m13', 'm1'] }, { expandedProjects: {}, otherOpen: true });
  expect(rowsIn(groupOf('Work on m13'))).toEqual(['m13', 'm1']);
  expect(rowsIn(drawer()).filter((id) => id?.startsWith('m'))).toEqual(['m2', 'm3', 'm4', 'm13', 'm1']);
  fireEvent.click(screen.getByRole('button', { name: '+ 8 older' }));
  expect(rowsIn(drawer()).filter((id) => id?.startsWith('m'))).toHaveLength(13);
});
