// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Where dictated words go for what has the focus, and which session of the main window that is.
import { afterEach, expect, test, vi } from 'vitest';
import { area, field } from './dictation.scenarios';
import { must } from '../../../../testing/must';
import { unchecked } from '../../../../testing/stand-in';
import { openSessions } from '../../app/shell/state';
import { chatFieldOf, knowSessions, targetAt, targetOfFocus } from './dictation-target';
import { mainWindowSessions } from './main-window-sessions';

const place = vi.hoisted((): { now: unknown } => ({ now: null }));
vi.mock('../../app/nav/current-place', () => ({ currentPlace: () => place.now }));

const inFront = (sessionId: string) => ({ kind: 'session', session: { sessionId } });

afterEach(() => {
  place.now = null;
  openSessions.clear();
  document.body.innerHTML = '';
  knowSessions({ ofTerminal: () => undefined, inView: () => null });
});

// First: nobody has told the module of any session yet.
test('a page with no sessions knows only its fields', () => {
  place.now = inFront('s3');
  const note = area();
  expect([targetAt(null), targetAt(note)]).toEqual([null, { field: note }]);
});

test('in the terminal the focus is in, or in the Chat, they go to that session', () => {
  knowSessions(mainWindowSessions);
  const terminal = field('<div><textarea class="xterm-helper-textarea"></textarea></div>');
  openSessions.set('s1', unchecked({ element: terminal }));
  const chat = area();
  expect(targetAt(terminal.querySelector('textarea'))).toEqual({ sessionId: 's1' });
  chatFieldOf('s2', chat);
  expect(targetAt(chat)).toEqual({ sessionId: 's2' });
});

test('in another field they go in it, and in a password nowhere', () => {
  knowSessions(mainWindowSessions);
  const note = area();
  place.now = inFront('s3');
  expect(targetAt(note)).toEqual({ field: note });
  expect(targetAt(field('<input type="password">'))).toBeNull();
  expect(targetAt(field('<textarea readonly></textarea>'))).toBeNull();
});

test('with the focus in no field, they go to the session in front, if there is one', () => {
  knowSessions(mainWindowSessions);
  expect([targetAt(null), targetAt(document.body)]).toEqual([null, null]);
  place.now = inFront('s3');
  expect([targetAt(null), targetAt(field('<button></button>'))]).toEqual([{ sessionId: 's3' }, { sessionId: 's3' }]);
  expect([targetOfFocus(null), targetOfFocus(document.body)]).toEqual([undefined, undefined]);
  place.now = { kind: 'projects' };
  expect(targetAt(null)).toBeNull();
});

test('under a dialog, only a field takes them: not the session behind it', () => {
  knowSessions(mainWindowSessions);
  place.now = inFront('s3');
  const inDialog = must(field('<div class="new-session-overlay"><textarea></textarea></div>').querySelector('textarea'));
  expect([targetAt(null), targetAt(inDialog)]).toEqual([null, { field: inDialog }]);
});
