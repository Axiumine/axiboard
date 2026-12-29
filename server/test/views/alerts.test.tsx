// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What waits for the user: the list, the questions, the changes to review and the notifications.
import { fieldsOf } from '../../../src/common/unknown-values';
import { at, shifted, viewIn } from './support/pick';
import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { UserNotification } from '@axiboard/shared/notifications-model';
import { VIEWS } from '../../src/views/alerts/index';
import type { ViewDefinition } from '../../src/ui/contract';
import { needKey, needPlace, needRow, needs } from '../../src/views/alerts/model';
import { keyOfAction, notificationPlace, notificationRow, notificationText } from '../../src/views/alerts/notifications-model';
import { unifiedDiff } from '../../src/views/alerts/changes-view';
import { createFakeLink } from '../support/fake-link';
import { renderView } from './support/screens';

const view = (id: string): ViewDefinition => viewIn(VIEWS, id);
const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

const confirmation = { id: 'c1', sessionId: 's1', from: 'Fix login', tool: 'start_session', title: 'Start a session?', details: [{ label: 'Command', value: 'npm i' }], askedAt: 0, expiresAt: Date.now() + 60_000 };
const alert = { sessionId: 's2', kind: 'attention' as const, title: 'Docs', body: 'Needs your input' };
const question = { sessionId: 's3', callId: 'q1', session: 'Refactor', project: 'Web', text: 'Red or blue?', more: 2, at: Date.now() };

test('what waits, in one list, and where each one leads', () => {
  const list = needs({ confirmations: [confirmation], alerts: [alert, { ...alert, sessionId: 's4', diffId: 'd1' }, { ...alert, sessionId: 's5', setup: 'w', kind: 'finished' }], questions: [question, { ...question, callId: 'q2', more: 0 }] });
  assert.deepEqual(list.map(needKey), ['c:c1', 'a:s2:attention', 'a:s4:d1', 'a:s5:w', 'q:s3:q1', 'q:s3:q2']);
  assert.deepEqual(
    list.map((need) => needRow(need).mark),
    ['?', '!', '!', '✓', '…', '…'],
  );
  assert.match(needRow(at(list, 4)).title, /\(\+ 2 more\)/);
  assert.deepEqual(
    list.map((need) => needPlace(need).view),
    ['alerts.questions', 'terminal.live', 'alerts.changes', 'agent-setup.review', 'terminal.live', 'terminal.live'],
  );
});

test('needs you: enter opens, x dismisses an open question', async () => {
  const link = createFakeLink({ 'get-confirmations': [confirmation], 'get-session-alerts': [alert], 'get-open-questions': [question], 'dismiss-open-question': null });
  const screen = await renderView(view('alerts.needs'), {}, link);
  assert.match(await screen.frame(), /Fix login asks/);
  await screen.press('return');
  assert.equal(screen.place().viewId, 'alerts.questions');
  await screen.press('down', 'down', 'x');
  assert.deepEqual(link.callsOf('dismiss-open-question'), [['q1']]);
  link.emit('confirmations-changed', []);
  await screen.destroy();
});

test('nothing waits, and an engine without open questions is not asked', async () => {
  const link = createFakeLink({ 'get-confirmations': [], 'get-session-alerts': [] }, { missing: ['get-open-questions'] });
  const screen = await renderView(view('alerts.needs'), {}, link);
  assert.match(await screen.frame(), /Nothing waits for you/);
  assert.equal(link.callsOf('get-open-questions').length, 0);
  await screen.destroy();
});

test('a question is answered yes only after a moment, and no at once', async () => {
  const link = createFakeLink({ 'get-confirmations': [confirmation], 'answer-confirmation': { ok: true } });
  const screen = await renderView(view('alerts.questions'), { focusOn: { id: 'c1' } }, link, { height: 30 });
  assert.match(await screen.frame(), /npm i/);
  await screen.press('y');
  assert.equal(link.callsOf('answer-confirmation').length, 0);
  await screen.run(() => wait(1100));
  await screen.press('y');
  assert.deepEqual(link.callsOf('answer-confirmation'), [['c1', true]]);
  link.answer('answer-confirmation', { ok: false });
  await screen.press('n');
  assert.deepEqual(link.callsOf('answer-confirmation')[1], ['c1', false]);
  assert.match(await screen.frame(), /answered or closed already/);
  await screen.destroy();
});

