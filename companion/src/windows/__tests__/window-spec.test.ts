// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { describe, expect, it } from '@jest/globals';

import { pageParams, parseWindowSpec, WINDOW_TABS, windowTitle } from '../window-spec';

describe('a window spec', () => {
  it('reads a project tab, Stats and the Task Manager back from their JSON', () => {
    expect(parseWindowSpec(JSON.stringify({ kind: 'project', projectId: 'p1', tab: 'git' }))).toEqual({ kind: 'project', projectId: 'p1', tab: 'git' });
    expect(parseWindowSpec('{"kind":"stats"}')).toEqual({ kind: 'stats' });
    expect(parseWindowSpec('{"kind":"processes"}')).toEqual({ kind: 'processes' });
    expect(parseWindowSpec('{"kind":"notifications"}')).toEqual({ kind: 'notifications' });
  });

  it("reads a project's note back, which needs the project", () => {
    expect(parseWindowSpec(JSON.stringify({ kind: 'note', projectId: 'p1' }))).toEqual({ kind: 'note', projectId: 'p1' });
    expect(parseWindowSpec('{"kind":"note"}')).toBeNull();
    expect(parseWindowSpec('{"kind":"note","projectId":""}')).toBeNull();
  });

  it("reads a pull request's page back, over https only", () => {
    const url = 'https://github.com/acme/widgets/pull/4';
    expect(parseWindowSpec(JSON.stringify({ kind: 'web', url, title: '#4 Add filters' }))).toEqual({ kind: 'web', url, title: '#4 Add filters' });
    expect(parseWindowSpec(JSON.stringify({ kind: 'web', url }))).toEqual({ kind: 'web', url, title: '' });
    expect(parseWindowSpec(JSON.stringify({ kind: 'web', url: 'http://github.com/acme/widgets/pull/4' }))).toBeNull();
    expect(parseWindowSpec(JSON.stringify({ kind: 'web', url: 'javascript:alert(1)' }))).toBeNull();
    expect(parseWindowSpec('{"kind":"web"}')).toBeNull();
  });

  it('is nothing for what it does not know: no window then, rather than a broken one', () => {
    expect(parseWindowSpec(undefined)).toBeNull();
    expect(parseWindowSpec('not json')).toBeNull();
    expect(parseWindowSpec('{"kind":"project","projectId":"p1","tab":"nothing"}')).toBeNull();
    expect(parseWindowSpec('{"kind":"project","tab":"git"}')).toBeNull();
    expect(parseWindowSpec('{"kind":"terminal"}')).toBeNull();
  });

  it('reads a file and a comparison back, with what their screens need', () => {
    for (const spec of [
      { kind: 'file', params: { root: '/shop', path: 'src/cart.ts' } },
      { kind: 'file', params: { listed: '/notes.md' } },
      { kind: 'diff', params: { projectId: 'p', folder: '/shop', path: 'src/cart.ts', side: 'staged' } },
      { kind: 'file-diff', params: { root: '/shop', path: 'src/cart.ts', hash: 'abc' } },
    ] as const)
      expect(parseWindowSpec(JSON.stringify(spec))).toEqual(spec);
    expect(windowTitle({ kind: 'file', params: { root: '/shop', path: 'src/cart.ts' } })).toBe('cart.ts');
    expect(windowTitle({ kind: 'file', params: { listed: '/notes.md' } })).toBe('notes.md');
    expect(windowTitle({ kind: 'diff', params: { path: 'src/cart.ts' } })).toBe('Changes · cart.ts');
    for (const params of [undefined, 'x', {}, { root: '/shop' }, { path: 7 }]) expect(parseWindowSpec(JSON.stringify({ kind: 'file', params }))).toBeNull();
    expect(pageParams({ root: '/shop', path: 'a', line: undefined, side: '' })).toEqual({ root: '/shop', path: 'a' });
  });

  it('offers every tab of the project, as the desktop does', () => {
    expect(WINDOW_TABS).toEqual(['overview', 'session', 'plan', 'todos', 'files', 'git', 'hg', 'queue', 'factory', 'activity', 'knowledge', 'env', 'settings']);
  });

  it('is titled as the desktop titles its windows', () => {
    expect(windowTitle({ kind: 'project', projectId: 'p1', tab: 'files' }, 'Demo')).toBe('Demo · Files');
    expect(windowTitle({ kind: 'project', projectId: 'p1', tab: 'files' }, undefined)).toBe('Files');
    expect(windowTitle({ kind: 'note', projectId: 'p1' }, 'Demo')).toBe('Demo · Note');
    expect(windowTitle({ kind: 'note', projectId: 'p1' })).toBe('Note');
    expect(windowTitle({ kind: 'stats' })).toBe('Stats');
    expect(windowTitle({ kind: 'processes' })).toBe('Task Manager');
    expect(windowTitle({ kind: 'notifications' })).toBe('Notifications');
    expect(windowTitle({ kind: 'session-map' })).toBe('Session map');
    expect(windowTitle({ kind: 'voice' })).toBe('Voice');
    expect(windowTitle({ kind: 'web', url: 'https://github.com/acme/widgets/pull/4', title: '#4 Add filters' })).toBe('#4 Add filters');
    expect(windowTitle({ kind: 'web', url: 'https://github.com/acme/widgets/pull/4', title: '' })).toBe('Pull request');
  });
});

