// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { afterEach, beforeEach, describe, expect, it, jest } from '@jest/globals';

import { asked, desktop, hook, newDesktop, settle, unmountAll } from '@/agents/testing/desktop';
import { useOneList } from '@/projects/one-list';
import { PLAIN_SEARCH, textSearchOf, type TextSearch } from '@axiboard/shared/list-search';
import { errorIn, idsIn, useAsked } from '../asked';
import { fieldSearch, useSearchPrefs } from '../field-search';
import { useViewPrefs } from '../list-prefs';
import type { Session } from '../model';
import { useSessionSearch } from '../useSessionSearch';

// The search of the lists with the buttons of an editor, against a made-up computer.

jest.mock('@/store/connection', () => jest.requireActual<typeof import('@/agents/testing/desktop')>('@/agents/testing/desktop').connection);

const REGEX: TextSearch = { ...textSearchOf(PLAIN_SEARCH), isRegex: true };
const session = (sessionId: string, name: string) => ({ sessionId, name }) as unknown as Session;
const SESSIONS = [session('a', 'Fix login'), session('b', 'Log in again'), session('c', 'Docs')];

/** Typing pauses: the search goes, and its answer comes. */
async function pause(): Promise<void> {
  await new Promise((resolve) => setTimeout(resolve, 320));
  await settle();
}

beforeEach(() => {
  newDesktop();
  desktop.methods.add('find-sessions');
  desktop.answers['search-session-ids'] = () => ['c'];
  desktop.answers['find-sessions'] = () => ({ ids: ['c'] });
});
afterEach(unmountAll);

describe('what a field asks for', () => {
  it('keeps the last good search while the text is no regular expression, and says why', async () => {
    let text = 'log.n';
    const field = await hook(() => useAsked(text, REGEX, 0));
    expect(field.current.error).toBeNull();
    expect(field.current.asked.matches('a login')).toBe(true);
    text = 'log(';
    await field.again();
    await field.again();
    expect(field.current.error).toEqual(expect.any(String));
    expect(field.current.asked.query).toBe('log.n');
  });

  it('searches plainly on a computer that knows no other way', async () => {
    desktop.methods.delete('find-sessions');
    const field = await hook(() => useAsked('log.n', REGEX, 0));
    expect(field.current.asked.options).toEqual(PLAIN_SEARCH);
    expect(field.current.asked.matches('a login')).toBe(false);
  });

  it('reads the ids of an answer, or what kept the computer from searching', () => {
    expect([idsIn({ ids: ['a'] }), idsIn({ error: 'no' }), idsIn(undefined)]).toEqual([['a'], [], []]);
    expect([errorIn({ ids: ['a'] }), errorIn({ error: 'no' }), errorIn(undefined)]).toEqual([null, 'no', null]);
  });
});

describe('the search of the projects', () => {
  const search = (how: TextSearch & { titlesOnly?: boolean }) => hook(() => useSessionSearch('projects', SESSIONS, ['log.?in', () => {}], how));

  it('asks as it always did while no button is on', async () => {
    const found = await search(PLAIN_SEARCH);
    await pause();
    expect(asked('search-session-ids')).toEqual([['log.?in', ['a', 'b', 'c']]]);
    expect(asked('find-sessions')).toEqual([]);
    expect([...found.current.matchIds!]).toEqual(['c']);
  });

  it('has the computer read the messages itself with a button on, and finds the titles the same way', async () => {
    const found = await search(REGEX);
    await pause();
    expect(asked('find-sessions')).toEqual([['log.?in', REGEX]]);
    expect([...found.current.matchIds!].sort()).toEqual(['a', 'b', 'c']);
  });

  it('asks nothing of the messages with "Search titles only"', async () => {
    const found = await search({ ...REGEX, titlesOnly: true });
    await pause();
    expect(asked('find-sessions')).toEqual([]);
    expect([...found.current.matchIds!].sort()).toEqual(['a', 'b']);
  });

  it('says what kept the computer from searching, and still shows the titles', async () => {
    desktop.answers['find-sessions'] = () => ({ error: 'This search takes too long.' });
    const found = await search(REGEX);
    await pause();
    expect(found.current.error).toBe('This search takes too long.');
    expect([...found.current.matchIds!].sort()).toEqual(['a', 'b']);
  });
});

describe('the search of the sessions under the one field', () => {
  it('looks in all the messages, unless fewer were asked for or the titles alone', () => {
    expect(fieldSearch({ inMessages: false, which: 'last', n: 5 }, false)).toEqual({ inMessages: true, which: 'all', n: 5 });
    expect(fieldSearch({ inMessages: true, which: 'last', n: 5 }, false)).toEqual({ inMessages: true, which: 'last', n: 5 });
    expect(fieldSearch({ inMessages: true, which: 'last', n: 5 }, true).inMessages).toBe(false);
  });

  it('shares "Search titles only" with the field, and keeps which messages for the sessions', async () => {
    const prefs = await hook(() => useSearchPrefs('all', true));
    prefs.current[1]({ inMessages: false });
    expect(useOneList.getState().titlesOnly).toBe(true);
    prefs.current[1]({ inMessages: true });
    prefs.current[1]({ which: 'first' });
    await prefs.again();
    expect(prefs.current[0]).toMatchObject({ inMessages: true, which: 'first' });
  });

  it('changes the choice of its own list where there is no such field', async () => {
    const prefs = await hook(() => useSearchPrefs('project', false));
    prefs.current[1]({ inMessages: true });
    expect(useViewPrefs.getState().project.search.inMessages).toBe(true);
    expect(useOneList.getState().titlesOnly).toBe(false);
  });
});