test('with no question, it says so', async () => {
  const screen = await renderView(view('alerts.questions'), {}, createFakeLink({ 'get-confirmations': [] }));
  assert.match(await screen.frame(), /No question waits/);
  await screen.destroy();
});

const diff = { sessionId: 's1', diffId: 'd1', oldFilePath: 'src/a.ts', oldContent: 'one\ntwo\n', newContent: 'one\nthree\n', tabName: 'a.ts' };

test('a change reads as a unified diff, and as nothing when the versions are the same', () => {
  assert.match(unifiedDiff(diff), /^--- a\/src\/a\.ts\n\+\+\+ b\/src\/a\.ts\n@@/);
  assert.equal(unifiedDiff({ ...diff, newContent: diff.oldContent }), '');
});

test('a change is accepted, rejected or edited', async () => {
  const link = createFakeLink({ 'list-pending-diffs': [diff, { ...diff, diffId: 'd2', oldFilePath: 'src/b.ts' }], 'mcp-diff-response': { ok: true }, 'mcp-diff-accept-edited': { ok: false } });
  const screen = await renderView(view('alerts.changes'), { focusOn: { diffId: 'd1' } }, link, { width: 100, height: 40 });
  assert.match(await screen.frame(), /three/);
  await screen.press('a');
  await screen.press('r');
  assert.deepEqual(link.callsOf('mcp-diff-response'), [
    ['s1', 'd1', 'accept'],
    ['s1', 'd1', 'reject'],
  ]);
  await screen.press('e', 'ctrl+s');
  assert.equal(link.callsOf('mcp-diff-response').length, 3);
  await screen.press('e');
  await screen.type('x');
  await screen.press('ctrl+s');
  assert.equal(link.callsOf('mcp-diff-accept-edited').length, 1);
  assert.match(await screen.frame(), /answered this change first/);
  await screen.press('e', 'escape');
  await screen.press('tab', 'down', 'tab', 'a');
  assert.equal(link.callsOf('mcp-diff-response').at(-1)?.[1], 'd2');
  await screen.destroy();
});

test('changes of one session only, the same file, and none at all', async () => {
  const link = createFakeLink({ 'list-pending-diffs': [{ ...diff, newContent: diff.oldContent }] });
  const screen = await renderView(view('alerts.changes'), { sessionId: 's1' }, link);
  assert.match(await screen.frame(), /No differences/);
  await screen.destroy();
  const none = await renderView(view('alerts.changes'), { sessionId: 'other' }, link);
  assert.match(await none.frame(), /No change waits/);
  await none.destroy();
});

const note = (id: number, extra: Partial<UserNotification> = {}): UserNotification => ({ id, sessionId: 's1', kind: 'attention', title: `Note ${id}`, body: 'Body', session: 'Fix', project: 'Web', count: 1, box: 'unread', createdAt: 0, lastAt: Date.now() - id, ...extra });

test('a notification reads with what it is about, and leads to it', () => {
  assert.equal(notificationRow(note(1, { count: 3 })).mark, '!');
  assert.match(notificationRow(note(1, { count: 3 })).detail ?? '', /×3/);
  assert.equal(notificationRow(note(1, { kind: 'finished', box: 'read' })).tone, 'muted');
  assert.equal(notificationRow(note(1, { kind: 'sent' })).tone, 'accent');
  assert.equal(notificationRow(note(1, { kind: 'sent' })).mark, '•');
  assert.equal(
    notificationText(
      note(1, {
        kind: 'sent',
        body: '',
        files: [
          { id: 'f', name: 'a.txt', size: 1 },
          { id: 'g', name: 'b', size: 1, gone: true },
        ],
      }),
    ),
    'Sent to you\nFiles: a.txt, b (gone)',
  );
  assert.equal(notificationPlace(note(1, { diffId: 'd' }))?.view, 'alerts.changes');
  assert.equal(notificationPlace(note(1, { setup: 'w' }))?.view, 'agent-setup.review');
  assert.equal(notificationPlace(note(1))?.view, 'terminal.live');
  assert.equal(notificationPlace(note(1, { sessionId: '' })), null);
  assert.equal(keyOfAction({ to: 'deleted', label: 'Delete' }, false), 'x');
  assert.equal(keyOfAction({ to: 'read', label: 'Mark all as read' }, true), 'shift+m');
});