it('a session in a window: its id alone, titled by the name it has now', () => {
  expect(parseWindowSpec(JSON.stringify({ kind: 'session', sessionId: 's1', title: 'Old' }))).toEqual({ kind: 'session', sessionId: 's1' });
  expect(windowTitle({ kind: 'session', sessionId: 's1' }, 'Fix the build')).toBe('Fix the build');
  expect(windowTitle({ kind: 'session', sessionId: 's1' })).toBe('Session');
  expect(parseWindowSpec('{"kind":"session"}')).toBeNull();
  expect(parseWindowSpec('{"kind":"session","sessionId":""}')).toBeNull();
});

it("a session's Commands panel in a window: its session, its CLI, its title in the caption", () => {
  const spec = parseWindowSpec(JSON.stringify({ kind: 'commands', sessionId: 's1', runtime: 'codex', type: null, title: 'Fix the build' }));
  expect(spec).toEqual({ kind: 'commands', sessionId: 's1', runtime: 'codex', type: null, title: 'Fix the build' });
  expect(windowTitle(spec!)).toBe('Commands · Fix the build');
  expect(windowTitle({ kind: 'commands', sessionId: 's1', runtime: null, type: null, title: '' })).toBe('Commands');
  // Without a session there is nothing to show.
  expect(parseWindowSpec(JSON.stringify({ kind: 'commands' }))).toBeNull();
});

it("one repository's uncommitted changes in a window: its project and folder, titled by the folder's name", () => {
  const spec = parseWindowSpec(JSON.stringify({ kind: 'git-changes', projectId: 'p1', folder: '/work/app' }));
  expect(spec).toEqual({ kind: 'git-changes', projectId: 'p1', folder: '/work/app' });
  expect(windowTitle(spec!)).toBe('Changes · app');
  expect(windowTitle({ kind: 'git-changes', projectId: 'p1', folder: '/' })).toBe('Changes · /');
  // Without both there is nothing to show.
  expect(parseWindowSpec(JSON.stringify({ kind: 'git-changes', projectId: 'p1' }))).toBeNull();
  expect(parseWindowSpec(JSON.stringify({ kind: 'git-changes', folder: '/work/app' }))).toBeNull();
  expect(parseWindowSpec(JSON.stringify({ kind: 'git-changes', projectId: 'p1', folder: '' }))).toBeNull();
});

it('a project in a window: on the session its Sessions tab shows, or on the file its Files tab opens', () => {
  for (const spec of [
    { kind: 'project', projectId: 'p1', tab: 'session' },
    { kind: 'project', projectId: 'p1', tab: 'session', session: 's1' },
    { kind: 'project', projectId: 'p1', tab: 'files', file: { root: '/shop', path: 'src/cart.ts' } },
  ])
    expect(parseWindowSpec(JSON.stringify(spec))).toEqual(spec);
  // What is not whole is left out: the tab shows all the same.
  expect(parseWindowSpec(JSON.stringify({ kind: 'project', projectId: 'p1', tab: 'files', session: 7, file: { root: '/shop' } }))).toEqual({ kind: 'project', projectId: 'p1', tab: 'files' });
});

it('the map, the voice, a comparison of commits, a file as it was and one with no name', () => {
  for (const spec of [
    { kind: 'session-map' },
    { kind: 'voice' },
    { kind: 'compare', params: { projectId: 'p', folder: '/shop', hashes: 'a,b' } },
    { kind: 'compare-diff', params: { hashes: 'a,b', path: 'src/cart.ts' } },
    { kind: 'file-at-revision', params: { path: 'src/cart.ts', revision: 'a' } },
    { kind: 'untitled', params: { id: 'x1' } },
  ])
    expect(parseWindowSpec(JSON.stringify(spec))).toEqual(spec);
  expect(parseWindowSpec(JSON.stringify({ kind: 'compare', params: { projectId: 'p' } }))).toBeNull();
  expect(windowTitle({ kind: 'compare', params: { hashes: 'a,b' } })).toBe('Compare');
  expect(windowTitle({ kind: 'compare-diff', params: { path: 'src/cart.ts' } })).toBe('Changes · cart.ts');
  expect(windowTitle({ kind: 'file-at-revision', params: { path: 'src/cart.ts' } })).toBe('cart.ts');
  expect(windowTitle({ kind: 'untitled', params: {} })).toBe('Untitled');
});

it('the prompt improver on a session: whose field it is, and never the text', () => {
  const spec = { kind: 'prompt-improver', sessionId: 's1', draftId: 's1:line', runtime: 'codex' } as const;
  expect(parseWindowSpec(JSON.stringify({ ...spec, text: 'secret' }))).toEqual(spec);
  expect(parseWindowSpec(JSON.stringify({ kind: 'prompt-improver', sessionId: 's1' }))).toBeNull();
  expect(windowTitle(spec, 'Fix the build')).toBe('Improve prompt · Fix the build');
  expect(windowTitle(spec)).toBe('Improve prompt');
});
