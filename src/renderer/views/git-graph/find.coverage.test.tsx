// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The Git Graph's Find widget (find.tsx): drawn with and without a tab around it, typing, stepping, the case and details
// options, closing it, marking the matches in the rows, and the settings toggle.
// Run: npx vitest run src/renderer/views/git-graph/find.coverage.test.tsx
import { act, fireEvent, render } from '@testing-library/react';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';

const mocks = vi.hoisted(() => ({ paint: vi.fn(), openDetails: vi.fn() }));
vi.mock('./paint', () => ({ gitGraphPaint: mocks.paint }));
vi.mock('./details', () => ({ gitGraphOpenDetails: mocks.openDetails }));

import { pageDeps } from './page-deps';
import { GgFindWidget, gitGraphApplyFindHighlight, gitGraphFindDrawn, gitGraphFindRun, gitGraphFindStep, gitGraphToggleSettings } from './find';
import { GgDrawContext } from './root';
import type { GgProject, GgState } from './types';
import { first } from '../../../../testing/must';
import { firstOf } from '../../../../testing/git-graph/kit';
import { stateWith } from '../../../../testing/git-graph/state-with';
import { wireGitGraph } from '../../app/wire/git-graph';
import { wireProjectPage } from '../../app/wire/project-page';
import { wireShell } from '../../app/wire/shell';

wireProjectPage();
wireShell();

wireGitGraph();

const original = { ...pageDeps };
const project: GgProject = { id: 'p' };
const ROWS = [
  { hash: 'h0', subject: 'Add the cart', authorName: 'Ada' },
  { hash: 'h1', subject: 'Fix cart total', authorName: 'Grace' },
  { hash: 'h2', subject: 'Unrelated', authorName: 'Ada' },
];

function stateOf(extra: object = {}): GgState {
  return stateWith({ rows: ROWS, findOpen: true, findQuery: 'cart', findCaseSensitive: false, findAlsoOpenDetails: false, findMatches: [], findIndex: -1, ...extra });
}

function tabBody(rowCount = 3): HTMLElement {
  const body = document.body.appendChild(document.createElement('div'));
  const tbody = body.appendChild(document.createElement('div'));
  tbody.className = 'gg-tbody';
  for (let i = 0; i < rowCount; i++) {
    const row = tbody.appendChild(document.createElement('div'));
    row.dataset.rowIndex = String(i);
    row.scrollIntoView = vi.fn();
  }
  return body;
}

function widget(state: GgState, body: HTMLElement = tabBody()) {
  const ctx = { project, state, body, draw: 1 };
  const view = render(
    <GgDrawContext.Provider value={ctx}>
      <GgFindWidget state={state} />
    </GgDrawContext.Provider>,
    { container: body.appendChild(document.createElement('div')) },
  );
  return { view, ctx, body };
}

beforeEach(() => {
  mocks.paint.mockClear();
  mocks.openDetails.mockClear();
});
afterEach(() => {
  Object.assign(pageDeps, original);
  document.body.replaceChildren();
});

test('a closed Find widget draws nothing', () => {
  const view = render(<GgFindWidget state={stateOf({ findOpen: false })} />);
  expect(view.container.textContent).toBe('');
});

test('drawn with no tab around it, the widget shows the query and the options and does nothing when used', () => {
  const state = stateOf({ findQuery: undefined, findCaseSensitive: true, findAlsoOpenDetails: true, findMatches: [0, 1], findIndex: 1 });
  const { container } = render(<GgFindWidget state={state} />);
  expect(firstOf(container, '#gg-find-input', HTMLInputElement).value).toBe('');
  expect(container.querySelector('.gg-find-count')?.textContent).toBe('2/2');
  expect(firstOf(container, '#gg-find-case', HTMLInputElement).checked).toBe(true);
  expect(firstOf(container, '#gg-find-open-details', HTMLInputElement).checked).toBe(true);
  const input = firstOf(container, '#gg-find-input', HTMLInputElement);
  fireEvent.input(input, { target: { value: 'x' } });
  fireEvent.keyDown(input, { key: 'Enter' });
  fireEvent.click(first(container, '#gg-find-case'));
  fireEvent.click(first(container, '#gg-find-open-details'));
  for (const id of ['prev', 'next', 'close']) fireEvent.click(first(container, `#gg-find-${id}`));
  expect(state.findMatches).toEqual([0, 1]);
  expect(container.querySelector('#gg-find-input')).not.toBeNull();
});

test('typing searches the loaded rows, marks the matches and shows the count', () => {
  const state = stateOf();
  const { body } = widget(state);
  const input = firstOf(body, '#gg-find-input', HTMLInputElement);
  fireEvent.input(input, { target: { value: 'cart' } });
  expect(state.findMatches).toEqual([0, 1]);
  expect(state.findIndex).toBe(0);
  expect(state.findQuery).toBe('cart');
  expect(body.querySelector('.gg-find-count')?.textContent).toBe('1/2');
  fireEvent.input(input, { target: { value: 'nothing here' } });
  expect(state.findMatches).toEqual([]);
  expect(state.findIndex).toBe(-1);
  expect(body.querySelector('.gg-find-count')?.textContent).toBe('0/0');
});