const counts = { unread: 2, read: 1, archived: 1 };
const notifications = () =>
  createFakeLink({
    'get-notifications': (box: unknown, after: unknown) => {
      if (box !== 'unread') return { items: [note(5, { box: box === 'read' ? 'read' : 'archived', sessionId: '' })], counts, more: false };
      if (!after) return { items: [note(1), note(2, { diffId: 'd' })], counts, more: true };
      const next = Number(fieldsOf(after)['id']) + 1;
      return { items: [note(next)], counts, more: next < 4 };
    },
    'move-notifications': { counts },
    'delete-notifications': { counts },
    'move-all-notifications': { counts },
    'delete-all-notifications': { counts },
  });

test('the boxes: move one, move all, read older and delete with a question', async () => {
  const link = notifications();
  const screen = await renderView(view('alerts.notifications'), {}, link, { width: 120, height: 30 });
  assert.match(await screen.frame(), /Unread 2/);
  await screen.press('m');
  assert.deepEqual(link.callsOf('move-notifications'), [[[1], 'read']]);
  await shifted(screen, 'a');
  assert.equal(link.callsOf('move-all-notifications')[0]?.[1], 'archived');
  await screen.press('o');
  assert.match(await screen.frame(), /Note 3/);
  await screen.press('o');
  assert.match(await screen.frame(), /Note 4/);
  assert.match(await screen.frame(), /Note 3/);
  await screen.press('return');
  assert.equal(screen.place().viewId, 'terminal.live');
  await shifted(screen, 'x');
  await screen.press('n');
  assert.equal(link.callsOf('delete-all-notifications').length, 0);
  await shifted(screen, 'x');
  await screen.press('y');
  assert.equal(link.callsOf('delete-all-notifications').length, 1);
  await screen.press('right');
  assert.match(await screen.frame(), /Note 5/);
  await screen.press('return');
  assert.match(await screen.frame(), /Needs you/);
  await screen.press('a', 'u');
  await shifted(screen, 'u');
  await screen.press('right', 'x');
  assert.equal(link.callsOf('delete-notifications').length, 1);
  link.emit('notifications-changed', counts);
  await screen.destroy();
});

test('an empty box says so', async () => {
  const screen = await renderView(view('alerts.notifications'), {}, createFakeLink({ 'get-notifications': { items: [], counts, more: false } }));
  assert.match(await screen.frame(), /Nothing to read/);
  await shifted(screen, 'm');
  await screen.press('o');
  await screen.destroy();
});

test('a session that waits is listed, also when no alert was raised for it', async () => {
  const waiting = { sessionId: 's9', projectPath: '/w', name: 'Asks to edit' };
  const link = createFakeLink({
    'get-confirmations': [],
    'get-session-alerts': [],
    'get-open-questions': [],
    'get-project-tree': { projects: [] },
    'get-projects': [{ folder: 'f', projectPath: '/w', sessions: [waiting] }],
    'get-session-states': [{ sessionId: 's9', attention: true }],
    'get-session-notices': {},
  });
  const screen = await renderView(view('alerts.needs'), {}, link, { width: 100 });
  assert.match(await screen.frame(), /! Asks to edit\s+waits for you in its terminal/);
  await screen.press('return');
  assert.deepEqual([screen.place().viewId, screen.place().target.sessionId], ['terminal.live', 's9']);
  await screen.destroy();
});
