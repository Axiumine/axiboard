// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What waits for the user: the questions, the changes to review and the notifications (needs-you.test.tsx has the list).
import { fieldsOf } from '../../../src/common/unknown-values';
import { shifted, viewIn } from './support/pick';
import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { UserNotification } from '@axiboard/shared/notifications-model';
import { VIEWS } from '../../src/views/alerts/index';
import type { ViewDefinition } from '../../src/ui/contract';
import { keyOfAction, notificationPlace, notificationRow, notificationText } from '../../src/views/alerts/notifications-model';
import { unifiedDiff } from '../../src/views/alerts/changes-view';
import { createFakeLink } from '../support/fake-link';
import { renderView } from './support/screens';

const view = (id: string): ViewDefinition => viewIn(VIEWS, id);
const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

const confirmation = { id: 'c1', sessionId: 's1', from: 'Fix login', tool: 'start_session', title: 'Start a session?', details: [{ label: 'Command', value: 'npm i' }], askedAt: 0, expiresAt: Date.now() + 60_000 };

test('a question is answered yes only after a moment, and no at once', async () => {
  const link = createFakeLink({ 'get-confirmations': [confirmation], 'answer-confirmation': { ok: true } });
  const screen = await renderView(view('alerts.questions'), { focusOn: { id: 'c1' } }, link, { height: 30 });
  assert.match(await screen.frame(), /npm i/);
  await screen.press('y');
  assert.equal(link.callsOf('answer-confirmation').length, 0);
  await screen.run(() => wait(1100));
  await screen.press('y');
  assert.match(await screen.frame(), /Allow it\? Enter allows it, any other key goes back/);
  assert.equal(link.callsOf('answer-confirmation').length, 0);
  await screen.press('return');
  assert.deepEqual(link.callsOf('answer-confirmation'), [['c1', true]]);
  link.answer('answer-confirmation', { ok: false });
  await screen.press('n');
  assert.deepEqual(link.callsOf('answer-confirmation')[1], ['c1', false]);
  assert.match(await screen.frame(), /answered or closed already/);
  await screen.destroy();
});

test('the line under a question says when its yes is taken', async () => {
  const link = createFakeLink({ 'get-confirmations': [confirmation], 'answer-confirmation': { ok: true } });
  const screen = await renderView(view('alerts.questions'), {}, link, { height: 30 });
  // Its end is seen before it has stood there long enough.
  await screen.run(() => wait(200));
  assert.match(await screen.frame(), /y allow \(wait a moment\) · n do not allow/);
  await screen.run(() => wait(1000));
  assert.match(await screen.frame(), /y allow · n do not allow/);
  await screen.destroy();
});

test('a second press does not answer the question that slid up', async () => {
  const link = createFakeLink({ 'get-confirmations': [confirmation], 'answer-confirmation': { ok: true } });
  const screen = await renderView(view('alerts.questions'), {}, link, { height: 30 });
  await screen.press('n');
  link.answer('get-confirmations', [{ ...confirmation, id: 'c2', title: 'Stop it?' }]);
  await screen.run(() => link.emit('confirmations-changed', []));
  assert.match(await screen.frame(), /Stop it\?/);
  await screen.press('n');
  assert.deepEqual(link.callsOf('answer-confirmation'), [['c1', false]]);
  await screen.run(() => wait(1100));
  await screen.press('n');
  assert.deepEqual(link.callsOf('answer-confirmation')[1], ['c2', false]);
  await screen.destroy();
});

