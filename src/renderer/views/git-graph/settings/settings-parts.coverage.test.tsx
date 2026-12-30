// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The small parts of the Git Graph's settings: the notes the drawer grows after it is drawn, the Start / End Code Review
// button, and the install functions of the settings, the menus, the dialogs, the compare and the whole tab.
// Run: npx vitest run src/renderer/views/git-graph/settings/settings-parts.coverage.test.tsx
import { act, fireEvent, render, screen } from '@testing-library/react';
import type { ReactElement } from 'react';
import { afterEach, expect, test, vi } from 'vitest';

const review = vi.hoisted(() => ({ end: vi.fn(), start: vi.fn(), keyFor: vi.fn((): string | null => 'commit-1') }));
vi.mock('./settings', async (original) => ({
  ...(await original<object>()),
  gitGraphEndCodeReview: review.end,
  gitGraphStartCodeReview: review.start,
  gitGraphCodeReviewKeyFor: review.keyFor,
}));

import { AdvancedError, gitGraphAddDrawerNote, gitGraphAdvancedError, gitGraphResetDrawerNotes, gitGraphSetAdvancedError } from './DrawerNotes';
import { GitGraphCodeReviewControls } from './CodeReviewControls';
import { GgDrawContext } from '../root';
import type { GgDraw } from '../root';
import { installGitGraphSettings, GIT_GRAPH_SETTINGS_GLOBALS, GIT_GRAPH_SETTINGS_VALUES } from './island';
import { installGitGraphMenus, GIT_GRAPH_MENUS_GLOBALS } from '../menus/island';
import { installGitGraphDialogs } from '../dialogs/island';
import { installGitGraphDialogsIn } from '../dialogs/legacy-page';
import { installGitGraphCompare } from '../compare/island';
import { installGitGraph } from '../island';
import { installGitGraphParts } from '../parts-island';
import { callLoosely } from '../../../../../testing/git-graph/kit';
import { stateWith } from '../../../../../testing/git-graph/state-with';
import { wireGitGraph } from '../../../app/wire/git-graph';
import { wireProjectPage } from '../../../app/wire/project-page';

wireProjectPage();

wireGitGraph();

const drawers: HTMLElement[] = [];

afterEach(() => {
  for (const host of drawers.splice(0)) gitGraphResetDrawerNotes(host);
  review.end.mockClear();
  review.start.mockClear();
  review.keyFor.mockReturnValue('commit-1');
  document.body.replaceChildren();
});

const drawer = (): HTMLElement => {
  const host = document.body.appendChild(document.createElement('div'));
  drawers.push(host);
  return host;
};

test('an export note is added after the drawer is drawn, and the next one after it', () => {
  const host = drawer();
  gitGraphAddDrawerNote(host, { className: 'gg-note', text: 'Exported to a.json' });
  expect(host.querySelectorAll('.gg-note')).toHaveLength(1);
  gitGraphAddDrawerNote(host, { className: 'gg-note', text: 'Exported again' });
  expect([...host.querySelectorAll('.gg-note')].map((note) => note.textContent)).toEqual(['Exported to a.json', 'Exported again']);
});

test('a stand-in for the drawer that is not an element has nowhere to draw a note', () => {
  const standIn = { nodeType: 9 };
  expect(() => {
    callLoosely(gitGraphAddDrawerNote, standIn, { className: 'gg-note', text: 'lost' });
  }).not.toThrow();
  expect(callLoosely(gitGraphAdvancedError, standIn)).toBeNull();
});

test('a drawer drawn again starts without its notes, and one with none to take away is left as it is', () => {
  const host = drawer();
  gitGraphResetDrawerNotes(host);
  gitGraphAddDrawerNote(host, { className: 'gg-note', text: 'one' });
  gitGraphSetAdvancedError(host, 'bad json');
  gitGraphResetDrawerNotes(host);
  expect(host.querySelector('.gg-note')).toBeNull();
  expect(gitGraphAdvancedError(host)).toBeNull();
});

