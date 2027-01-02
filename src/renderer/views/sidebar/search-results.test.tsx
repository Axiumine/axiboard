// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What a session search shows in the Sessions and Projects tabs, and what its Stop ends. Pure functions, no window.
import { expect, test } from 'vitest';
import * as search from './search-results';
import type { SidebarFolder, SidebarSession } from './types';
import { unchecked } from '../../../../testing/stand-in';

const s = (sessionId: string, extra: Partial<SidebarSession> = {}): SidebarSession => ({ sessionId, ...extra });
const ids = (list: { sessionId: string }[]): string[] => list.map((x): string => x.sessionId);

test('a title matches whatever case, in the name, the AI title or the summary; nothing for an empty query or no session', () => {
  expect(search.sessionTitleMatches(s('a', { name: 'Fix The Bug' }), ' bug ')).toBe(true);
  expect(search.sessionTitleMatches(s('a', { aiTitle: 'Deploy script' }), 'DEPLOY')).toBe(true);
  expect(search.sessionTitleMatches(s('a', { summary: 'About login' }), 'login')).toBe(true);
  expect(search.sessionTitleMatches(s('a', { name: 'x', aiTitle: unchecked<never>(5), summary: null }), 'login')).toBe(false);
  expect(search.sessionTitleMatches(s('a', { name: 'Fix' }), '')).toBe(false);
  expect(search.sessionTitleMatches(s('a', { name: 'Fix' }), '   ')).toBe(false);
  expect(search.sessionTitleMatches(s('a', { name: 'Fix' }), null)).toBe(false);
  expect(search.sessionTitleMatches(null, 'fix')).toBe(false);
  expect(search.sessionTitleMatches(undefined, 'fix')).toBe(false);
  expect(search.sessionTitleMatches(s('a', { name: '123' }), 12)).toBe(true);
});

test('with a regular expression that is wrong no title matches', () => {
  const options = { matchCase: false, wholeWord: false, isRegex: true };
  expect(search.sessionTitleMatches(s('a', { name: 'Fix (it' }), 'fix', options)).toBe(true);
  expect(search.sessionTitleMatches(s('a', { name: 'Fix (it' }), '(', options)).toBe(false);
});

test("the matches are the index's hits and every session whose title matches", () => {
  const folders = [{ sessions: [s('a', { name: 'Login page' }), s('b', { name: 'Other' })] }, { sessions: [s('c', { summary: 'login flow' })] }, {}];
  expect([...search.searchMatchesWithTitles(['z'], folders, 'login')].sort((x, y) => x.localeCompare(y))).toEqual(['a', 'c', 'z']);
  expect([...search.searchMatchesWithTitles(new Set(['b']), null, 'login')]).toEqual(['b']);
  expect([...search.searchMatchesWithTitles([], undefined, 'login')]).toEqual([]);
});

test('folders for a search keep their matching sessions; a folder whose name matched stays alone, the others go', () => {
  const folders: SidebarFolder[] = [
    { projectPath: '/a', sessions: [s('a1'), s('a2'), s('a3')] },
    { projectPath: '/b', sessions: [s('b1')] },
    { projectPath: '/c', sessions: [s('c1')] },
    { projectPath: '/d', sessions: [s('d1')] },
  ];
  const out = search.filterFoldersForSearch(folders, { matchIds: new Set(['a1', 'a2', 'd1']), projectPaths: new Set(['/b', '/d']), excluded: new Set(['a2']) });
  expect(out.map((f) => ({ path: f.projectPath, ids: ids(f.sessions), only: f._projectMatchedOnly }))).toEqual([
    { path: '/a', ids: ['a1'], only: false },
    { path: '/b', ids: [], only: true },
    { path: '/d', ids: ['d1'], only: false },
  ]);
  const plain = search.filterFoldersForSearch(folders, { matchIds: new Set(['c1']) });
  expect(plain.map((f) => f.projectPath)).toEqual(['/c']);
  expect(plain[0]?._projectMatchedOnly).toBe(false);
});

interface P {
  id: string;
  name?: string | null;
  sessions: { sessionId: string }[];
}
const proj = (id: string, name: string | null, sessions: string[]): P => ({ id, name, sessions: sessions.map((sessionId) => ({ sessionId })) });

test('the Projects tab lists the projects the search found, with the matching sessions and, for a name match, the running ones', () => {
  const projects = [proj('p1', 'Shop', ['a', 'b', 'c']), proj('p2', 'Blog', ['d', 'e']), proj('p3', null, ['f']), proj('p4', 'Hidden shop', ['g']), proj('p5', 'Unrelated', ['h']), proj('p6', 'Shopping', ['i'])];
  const results = search.projectSearchResults(projects, {
    query: 'Shop',
    matchIds: new Set(['b', 'd', 'i']),
    excludedProjects: new Set(['p4']),
    excludedSessions: new Set(['i']),
    sessionsOf: (p) => p.sessions,
    isRunning: (id) => id === 'c' || id === 'g',
  });
  expect(results.map((r) => [r.project.id, ids(r.sessions)])).toEqual([
    ['p1', ['b', 'c']],
    ['p2', ['d']],
    ['p6', []],
  ]);
});

test('the Projects tab with an empty query lists only the projects with a matching session', () => {
  const projects = [proj('p1', 'Shop', ['a']), proj('p2', null, ['b'])];
  const results = search.projectSearchResults(projects, { query: null, matchIds: new Set(['b']), sessionsOf: (p) => p.sessions, isRunning: () => true });
  expect(results.map((r) => [r.project.id, ids(r.sessions)])).toEqual([['p2', ['b']]]);
});

test('Stop ends the running sessions among those shown, once each', () => {
  const shown = [s('a'), s('b'), s('a'), s('c')];
  expect(ids(search.runningAmong(shown, (id) => id !== 'b'))).toEqual(['a', 'c']);
  expect(search.runningAmong([], () => true)).toEqual([]);
});

test('a session is shown once, in order', () => {
  expect(ids(search.uniqueSessions([s('a'), s('b'), s('a'), s('c'), s('b')]))).toEqual(['a', 'b', 'c']);
});
