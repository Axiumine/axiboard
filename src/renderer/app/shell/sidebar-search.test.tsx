// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The search of the lists with the buttons in its field: what each asks, what it finds, and what it says of a text that
// is no regular expression.
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { dropApi, setApi } from '../../../../testing/apptest-window';
import { byId, must } from '../../../../testing/must';
import { unchecked } from '../../../../testing/stand-in';
import { findInLists, forgetSearch, shownSearch, textSearch, wireSearchOptions } from './sidebar-search';
import { app } from './state';

const api = {
  search: vi.fn<(type: string, query: string, titlesOnly: boolean) => Promise<{ id: string }[]>>(),
  findSessions: vi.fn<(query: string, options: object) => Promise<{ ids: string[] } | { error: string }>>(),
};
const PLAIN = { matchCase: false, wholeWord: false, isRegex: false };
const box = (): HTMLElement => byId('search-box');
const button = (name: string): HTMLElement => must(document.querySelector<HTMLElement>(`[data-search-option="${name}"]`));
const found = async (query: string) => {
  const answer = await findInLists(query);
  return answer && { ids: [...answer.matchIds].sort((a, b) => a.localeCompare(b)), folders: answer.projectPaths && [...answer.projectPaths] };
};

beforeEach(() => {
  document.body.innerHTML = '<div id="search-box"><input id="search-input"><button data-search-option="matchCase"></button><button data-search-option="wholeWord"></button><button data-search-option="isRegex"></button><button data-search-option="other"></button></div><p id="search-error" hidden></p>';
  setApi(unchecked<Parameters<typeof setApi>[0]>(api));
  api.search.mockReset().mockResolvedValue([{ id: 'indexed' }]);
  api.findSessions.mockReset().mockResolvedValue({ ids: ['precise'] });
  textSearch.set(PLAIN);
  forgetSearch();
  app.searchTitlesOnly = false;
  app.cachedAllProjects = unchecked<typeof app.cachedAllProjects>([
    { projectPath: '/work/shop', sessions: [{ sessionId: 'title', name: 'Fix the Cart' }] },
    { projectPath: '/work/api', sessions: [{ sessionId: 'other', name: 'Cartography' }] },
  ]);
  return dropApi;
});

describe('findInLists', () => {
  it('with no button on asks the index, and adds the titles that match', async () => {
    expect(await found('cart')).toEqual({ ids: ['indexed', 'other', 'title'], folders: null });
    expect(api.search).toHaveBeenCalledWith('session', 'cart', false);
    expect(api.findSessions).not.toHaveBeenCalled();
    expect(shownSearch()).toEqual({ query: 'cart', options: { ...PLAIN, titlesOnly: false } });
  });

  it('with a button on asks for the text as it is written', async () => {
    textSearch.set({ ...PLAIN, wholeWord: true });
    expect(await found('cart')).toEqual({ ids: ['precise', 'title'], folders: null });
    expect(api.findSessions).toHaveBeenCalledWith('cart', { ...PLAIN, wholeWord: true });
    expect(api.search).not.toHaveBeenCalled();
  });

  it('over the titles alone finds the folders too, and asks nobody when a button is on', async () => {
    app.searchTitlesOnly = true;
    api.search.mockResolvedValue([]);
    expect(await found('shop')).toEqual({ ids: [], folders: ['/work/shop'] });
    expect(await found('nowhere')).toEqual({ ids: [], folders: null });
    textSearch.set({ ...PLAIN, matchCase: true });
    expect(await found('Cart')).toEqual({ ids: ['other', 'title'], folders: null });
    expect(api.search).toHaveBeenCalledTimes(2);
    expect(api.findSessions).not.toHaveBeenCalled();
  });

  it('says that a text is no regular expression, and leaves the lists as they were', async () => {
    await found('cart');
    textSearch.set({ ...PLAIN, isRegex: true });
    expect(await found('cart (')).toBeNull();
    expect([byId('search-error').hidden, byId('search-error').textContent, box().classList.contains('is-wrong'), byId('search-input').getAttribute('aria-invalid')]).toEqual([false, 'Not a valid regular expression', true, 'true']);
    expect(shownSearch().query).toBe('cart');
    expect(await found('cart$')).toEqual({ ids: ['precise', 'title'], folders: null });
    expect([byId('search-error').hidden, box().classList.contains('is-wrong')]).toEqual([true, false]);
  });

  it('says what the computer could not search', async () => {
    textSearch.set({ ...PLAIN, isRegex: true });
    api.findSessions.mockResolvedValue({ error: 'Too slow' });
    expect(await found('a+')).toBeNull();
    expect(byId('search-error').textContent).toBe('Too slow');
  });

  it('drops the answer, or the failure, of a search that another followed', async () => {
    let answer: (hits: { id: string }[]) => void = () => {};
    api.search.mockReturnValueOnce(new Promise((resolve) => (answer = resolve)));
    const first = found('old');
    const second = found('new');
    answer([{ id: 'late' }]);
    expect([await first, (await second)?.ids]).toEqual([null, ['indexed']]);

    let fail: (error: Error) => void = () => {};
    api.search.mockReturnValueOnce(new Promise((_, reject) => (fail = reject)));
    const dropped = found('old');
    forgetSearch();
    fail(new Error('gone'));
    expect(await dropped).toBeNull();
    api.search.mockRejectedValueOnce(new Error('no index'));
    await expect(findInLists('x')).rejects.toThrow('no index');
  });
});

it('a page with no line for the error and no box is left alone', () => {
  document.body.innerHTML = '<input id="search-input">';
  forgetSearch();
  expect(byId('search-input').getAttribute('aria-invalid')).toBe('false');
});

it('each button turns its option on and off and searches again', () => {
  const again = vi.fn();
  wireSearchOptions(again);
  expect(button('matchCase').getAttribute('aria-pressed')).toBe('false');
  button('matchCase').click();
  expect([textSearch.get(), button('matchCase').className, button('matchCase').getAttribute('aria-pressed')]).toEqual([{ ...PLAIN, matchCase: true }, 'active', 'true']);
  button('isRegex').click();
  button('matchCase').click();
  expect(textSearch.get()).toEqual({ ...PLAIN, isRegex: true });
  button('other').click();
  expect(again).toHaveBeenCalledTimes(3);
});
