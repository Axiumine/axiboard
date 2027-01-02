// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Starting again where one left off, and what a page of cards keeps on itself.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { ViewDefinition } from '../../src/ui/contract';
import { firstPlace, keepLastPlace, placeUnder } from '../../src/ui/last-place';
import { createNavigationHost } from '../../src/ui/navigation';
import { createPreferences } from '../../src/ui/preferences';
import { pageOnScreen, showPage } from '../../src/views/session-overview/memory';
import { stayingOn } from '../../src/views/session-overview/staying';

const Nothing = (): null => null;
const view = (id: string, scope: ViewDefinition['scope'], hidden = false): ViewDefinition => ({ id, title: id, scope, component: Nothing, ...(hidden ? { hidden } : {}) });
const VIEWS = [view('sessions.projects', 'app'), view('sessions.start', 'app'), view('git.changes', 'project'), view('files.editor', 'project', true), view('files.tree', 'project'), view('files.compare', 'project', true), view('sessions.new', 'app')];

test('the program opens where it was left, else on the start page', () => {
  const preferences = createPreferences(null);
  assert.deepEqual(firstPlace(VIEWS, preferences), { viewId: 'sessions.start', target: {} });
  assert.deepEqual(firstPlace(VIEWS.slice(0, 1), preferences), { viewId: 'sessions.projects', target: {} });
  const host = createNavigationHost(firstPlace(VIEWS, preferences));
  const stop = keepLastPlace(host, VIEWS, preferences);
  host.jump('git.changes', { projectId: 'p', folder: '/w', sessionId: 's', focusOn: { a: 'b' } });
  assert.deepEqual(firstPlace(VIEWS, preferences), { viewId: 'git.changes', target: { projectId: 'p', folder: '/w', sessionId: 's' } });
  // Neither a hidden view nor a form is a place to come back to.
  host.jump('files.compare', { projectId: 'p' });
  host.jump('sessions.new', {});
  assert.equal(firstPlace(VIEWS, preferences).viewId, 'git.changes');
  // The file in front in an editor is, over the list of files it was opened from.
  host.jump('files.editor', { projectId: 'p', folder: '/w', focusOn: { path: 'a' } });
  const left = firstPlace(VIEWS, preferences);
  assert.deepEqual(left, { viewId: 'files.editor', target: { projectId: 'p', folder: '/w' } });
  assert.deepEqual(placeUnder(VIEWS, left), { viewId: 'files.tree', target: { projectId: 'p', folder: '/w' } });
  assert.equal(placeUnder([], left), null);
  assert.equal(placeUnder(VIEWS, { viewId: 'git.changes', target: {} }), null);
  stop();
  for (const stored of [null, { viewId: 1, target: {} }, { viewId: 'git.changes' }, { viewId: 'git.changes', target: {} }, { viewId: 'gone.view', target: {} }]) {
    preferences.kept.set(() => ({ 'shell.place': stored }));
    assert.equal(firstPlace(VIEWS, preferences).viewId, 'sessions.start', JSON.stringify(stored));
  }
});

test('a new session asked for from a page of cards comes back to it', () => {
  const host = createNavigationHost({ viewId: 'session-overview.all', target: {} });
  host.navigation.open('sessions.new', {});
  assert.deepEqual(host.places.get().top.target.focusOn, { stay: 'all' });
  host.jump('session-overview.cards', { projectId: 'p1' });
  host.jump('sessions.new', { focusOn: { runtime: 'codex' } });
  assert.deepEqual(host.places.get().top.target.focusOn, { runtime: 'codex', stay: 'p1' });
  host.jump('session-overview.all', {});
  host.jump('sessions.new', { focusOn: { stay: 'x' } });
  assert.deepEqual(host.places.get().top.target.focusOn, { stay: 'x' });
});

test('what is started from a page of cards stays on it, and elsewhere opens as ever', () => {
  const preferences = createPreferences(null);
  const opened: unknown[] = [];
  const navigation = { open: (viewId: string, target: object) => opened.push([viewId, target]), close: () => undefined, follow: () => undefined };
  const staying = stayingOn(navigation, { preferences, scope: () => pageOnScreen(preferences), knows: (id) => id === 'a' });
  staying.open('terminal.live', { sessionId: 'a' });
  showPage(preferences, 'all');
  staying.open('terminal.live', { sessionId: 'a' });
  staying.open('terminal.live', { sessionId: 'b' });
  staying.open('terminal.live', { sessionId: 'a', focusOn: { split: 'right' } });
  staying.open('sessions.new', { projectId: 'p' });
  showPage(preferences, null);
  staying.open('sessions.new', {});
  assert.deepEqual(opened, [
    ['terminal.live', { sessionId: 'a' }],
    ['terminal.live', { sessionId: 'a', focusOn: { split: 'right' } }],
    ['sessions.new', { projectId: 'p', focusOn: { stay: 'all' } }],
    ['sessions.new', {}],
  ]);
});