test('a drawer whose content was replaced by someone else lets its note root go without failing', () => {
  const host = drawer();
  gitGraphAddDrawerNote(host, { className: 'gg-note', text: 'one' });
  host.replaceChildren();
  // React reports the failed removal to the window as well: it is expected here.
  const expected = (event: Event): void => {
    event.preventDefault();
  };
  window.addEventListener('error', expected);
  try {
    expect(() => {
      gitGraphResetDrawerNotes(host);
    }).not.toThrow();
  } finally {
    window.removeEventListener('error', expected);
  }
});

test('the parse error shows under the Advanced textarea while there is one, and goes when it is cleared', () => {
  const host = drawer();
  const view = render(<AdvancedError host={host} />);
  expect(view.container.textContent).toBe('');
  act(() => {
    gitGraphSetAdvancedError(host, 'Could not parse: x');
  });
  expect(view.container.querySelector('#gg-pref-advanced-error')?.textContent).toBe('Could not parse: x');
  expect(gitGraphAdvancedError(host)).toBe('Could not parse: x');
  act(() => {
    gitGraphSetAdvancedError(host, null);
  });
  expect(view.container.textContent).toBe('');
  const none = render(<AdvancedError />);
  expect(none.container.textContent).toBe('');
});

function withDraw(state: object, ui: ReactElement): GgDraw {
  const ctx: GgDraw = { project: { id: 'p' }, state: stateWith(state), body: document.body, draw: 1 };
  render(<GgDrawContext.Provider value={ctx}>{ui}</GgDrawContext.Provider>);
  return ctx;
}

test('the code review button starts a review, and ends the one that is on', () => {
  const state = { detailsData: {}, codeReview: null };
  const ctx = withDraw(state, <GitGraphCodeReviewControls state={state} />);
  fireEvent.click(screen.getByRole('button', { name: 'Start Code Review' }));
  expect(review.start).toHaveBeenCalledWith(ctx.project, ctx.state, ctx.body);
  expect(review.end).not.toHaveBeenCalled();
  review.start.mockClear();
  ctx.state.codeReview = { key: 'commit-1', reviewedPaths: new Set(), startedAt: 1 };
  fireEvent.click(screen.getByRole('button', { name: 'Start Code Review' }));
  expect(review.end).toHaveBeenCalledWith(ctx.project, ctx.state, ctx.body);
  expect(review.start).not.toHaveBeenCalled();
});

test('the button says End Code Review while the review of the open record is on, and nothing when the record has no review', () => {
  const on = { detailsData: {}, codeReview: { key: 'commit-1', reviewedPaths: new Set<string>(), startedAt: 1 } };
  const view = render(<GitGraphCodeReviewControls state={on} />);
  expect(screen.getByRole('button', { name: 'End Code Review' })).toBeInTheDocument();
  view.unmount();
  review.keyFor.mockReturnValue(null);
  const none = render(<GitGraphCodeReviewControls state={on} />);
  expect(none.container.textContent).toBe('');
});

test('drawn as static markup, with no tab around it, the button does nothing', () => {
  const state = { detailsData: {}, codeReview: null };
  render(<GitGraphCodeReviewControls state={state} />);
  fireEvent.click(screen.getByRole('button', { name: 'Start Code Review' }));
  expect(review.start).not.toHaveBeenCalled();
  expect(review.end).not.toHaveBeenCalled();
});

test('the install functions of the parts publish nothing the page still reads by name', () => {
  expect(GIT_GRAPH_SETTINGS_GLOBALS).toEqual([]);
  expect(GIT_GRAPH_SETTINGS_VALUES).toEqual([]);
  expect(GIT_GRAPH_MENUS_GLOBALS).toEqual([]);
  for (const install of [installGitGraphSettings, installGitGraphMenus, installGitGraphDialogs, installGitGraphCompare, installGitGraph, installGitGraphParts]) {
    expect(() => {
      install();
    }).not.toThrow();
  }
});

test('a window of a test page is given the dialogs under their old global names', () => {
  const win: Record<string, unknown> = {};
  installGitGraphDialogsIn(win);
  expect(typeof win.gitGraphShowAddTagDialog).toBe('function');
  expect(typeof win.gitGraphOpenDialog).toBe('function');
});
