// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What is kept of what agents propose and open, for each session.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { LiveSessions } from '../../src/ui/live-sessions';
import { ask, closeFile, closePanel, diffEvent, diffsOf, IN_USE_MS, inUse, knownDiffs, noteTyped, rekeyShows, selectFile, sessionShows, showFile, showsOf } from '../../src/ui/agent-shows';
import { destinationOf, placeOfTarget } from '../../src/views/terminal/agent-events';
import { bannerText } from '../../src/views/terminal/use-side-panel';
import { createFakeLink } from '../support/fake-link';
import { PROJECT } from './fixtures';

const diff = { oldFilePath: '/w/a.ts', oldContent: 'a', newContent: 'b', tabName: 'a.ts' };

test('each file has one tab, and closing the one in front brings the last', () => {
  const link = createFakeLink();
  const mine = () => sessionShows(showsOf(link).get(), 's');
  showFile(link, 's', { filePath: '/w/a.ts' });
  showFile(link, 's', { filePath: '/w/b.ts' });
  showFile(link, 's', { filePath: '/w/a.ts', line: 4 });
  assert.deepEqual(
    [mine().files.map((file) => [file.filePath, file.line]), mine().active],
    [
      [
        ['/w/a.ts', 4],
        ['/w/b.ts', undefined],
      ],
      '/w/a.ts',
    ],
  );
  selectFile(link, 's', '/w/b.ts');
  assert.equal(mine().active, '/w/b.ts');
  closeFile(link, 's', '/w/b.ts');
  assert.equal(mine().active, '/w/a.ts');
  closeFile(link, 's', '/w/a.ts');
  assert.deepEqual([mine().files, mine().active], [[], null]);
});

test('a closed panel comes back with a new change, and what is kept follows the session', () => {
  const link = createFakeLink();
  const mine = (id = 's') => sessionShows(showsOf(link).get(), id);
  const before = showsOf(link).get();
  closePanel(link, 's', false);
  ask(link, 's', null);
  rekeyShows(link, 's', 't');
  diffEvent(link, 'terminal-data', ['s', 'x']);
  assert.equal(showsOf(link).get(), before);
  closePanel(link, 's');
  assert.equal(mine().closed, true);
  diffEvent(link, 'mcp-open-diff', ['s', 'd1', diff]);
  assert.deepEqual([mine().closed, diffsOf(showsOf(link).get(), 's').length], [false, 1]);
  diffEvent(link, 'mcp-open-diff', [7, 'd2', diff]);
  closePanel(link, 's');
  rekeyShows(link, 's', 's');
  rekeyShows(link, 's', 't');
  assert.deepEqual([mine().closed, mine('t').closed], [false, true]);
  knownDiffs(link, { d0: { ...diff, sessionId: 't', diffId: 'd0' } });
  assert.deepEqual(
    diffsOf(showsOf(link).get(), 't').map((one) => one.diffId),
    ['d0'],
  );
});

test('a terminal typed in a moment ago is in use', () => {
  const link = createFakeLink();
  assert.equal(inUse(link, 's'), false);
  noteTyped(link, 's', 1000);
  noteTyped(link, 't', 1000);
  assert.deepEqual([inUse(link, 's', 1000 + IN_USE_MS - 1), inUse(link, 's', 1000 + IN_USE_MS)], [true, false]);
  noteTyped(link, 's');
  assert.equal(inUse(link, 's'), true);
});

const DATA: LiveSessions = {
  projects: [{ ...PROJECT, id: 'p', name: 'Harbor' }],
  folders: [{ folder: '-w', projectPath: '/w', sessions: [{ sessionId: 'b', name: 'Tide', projectPath: '/w' }] }],
  live: { a: { busy: false, attention: false, exited: false, starting: false } },
  notices: { ready: new Set(), attention: new Set() },
  confirmations: [],
  loading: false,
  error: null,
  reload: () => {},
};

test('what open_in_axiboard asks, as a place of the interface', () => {
  assert.deepEqual(destinationOf({ kind: 'session', sessionId: 'a' }, DATA), { viewId: 'terminal.live', target: { sessionId: 'a' }, label: 'a session' });
  assert.deepEqual(destinationOf({ kind: 'session', sessionId: 'b' }, DATA), { viewId: 'sessions.chat', target: { sessionId: 'b' }, label: 'Tide' });
  assert.deepEqual(destinationOf({ kind: 'project_tab', projectId: 'p', tab: 'git' }, DATA), { viewId: 'git.changes', target: { projectId: 'p' }, label: 'Git of Harbor' });
  for (const wrong of [null, { kind: 'session' }, { kind: 'project_tab', projectId: 'p', tab: 'nowhere' }, { kind: 'project_tab', projectId: 'p', tab: 3 }, { kind: 'project_tab', projectId: 'gone', tab: 'git' }]) assert.equal(destinationOf(wrong, DATA), null);
});

test('what read_axiboard is told is in front', () => {
  assert.deepEqual([placeOfTarget({ sessionId: 's', projectId: 'p' }), placeOfTarget({ projectId: 'p' }), placeOfTarget({})], [{ view: 'session', sessionId: 's' }, { view: 'project', projectId: 'p' }, { view: '' }]);
});

test('the line over the terminal says what is out of sight', () => {
  const asked = { viewId: 'sessions.chat', target: {}, label: 'Tide' };
  assert.deepEqual(
    [
      bannerText({ asked, changes: 1, files: 1 }, true),
      bannerText({ asked: null, changes: 1, files: 1 }, true),
      bannerText({ asked: null, changes: 1, files: 1 }, false),
      bannerText({ asked: null, changes: 2, files: 0 }, false),
      bannerText({ asked: null, changes: 0, files: 2 }, false),
      bannerText({ asked: null, changes: 0, files: 0 }, false),
    ],
    ['↗ Asks to show Tide', null, '± 1 proposed change', '± 2 proposed changes', '▤ 2 opened files', null],
  );
});
