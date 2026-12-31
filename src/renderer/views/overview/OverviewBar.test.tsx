// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Run: npx vitest run src/renderer/views/overview/OverviewBar.test.tsx
import { cleanup, fireEvent, render } from '@testing-library/react';
import { afterEach, expect, test } from 'vitest';
import { OverviewBar } from './OverviewBar';
import { OverviewPanel } from './OverviewPanel';
import type { OverviewPanelProps } from './OverviewPanel';
import { must } from '../../../../testing/must';

const props: OverviewPanelProps = {
  statusFilters: [['all', 'All statuses']],
  pinFilters: [['all', 'Pinned or not']],
  periods: [['any', 'Any time']],
  layouts: [['grid-fit', 'Grid']],
  sorts: [['activity', 'Recent activity']],
  groups: [['none', 'None']],
  clis: [['claude', 'Claude Code']],
  place: { all: 'All places', projects: [['project:1', 'Fernwood Shop']], folders: [] },
  agents: [['a1', 'Reviewer']],
  limits: { n: ['1', '9'], cols: ['1', '9'], rows: ['1', '9'], cardWidth: ['100', '900'], cardHeight: ['100', '900'] },
};

afterEach(cleanup);

/** The controls the controller reaches, by their classes. */
const controls = (root: Element) =>
  [...root.querySelectorAll('input, select, button, .ovp-seg, .ovp-clis, .ovp-results')]
    .map((control) => [...control.classList].find((name) => name.startsWith('ovp-')) ?? '')
    .filter((name) => name && name !== 'ovp-new' && name !== 'ovp-number' && name !== 'ovp-link' && name !== 'ovp-btn')
    .toSorted((a, b) => a.localeCompare(b));

test('the page has every control of the column, but its New session', () => {
  const column = controls(render(<OverviewPanel {...props} />).container);
  cleanup();
  const bar = render(<OverviewBar {...props} />).container;
  expect(controls(bar)).toEqual(column);
  expect(bar.querySelector('.ovp-new')).toBeNull();
});

test('a menu closes on a click elsewhere and on Escape, which goes no further', () => {
  const heard: string[] = [];
  const { container } = render(<OverviewBar {...props} />);
  const menu = container.querySelector<HTMLDetailsElement>('.ovp-view-menu');
  if (!menu) throw new Error('no View menu');
  const note = () => heard.push('escape');
  document.addEventListener('keydown', note);
  menu.open = true;
  fireEvent.mouseDown(must(menu.querySelector('.ovp-resort')));
  expect(menu.open).toBe(true);
  fireEvent.mouseDown(document.body);
  expect(menu.open).toBe(false);
  menu.open = true;
  fireEvent.keyDown(must(menu.querySelector('.ovp-resort')), { key: 'Escape' });
  expect(menu.open).toBe(false);
  expect(heard).toEqual([]);
  fireEvent.keyDown(menu, { key: 'Escape' });
  expect(heard).toEqual(['escape']);
  document.removeEventListener('keydown', note);
});