test('a command on one long line is wrapped: its end is read before a yes', async () => {
  const long = `echo ${'x'.repeat(2500)}\nTHE-END`;
  const link = createFakeLink({ 'get-confirmations': [{ ...confirmation, details: [{ label: 'Command', value: long }] }], 'answer-confirmation': { ok: true } });
  const screen = await renderView(view('alerts.questions'), {}, link, { width: 80, height: 24 });
  await screen.run(() => wait(1100));
  assert.doesNotMatch(await screen.frame(), /THE-END/);
  await screen.press('y');
  assert.equal(link.callsOf('answer-confirmation').length, 0);
  await screen.press('end');
  await screen.run(() => wait(200));
  assert.match(await screen.frame(), /THE-END/);
  await screen.press('y', 'return');
  assert.deepEqual(link.callsOf('answer-confirmation'), [['c1', true]]);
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
  // A change that just came takes no answer for a moment.
  await screen.press('a');
  assert.equal(link.callsOf('mcp-diff-response').length, 0);
  await screen.run(() => wait(1100));
  await screen.press('a');
  assert.match(await screen.frame(), /Accept the change of a\.ts\? Enter allows it, any other key goes back/);
  assert.equal(link.callsOf('mcp-diff-response').length, 0);
  await screen.press('return');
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
  await screen.press('tab', 'down', 'tab', 'a', 'return');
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
  assert.equal(notificationPlace(note(1, { diffId: 'd' }), true)?.view, 'alerts.changes');
  assert.equal(notificationPlace(note(1, { setup: 'w' }), true)?.view, 'agent-setup.review');
  assert.equal(notificationPlace(note(1), true)?.view, 'terminal.live');
  // A session that does not run shows its last messages.
  assert.equal(notificationPlace(note(1), false)?.view, 'sessions.chat');
  assert.equal(notificationPlace(note(1, { sessionId: '' }), false), null);
  assert.equal(notificationPlace(note(1, { sessionId: 'client:app' }), false)?.view, 'alerts.questions');
  assert.deepEqual(notificationPlace(note(1, { sessionId: '', agent: 'a1/memory' }), false), { view: 'agents.page', target: { focusOn: { id: 'a1', tab: 'memory' } } });
  assert.deepEqual(notificationPlace(note(1, { sessionId: '', agent: 'unattended/brief' }), false), { view: 'away.main', target: {} });
  assert.match(notificationRow(note(1, { session: 'Note 1', project: null, files: [{ id: 'f', name: 'a.txt', size: 1 }] })).detail ?? '', /a\.txt/);
  assert.doesNotMatch(notificationRow(note(1, { session: 'Note 1', project: null })).detail ?? '', /Note/);
  // What is said with no session is no session's: the morning summary, and the quota reserve, which names no agent.
  const ofNone = { kind: 'agent', sessionId: '', session: 'A session', project: null } as const;
  assert.match(notificationRow(note(1, { ...ofNone, agent: 'unattended/brief' })).detail ?? '', /^Axiboard Server · /);
  assert.match(notificationRow(note(1, ofNone)).detail ?? '', /^Axiboard Server · /);
  assert.match(notificationRow(note(1, { kind: 'agent', agent: 'a1/memory' })).detail ?? '', /^Fix · Web · /);
  assert.equal(keyOfAction({ to: 'deleted', label: 'Delete' }, false), 'x');
  assert.equal(keyOfAction({ to: 'read', label: 'Mark all as read' }, true), 'shift+m');
});

const counts = { unread: 2, read: 1, archived: 1 };
const pages = (box: unknown, after: unknown) => {
  if (box !== 'unread') return { items: [note(5, { box: box === 'read' ? 'read' : 'archived', sessionId: '' })], counts, more: false };
  if (!after) return { items: [note(1), note(2, { diffId: 'd' })], counts, more: true };
  const next = Number(fieldsOf(after)['id']) + 1;
  return { items: [note(next)], counts, more: next < 4 };
};
const notifications = () =>
  createFakeLink(
    {
      'get-notifications': pages,
      'get-session-states': [{ sessionId: 's1' }],
      'move-notifications': { counts },
      'delete-notifications': { counts },
      'move-all-notifications': { counts },
      'delete-all-notifications': { counts },
    },
    { computer: { 'open-notification': { opened: true } } },
  );

test('the boxes: move one, move all, read older and delete with a question', async () => {
  const link = notifications();
  const screen = await renderView(view('alerts.notifications'), {}, link, { width: 120, height: 30 });
  assert.match(await screen.frame(), /Unread 2/);
  await screen.press('m');
  assert.deepEqual(link.callsOf('move-notifications'), [[[1], 'read']]);
  await shifted(screen, 'a');
  assert.equal(link.callsOf('move-all-notifications')[0]?.[1], 'archived');
  // With what was sent to this computer, which its boxes list too.
  assert.equal(link.callsOf('move-all-notifications')[0]?.at(-1), true);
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
  assert.equal(link.callsOf('delete-all-notifications')[0]?.at(-1), true);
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

test('the keys of a notification and of the whole box are written, and listed as the others are', async () => {
  const screen = await renderView(view('alerts.notifications'), {}, notifications(), { width: 160, height: 30 });
  assert.match(await screen.frame(), /Mark as read \(m\)[\s\S]*Mark all as read \(shift\+m\) · Archive all \(shift\+a\) · Delete all \(shift\+x\)/);
  assert.deepEqual(
    screen
      .hints()
      .map((hint) => hint.label)
      .filter((label) => label.includes('all')),
    ['mark all as read', 'archive all', 'delete all'],
  );
  await screen.destroy();
});