test('Enter steps to the next match and Shift+Enter to the previous one, round the ends; other keys do nothing', () => {
  const state = stateOf({ findMatches: [0, 1], findIndex: 0 });
  const { body } = widget(state);
  const input = firstOf(body, '#gg-find-input', HTMLInputElement);
  fireEvent.keyDown(input, { key: 'Enter' });
  expect(state.findIndex).toBe(1);
  fireEvent.keyDown(input, { key: 'Enter' });
  expect(state.findIndex).toBe(0);
  fireEvent.keyDown(input, { key: 'Enter', shiftKey: true });
  expect(state.findIndex).toBe(1);
  fireEvent.keyDown(input, { key: 'a' });
  expect(state.findIndex).toBe(1);
  fireEvent.click(first(body, '#gg-find-prev'));
  expect(state.findIndex).toBe(0);
  fireEvent.click(first(body, '#gg-find-next'));
  expect(state.findIndex).toBe(1);
});

test('stepping with no match does nothing', () => {
  const state = stateOf({ findMatches: [], findIndex: -1 });
  const body = tabBody();
  gitGraphFindStep(project, state, body, 1);
  expect(state.findIndex).toBe(-1);
});

test('the case option searches again with what the box holds', () => {
  const state = stateOf({ findQuery: 'Cart' });
  const { body } = widget(state);
  const input = firstOf(body, '#gg-find-input', HTMLInputElement);
  input.value = 'Cart';
  fireEvent.click(first(body, '#gg-find-case'));
  expect(state.findCaseSensitive).toBe(true);
  expect(state.findMatches).toEqual([]);
  input.value = 'cart';
  fireEvent.click(first(body, '#gg-find-case'));
  expect(state.findCaseSensitive).toBe(false);
  expect(state.findMatches).toEqual([0, 1]);
});

test('with Also open details, the current match is opened as the selected commit', () => {
  const state = stateOf({ findAlsoOpenDetails: false });
  const { body } = widget(state);
  fireEvent.click(first(body, '#gg-find-open-details'));
  expect(state.findAlsoOpenDetails).toBe(true);
  fireEvent.input(firstOf(body, '#gg-find-input', HTMLInputElement), { target: { value: 'fix' } });
  expect(state.selectedHash).toBe('h1');
  expect(mocks.openDetails).toHaveBeenCalledWith(project, state, body, ROWS[1]);
});

test('the close button closes the widget and paints the tab again', () => {
  const state = stateOf();
  const { body } = widget(state);
  fireEvent.click(first(body, '#gg-find-close'));
  expect(state.findOpen).toBe(false);
  expect(mocks.paint).toHaveBeenCalledWith(project, state, body);
});

test('a match whose row is not on the page is not marked, and the current one is brought into view', () => {
  const state = stateOf({ findMatches: [0, 7, 1], findIndex: 2 });
  const body = tabBody(3);
  gitGraphApplyFindHighlight(project, state, body);
  const rows = body.querySelectorAll<HTMLElement>('.gg-tbody > div');
  expect(rows.item(1).scrollIntoView).toHaveBeenCalledWith({ block: 'nearest' });
  expect(rows.item(0).scrollIntoView).not.toHaveBeenCalled();
});

test('after a draw the open widget takes the focus, and a tab without it is left alone', () => {
  const state = stateOf();
  const { body } = widget(state);
  gitGraphFindDrawn(state, body);
  expect(document.activeElement).toBe(body.querySelector('#gg-find-input'));
  expect(() => {
    gitGraphFindDrawn(state, document.createElement('div'));
  }).not.toThrow();
});

test('with several repositories the name of the repository counts in the search too', () => {
  const state = stateOf({
    rows: [
      { hash: 'x1', subject: 'a', repoPath: '/work/shop' },
      { hash: 'x2', subject: 'b', repoPath: '/work/api' },
    ],
    repositories: [{ path: '/work/shop', label: 'Storefront' }, { path: '/work/api' }],
  });
  const input = document.createElement('input');
  input.value = 'storefront';
  gitGraphFindRun(project, state, tabBody(2), input);
  expect(state.findMatches).toEqual([0]);
});

test('a search with no loaded rows finds nothing', () => {
  const state = stateOf({ rows: [] });
  const body = tabBody(0);
  const input = document.createElement('input');
  input.value = 'x';
  gitGraphFindRun(project, state, body, input);
  expect(state.findMatches).toEqual([]);
});

test("the settings toggle opens the drawer, and closing it hides the drawer's element", () => {
  const draw = vi.fn();
  pageDeps.gitGraphRenderSettingsDrawer = draw;
  const state = stateOf({ settingsOpen: false });
  const body = document.body.appendChild(document.createElement('div'));
  body.innerHTML = '<div id="gg-settings-drawer" style="display: block"></div>';
  act(() => {
    gitGraphToggleSettings(project, state, body);
  });
  expect(state.settingsOpen).toBe(true);
  expect(draw).toHaveBeenCalledWith(project, state, body);
  act(() => {
    gitGraphToggleSettings(project, state, body);
  });
  expect(state.settingsOpen).toBe(false);
  expect(first(body, '#gg-settings-drawer').style.display).toBe('none');
  expect(() => {
    gitGraphToggleSettings(project, state, document.createElement('div'));
    gitGraphToggleSettings(project, state, document.createElement('div'));
  }).toThrow();
});
