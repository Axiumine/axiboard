// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The list of pull requests (list.tsx), the cases its golden tests leave out: a row's copy button and its timer, the keys on a row, a
// title field with no text, the search line over a repository, a repository that could not be read, and the footer of several.
import '../../../../testing/pull-requests-page-setup';
import { act, cleanup, fireEvent, render } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import type { Mock } from 'vitest';
import type { PullRequest } from './list-helpers';
import type { MultiEntry, RepoData } from './list-helpers';
import { ListLiveProvider, PrError, PrMultiFooter, PrMultiList, PrRow, PrSearchStatus } from './list';
import type { ListLive, RowLive, ShownView } from './list';
import { first, instance } from '../../../../testing/must';
import { partly, unchecked } from '../../../../testing/stand-in';

const ICONS = { link: () => '<i data-i="link"></i>', check: () => '<i data-i="check"></i>', panel: () => '<i></i>', popOut: () => '<i></i>', globe: () => '<i></i>', pencil: () => '<i></i>', dots: () => '<i></i>', chevronRight: () => '<i></i>' };
const deps = { icons: ICONS };
const PR: PullRequest = { number: 7, title: 'Add widgets', url: 'https://github.com/acme/widgets/pull/7', state: 'OPEN', isDraft: false, author: 'dev-one', head: 'feature', base: 'main', viewerCanUpdate: true };

type LiveMocks = { [K in keyof RowLive]: Mock<RowLive[K]> };

function makeLive(): LiveMocks {
  return {
    toggle: vi.fn<RowLive['toggle']>(),
    merge: vi.fn<RowLive['merge']>(),
    more: vi.fn<RowLive['more']>(),
    copyUrl: vi.fn<RowLive['copyUrl']>(),
    openHere: vi.fn<RowLive['openHere']>(),
    openWindow: vi.fn<RowLive['openWindow']>(),
    openBrowser: vi.fn<RowLive['openBrowser']>(),
    editTitle: vi.fn<RowLive['editTitle']>(),
    titleInput: vi.fn<RowLive['titleInput']>(),
    saveTitle: vi.fn<RowLive['saveTitle']>(),
    cancelTitle: vi.fn<RowLive['cancelTitle']>(),
  };
}

beforeEach(() => {
  vi.useFakeTimers();
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

const row = (live: LiveMocks, extra: object = {}) => render(<PrRow pr={PR} deps={deps} live={live} {...extra} />);
const el = (selector: string): HTMLElement => first(document, selector);

describe('the copy button of a row', () => {
  test('it shows a check for a moment, a second click starts the moment over, and it goes back to the link', () => {
    const live = makeLive();
    row(live);
    const button = el('[data-act="copy-url"]');
    expect(button.querySelector('[data-i="link"]')).not.toBeNull();
    fireEvent.click(button);
    expect(live.copyUrl).toHaveBeenCalledTimes(1);
    expect(button.querySelector('[data-i="check"]')).not.toBeNull();
    expect(button.className).toContain('is-done');
    act(() => {
      vi.advanceTimersByTime(800);
    });
    fireEvent.click(button);
    act(() => {
      vi.advanceTimersByTime(800);
    });
    expect(button.className).toContain('is-done');
    act(() => {
      vi.advanceTimersByTime(500);
    });
    expect(button.querySelector('[data-i="link"]')).not.toBeNull();
    expect(button.className).not.toContain('is-done');
  });

  test('a row taken away while the check shows leaves nothing to fire', () => {
    const live = makeLive();
    const view = row(live);
    fireEvent.click(el('[data-act="copy-url"]'));
    view.unmount();
    expect(() => {
      vi.advanceTimersByTime(2000);
    }).not.toThrow();
  });

  test('a row with no handlers has a button that does nothing', () => {
    render(<PrRow pr={PR} deps={deps} />);
    fireEvent.click(el('[data-act="copy-url"]'));
    expect(el('[data-act="copy-url"]').className).not.toContain('is-done');
  });

  test('icons the page does not have are drawn as nothing', () => {
    render(<PrRow pr={PR} deps={{ icons: {} }} />);
    expect(el('[data-act="copy-url"]').innerHTML).toBe('');
  });
});

describe('the keys and clicks on a row', () => {
  test('Enter or Space on the row opens it; another key, or a key on something inside it, does not', () => {
    const live = makeLive();
    row(live);
    const line = el('.pr-row');
    fireEvent.keyDown(line, { key: 'Enter' });
    fireEvent.keyDown(line, { key: ' ' });
    expect(live.toggle).toHaveBeenCalledTimes(2);
    fireEvent.keyDown(line, { key: 'a' });
    fireEvent.keyDown(el('.pr-title'), { key: 'Enter' });
    expect(live.toggle).toHaveBeenCalledTimes(2);
  });

  test('a click on the row opens it; a click on the space around Merge, or on the title pencil, leaves it be', () => {
    const live = makeLive();
    row(live, { repo: { canWrite: true, mergeMethods: ['merge'] } });
    fireEvent.click(el('.pr-title'));
    expect(live.toggle).toHaveBeenCalledTimes(1);
    fireEvent.click(el('.pr-merge-wrap'));
    expect(live.toggle).toHaveBeenCalledTimes(1);
    fireEvent.click(el('[data-act="merge"]'));
    expect(live.merge).toHaveBeenCalledTimes(1);
    fireEvent.click(el('[data-act="title-edit"]'));
    expect(live.editTitle).toHaveBeenCalledTimes(1);
    expect(live.toggle).toHaveBeenCalledTimes(1);
  });
});

describe('the title field', () => {
  test('a title with no text starts empty; Enter saves, Escape cancels, other keys and a composing Enter do nothing', () => {
    const live = makeLive();
    row(live, { titleEdit: { text: null } });
    const input = instance(el('.pr-title-input'), HTMLInputElement);
    expect(input.value).toBe('');
    fireEvent.keyDown(input, { key: 'a' });
    fireEvent.keyDown(input, { key: 'Enter', isComposing: true });
    expect(live.saveTitle).not.toHaveBeenCalled();
    expect(live.cancelTitle).not.toHaveBeenCalled();
    fireEvent.keyDown(input, { key: 'Enter' });
    expect(live.saveTitle).toHaveBeenCalledTimes(1);
    fireEvent.keyDown(input, { key: 'Escape' });
    expect(live.cancelTitle).toHaveBeenCalledTimes(1);
    fireEvent.input(input, { target: { value: 'New' } });
    expect(live.titleInput).toHaveBeenCalledWith('New');
    fireEvent.click(input);
    expect(live.toggle).not.toHaveBeenCalled();
  });
});

describe('the search line', () => {
  const view = (extra: Partial<ShownView> = {}): ShownView => ({ items: [PR], candidates: [PR], search: unchecked({ terms: ['x'], raw: 'x' }), ...extra });

  test('with the texts of the repository it counts the matches', () => {
    const data = { texts: { failed: new Set<number>(), map: new Map<number, unknown>() } };
    const { container } = render(<PrSearchStatus data={data} view={view()} />);
    expect(container.textContent).toBe('1 of 1 pull request match');
  });

  test('without texts it still counts, and without a search it draws nothing', () => {
    expect(render(<PrSearchStatus data={{}} view={view()} />).container.textContent).toBe('1 of 1 pull request match');
    expect(render(<PrSearchStatus data={{}} view={null} />).container.innerHTML).toBe('');
    expect(render(<PrSearchStatus data={{}} view={view({ search: { terms: [], raw: '' } })} />).container.innerHTML).toBe('');
  });
});

describe('a repository that could not be read', () => {
  test('without a message it has the general title and an empty line; its button asks again for this repository', () => {
    const retry = vi.fn();
    const live = partly<ListLive>({ retry });
    const { container } = render(
      <ListLiveProvider live={live}>
        <PrError data={{}} />
      </ListLiveProvider>,
    );
    expect(container.querySelector('.git-empty-title')?.textContent).toBe('The pull requests could not be read');
    fireEvent.click(first(container, '[data-act="retry"]'));
    expect(retry).toHaveBeenCalledWith(null);
  });

  test('among several it names the repository and asks again for that one', () => {
    const retry = vi.fn();
    const live = partly<ListLive>({ retry });
    const entry = { tag: { name: 'demo-b', color: '#f00' }, index: 3 };
    const { container } = render(
      <ListLiveProvider live={live}>
        <PrError data={{ error: 'boom', errorCode: 'gh-auth' }} entry={entry} />
      </ListLiveProvider>,
    );
    expect(container.querySelector('.pr-error-repo')?.textContent).toBe('demo-b');
    expect(container.querySelector('.git-empty-title')?.textContent).toBe('Sign in to GitHub');
    fireEvent.click(first(container, '[data-act="retry"]'));
    expect(retry).toHaveBeenCalledWith(3);
  });
});

describe('the footer and the list of several repositories', () => {
  const page = (extra: object = {}) => ({ items: [], totalCount: 0, ...extra });
  const entry = (index: number, data: Partial<RepoData>): MultiEntry => ({
    path: `/demo/${index}`,
    index,
    tag: { name: `repo${index}` },
    data: { open: { repo: null, items: [] }, page: page({ loaded: true }), expanded: new Set(), ...data },
  });

  test("with nothing to show in the filter's paged states there is no footer", () => {
    expect(render(<PrMultiFooter entries={[entry(0, {})]} merged={{ rows: [] }} filter={['open', 'draft']} />).container.innerHTML).toBe('');
  });

  test('pages that are not loaded and have no error leave no footer to draw but the line that says reading', () => {
    const { container } = render(<PrMultiFooter entries={[entry(0, { page: page({ loaded: false }) })]} merged={{ rows: [] }} filter={['merged']} />);
    expect(container.textContent).toContain('Reading merged pull requests…');
  });

  test('with only repositories whose pages did not load and no error, nothing is drawn', () => {
    const none = partly<MultiEntry>({ ...entry(0, {}), data: { ...entry(0, {}).data, open: null } });
    expect(render(<PrMultiFooter entries={[none]} merged={{ rows: [] }} filter={['merged']} />).container.innerHTML).toBe('');
  });

  test("a repository whose page failed has its line, and the others' counts follow", () => {
    const failing = entry(0, { page: page({ error: 'rate limit' }) });
    const fine = entry(1, { page: page({ loaded: true, totalCount: 3, items: [PR], hasNextPage: true }) });
    const { container } = render(<PrMultiFooter entries={[failing, fine]} merged={{ rows: [] }} filter={['merged']} />);
    expect(container.textContent).toContain('rate limit');
    expect(container.textContent).toContain('0 of 3');
  });

  test('a list of several with no views for a repository still draws its rows', () => {
    const open = { repo: null, items: [PR] };
    const one = entry(0, { open, page: page({ loaded: true }) });
    const merged = { items: [PR], rows: [{ entry: one, pr: PR, where: null }], views: { get: () => undefined }, search: { terms: [], raw: '' }, people: [], narrowed: false };
    const { container } = render(<PrMultiList entries={[one]} merged={merged} state={{ filter: ['open', 'draft'] }} deps={deps} />);
    expect(container.querySelector('.pr-item')?.getAttribute('data-repo')).toBe('0');
  });

  test('a row of a repository whose open list has no repository info is drawn with none', () => {
    const noRepo = entry(0, { open: { items: [PR] } });
    const merged = { items: [PR], rows: [{ entry: noRepo, pr: PR, where: null }], views: { get: () => ({ candidates: [PR] }) }, search: { terms: [], raw: '' }, people: [], narrowed: false };
    const { container } = render(<PrMultiList entries={[noRepo]} merged={merged} state={{ filter: ['open', 'draft'] }} deps={deps} />);
    expect(container.querySelectorAll('.pr-item')).toHaveLength(1);
  });
});
