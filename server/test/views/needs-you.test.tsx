// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// "Needs you": everything that waits in every project, its buttons, its block on the side bar and the open questions of
// the notification centre.
import type { EveryNeed } from '@axiboard/shared/overview/everywhere';
import type { Row } from '@axiboard/shared/overview/types';
import type { Project } from '@axiboard/shared/remote/dto';
import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { ViewDefinition } from '../../src/ui/contract';
import type { LiveSessions } from '../../src/ui/live-sessions';
import { useBlockRows, useChips } from '../../src/ui/waiting';
import { VIEWS } from '../../src/views/alerts/index';
import { answersOf, blockRows, bodyOf, LISTED, needKey, placeOf, questionOf } from '../../src/views/alerts/model';
import { NeedsBlock } from '../../src/views/alerts/needs-block';
import { createFakeLink, type Answers, type FakeLink } from '../support/fake-link';
import { createHosts, renderInShell } from '../support/render-view';
import { viewIn, wait } from './support/pick';
import { renderView } from './support/screens';

const view = (id: string): ViewDefinition => viewIn(VIEWS, id);
const needs = view('alerts.needs');

const MINUTE = 60_000;
const ago = (minutes: number): number => Date.now() - minutes * MINUTE;
const ready = (value: unknown) => ({ state: 'ready', value, readAt: Date.now() });

const confirmation = { id: 'c1', sessionId: 's2', from: 'Fix map', tool: 'run_task', title: 'Run a task?', details: [{ label: 'Command', value: 'npm run deploy' }], askedAt: ago(8), expiresAt: Date.now() + 10 * MINUTE };

const WAITS = [
  { sessionId: 's1', session: 'Fix login', projectId: 'web', kind: 'permission', askedAt: ago(9), call: { callId: 'call1', tool: 'Bash', text: 'npm test -- --coverage' } },
  { sessionId: 's2', session: 'Fix map', projectId: 'web', kind: 'confirmation', askedAt: ago(8), confirmation },
  { sessionId: 's3', session: 'Refactor', projectId: null, kind: 'question', askedAt: ago(7), callId: 'q1', text: 'Red or blue?', more: 0 },
  { sessionId: 's4', session: 'Review it', projectId: 'web', kind: 'diff', askedAt: ago(6), diffId: 'd1', file: 'src/a.ts' },
];

const rejected = { id: 'e1', title: 'Commit e1', state: 'rejected', sender: null, sessionId: null, since: ago(60), blockedBy: null, failure: null, fix: { sessionId: null, offered: true } };
const queue = { enabled: true, unsupported: null, repository: 'web', landing: 'push', target: 'main', paused: false, drain: 'idle', problem: null, items: [rejected], titles: {} };

const VALUES: Record<string, unknown> = { factory: { jobs: [] }, queue, mine: { parts: [] }, setup: { folders: [{ path: '/w', name: 'web', files: 2 }] } };

const project = (id: string, name: string, root: string, status: Project['status'] = 'active'): Project => ({ id, name, root, status, snoozedUntil: null, defaultCwd: null, folders: [], tracks: [], schedules: [], sessions: [] });
const PROJECTS = [project('web', 'Web', '/w'), project('old', 'Old', '/o', 'done')];

function answers(waiting: unknown = ready({ items: WAITS }), more: Answers = {}): Answers {
  return {
    'get-project-tree': { projects: PROJECTS },
    'read-overview-source': (_project: unknown, name: unknown) => (name === 'waiting' ? waiting : ready(VALUES[String(name)])),
    'answer-permission': { ok: true },
    'answer-confirmation': { ok: true },
    'dismiss-open-question': null,
    'merge-queue-action': { ok: true },
    ...more,
  };
}

const open = (link: FakeLink, need?: string) => renderView(needs, need ? { focusOn: { need } } : {}, link, { width: 100, height: 30 });

const row = (key: string, rest: Partial<Row> = {}): Row => ({ key, text: 'Row', icon: 'dot', ...rest });

test('the buttons, the words, the place and the side bar rows of a need', () => {
  const allow = { label: 'Allow', action: { op: 'answer-confirmation', id: 'c', yes: true }, confirm: 'Allow this?\n\nRun it\nCommand: ls' } as const;
  const deny = { label: "Don't allow", action: { op: 'answer-confirmation', id: 'c', yes: false } } as const;
  const look = { label: 'Look', action: { op: 'open-agent-setup' } } as const;
  assert.deepEqual(answersOf({ buttons: [deny, allow, look] }), { yes: allow, no: deny, others: [look] });
  // What Enter does already has no key of its own.
  assert.deepEqual(answersOf({ buttons: [look], open: look.action }).others, []);
  assert.deepEqual(answersOf({}), { yes: undefined, no: undefined, others: [] });
  assert.equal(bodyOf(row('confirmation:c', { buttons: [deny, allow] })), 'Run it\nCommand: ls');
  assert.equal(bodyOf(row('j', { detail: 'Which one?', state: 'needs you' })), 'Which one? · needs you');
  assert.equal(questionOf(row('question:s3:toolu:1')), 'toolu:1');
  assert.equal(questionOf(row('plan:s3:')), null);
  assert.deepEqual(placeOf(row('confirmation:c1')), { view: 'alerts.questions', target: { focusOn: { id: 'c1' } } });
  assert.deepEqual(placeOf(row('diff:s4:d:1')), { view: 'alerts.changes', target: { focusOn: { diffId: 'd:1' } } });
  assert.deepEqual(placeOf(row('plan:s5:', { open: { op: 'open-session', id: 's5' } })), { view: 'terminal.live', target: { sessionId: 's5' } });
  assert.equal(placeOf(row('e1', { open: { op: 'open-agent-setup' } })), null);
  assert.equal(placeOf(row('e1')), null);
  const need = (key: string, projectId: string | null): EveryNeed => ({ place: 1, at: null, from: 'Sessions', projectId, project: '', row: row(key) });
  assert.equal(needKey(need('plan:s:', null)), ':Sessions:plan:s:');
  const many = blockRows(Array.from({ length: LISTED + 2 }, (_, at) => need(`attention:s${at}:`, 'web')));
  assert.deepEqual([many.length, many[0]?.title, many[0]?.detail, many.at(-1)?.title], [LISTED + 2, 'Needs you', String(LISTED + 2), '+2 more']);
  // Who waits, then under it what it asks, which leads to the same place and takes no cursor.
  const [, who, asks] = blockRows([{ ...need('attention:s1:', 'web'), project: 'Web', row: row('permission:s1:c', { text: 'Fix the login of the shop', detail: 'Which one?' }) }]);
  assert.deepEqual([who?.title, who?.detail, who?.heading], ['Fix the login of the shop', undefined, undefined]);
  assert.deepEqual([asks?.title, asks?.more, asks?.heading, asks?.below, asks?.target, asks?.viewId], ['Which one?', 'Web', true, true, who?.target, who?.viewId]);
  assert.deepEqual([who?.search, asks?.search], ['Fix the login of the shop Web · Which one?', 'Fix the login of the shop Web · Which one?']);
  // As on the desktop, the side bar has nothing of it while nothing waits.
  assert.deepEqual(blockRows([]), []);
});

test('a permission is read whole, and allowed only once the list has been still', async () => {
  const link = createFakeLink(answers());
  const screen = await open(link);
  // Its end is seen once it is laid out.
  await screen.run(() => wait(200));
  const frame = await screen.frame();
  assert.match(frame, /Fix login/);
  assert.match(frame, /npm test -- --coverage/);
  assert.match(frame, /Web · wants to run/);
  assert.match(frame, /y allow \(wait a moment\) · n deny/);
  await screen.press('y');
  assert.equal(link.callsOf('answer-permission').length, 0);
  await screen.run(() => wait(900));
  await screen.press('y');
  assert.match(await screen.frame(), /Allow it\? Enter allows it, any other key goes back/);
  assert.equal(link.callsOf('answer-permission').length, 0);
  await screen.press('return');
  assert.deepEqual(link.callsOf('answer-permission'), [['s1', 'call1', true]]);
  link.answer('answer-permission', { error: 'The session does not ask this any more.' });
  await screen.press('n');
  assert.deepEqual(link.callsOf('answer-permission')[1], ['s1', 'call1', false]);
  assert.match(await screen.frame(), /does not ask this any more/);
  await screen.press('tab', 'return');
  assert.deepEqual([screen.place().viewId, screen.place().target.sessionId], ['terminal.live', 's1']);
  await screen.press('tab', 'return');
  assert.equal(screen.place().viewId, 'terminal.live');
});

test('no yes is taken where the command was not on screen at the size the window has', async () => {
  const link = createFakeLink(answers());
  const screen = await open(link);
  await screen.run(() => wait(1100));
  await screen.resize(60, 6);
  await screen.run(() => wait(1100));
  await screen.press('y');
  assert.match(screen.hosts.dialogs.notice.get()?.text ?? '', /Read to the end first|too small/);
  assert.doesNotMatch(await screen.frame(), /Enter allows it/);
  await screen.press('return');
  assert.deepEqual(link.callsOf('answer-permission'), []);
  await screen.destroy();
});

test('a permission of a session in no project is answered too', async () => {
  const waiting = { items: [{ ...WAITS[0], projectId: null }] };
  const link = createFakeLink(answers(ready(waiting), { 'read-overview-source': (_project: unknown, name: unknown) => ready(name === 'waiting' ? waiting : { jobs: [], items: [], parts: [], folders: [], target: 'main' }) }));
  const screen = await open(link);
  await screen.press('n');
  assert.deepEqual(link.callsOf('answer-permission'), [['s1', 'call1', false]]);
  await screen.destroy();
});

test('a question of Axiboard\'s is allowed by "y" and then Enter, with all of it in sight', async () => {
  const link = createFakeLink(answers());
  const screen = await open(link, 'web:Sessions:confirmation:c1');
  assert.match(await screen.frame(), /Command: npm run deploy/);
  await screen.run(() => wait(1100));
  await screen.press('y');
  // Prepared here, with all of it above: Enter gives it, and no dialog asks once more.
  assert.match(await screen.frame(), /Allow it\? Enter allows it/);
  assert.equal(link.callsOf('answer-confirmation').length, 0);
  await screen.press('return');
  assert.equal(screen.hosts.dialogs.asked.get().length, 0);
  assert.deepEqual(link.callsOf('answer-confirmation'), [['c1', true]]);
  await screen.press('n');
  assert.deepEqual(link.callsOf('answer-confirmation')[1], ['c1', false]);
  await screen.press('return');
  assert.deepEqual([screen.place().viewId, screen.place().target.focusOn], ['alerts.questions', { id: 'c1' }]);
});

test('an open question is answered in its session or dismissed; a change, the queue and the setup lead to their views', async () => {
  const link = createFakeLink(answers());
  const screen = await open(link, ':Sessions:question:s3:q1');
  assert.match(await screen.frame(), /x dismiss|Red or blue/);
  await screen.press('x');
  assert.deepEqual(link.callsOf('dismiss-open-question'), [['q1']]);
  await screen.press('return');
  assert.equal(screen.place().target.sessionId, 's3');
  await screen.press('down', 'return');
  assert.deepEqual([screen.place().viewId, screen.place().target.focusOn], ['alerts.changes', { diffId: 'd1' }]);
  // A fixer is a session that runs: "b" alone starts none.
  await screen.press('down', 'b');
  assert.match(await screen.frame(), /Fixer\? Enter allows it, any other key goes back/);
  assert.deepEqual(link.callsOf('merge-queue-action'), []);
  await screen.press('return');
  assert.deepEqual(link.callsOf('merge-queue-action'), [['web', { op: 'start-fixer', entryId: 'e1' }]]);
  await screen.press('return');
  assert.equal(screen.place().viewId, 'merge-queue.queue');
  await screen.press('down', 'return');
  assert.deepEqual([screen.place().viewId, screen.place().target.projectId], ['agent-setup.review', 'web']);
});

test('the fixer of a rejected commit opens on its terminal, as on the desktop', async () => {
  const fixed = { ...queue, items: [{ ...rejected, fix: { sessionId: 'f1', offered: true } }] };
  const sources: Record<string, unknown> = { ...VALUES, waiting: { items: [] }, queue: fixed, setup: { folders: [] } };
  const link = createFakeLink(answers(ready({ items: [] }), { 'read-overview-source': (_project: unknown, name: unknown) => ready(sources[String(name)]) }));
  const screen = await open(link);
  await screen.press('b');
  assert.deepEqual([screen.place().viewId, screen.place().target.sessionId], ['terminal.live', 'f1']);
  await screen.destroy();
});

test('a second no does not refuse what slid under the cursor', async () => {
  let items: unknown[] = [WAITS[0], { ...WAITS[0], sessionId: 's9', session: 'Next one', askedAt: ago(1), call: { callId: 'call9', tool: 'Bash', text: 'ls' } }];
  const link = createFakeLink(answers(ready({ items }), { 'read-overview-source': (_project: unknown, name: unknown) => (name === 'waiting' ? ready({ items }) : ready(VALUES[String(name)])) }));
  const screen = await open(link);
  await screen.press('n');
  items = items.slice(1);
  await screen.run(() => link.emit('overview-source-changed', null, ['waiting']));
  assert.doesNotMatch(await screen.frame(), /Fix login/);
  await screen.press('n');
  assert.deepEqual(link.callsOf('answer-permission'), [['s1', 'call1', false]]);
  await screen.run(() => wait(1100));
  await screen.press('n');
  assert.deepEqual(link.callsOf('answer-permission')[1], ['s9', 'call9', false]);
  await screen.destroy();
});

test('what changes is read again, and an older event is left', async () => {
  const link = createFakeLink(answers());
  const screen = await open(link);
  const reads = () => link.callsOf('read-overview-source').length;
  const before = reads();
  await screen.run(() => link.emit('overview-source-changed', null, 'waiting'));
  assert.equal(reads(), before);
  await screen.run(() => link.emit('overview-source-changed', 'web', ['waiting', 'queue']));
  assert.ok(reads() > before);
  await screen.run(() => link.emit('overview-source-changed', null, ['factory']));
  await screen.run(() => link.emit('projects-changed', 'project'));
  assert.match(await screen.frame(), /Fix login/);
});

test('nothing waits, and what cannot be read is said', async () => {
  const none = await open(createFakeLink({ ...answers(ready({ items: [] })), 'get-project-tree': { projects: [] } }));
  assert.match(await none.frame(), /Nothing needs you/);
  await none.destroy();
  const failed = await open(createFakeLink(answers({ state: 'error', message: 'the sessions could not be read' })));
  assert.match(await failed.frame(), /Error: the sessions could not be read/);
  await failed.destroy();
  const noTree = await open(createFakeLink({ 'get-project-tree': () => Promise.reject(new Error('no projects')) }));
  assert.match(await noTree.frame(), /Error: no projects/);
  await noTree.destroy();
  const older = await open(createFakeLink(answers(), { missing: ['read-overview-source'] }));
  assert.match(await older.frame(), /Loading…/);
});

function Probe() {
  const rows = useBlockRows();
  const chips = useChips();
  return (
    <box flexDirection="column">
      {rows.map((one) => (
        <text key={one.key}>{`${one.title} ${one.detail ?? ''}`}</text>
      ))}
      {chips.map(([id, chip]) => (
        <text key={id} onMouseDown={chip.press}>{`chip ${chip.text}`}</text>
      ))}
    </box>
  );
}

const live = (loading: boolean): LiveSessions => ({ projects: PROJECTS, folders: [], live: {}, notices: { ready: new Set<string>(), attention: new Set<string>() }, confirmations: [], loading, error: null, reload: () => undefined });

test('the block and the count of what waits, whatever view is on screen', async () => {
  const link = createFakeLink(answers());
  const hosts = createHosts(link, 'alerts.needs', {});
  const screen = await renderInShell(
    <>
      <NeedsBlock target={{}} data={live(false)} />
      <Probe />
    </>,
    hosts,
  );
  const frame = await screen.frame();
  assert.match(frame, /Needs you 6/);
  assert.match(frame, /\+2 more/);
  await screen.click('chip ! 6 need you');
  assert.equal(screen.place().viewId, 'alerts.needs');
  await screen.destroy();
});

test('one need is counted as one, and nothing is read while the projects are', async () => {
  const one = createFakeLink(answers(ready({ items: [WAITS[0]] }), { 'read-overview-source': (_project: unknown, name: unknown) => ready(name === 'waiting' ? { items: [WAITS[0]] } : { jobs: [], items: [], parts: [], folders: [], target: 'main' }) }));
  const screen = await renderInShell(
    <>
      <NeedsBlock target={{}} data={live(false)} />
      <Probe />
    </>,
    createHosts(one, 'alerts.needs', {}),
  );
  assert.match(await screen.frame(), /chip ! 1 needs you/);
  await screen.destroy();
  const waiting = createFakeLink(answers());
  const loading = await renderInShell(<NeedsBlock target={{}} data={live(true)} />, createHosts(waiting, 'alerts.needs', {}));
  assert.equal(waiting.callsOf('read-overview-source').length, 0);
  await loading.destroy();
});

const question = { sessionId: 's3', callId: 'q1', session: 'Refactor', project: 'Web', text: 'Red or blue?', more: 2, at: Date.now() };
const counts = { unread: 0, read: 0, archived: 0 };
const centre = (values: Record<string, unknown>) => createFakeLink({ 'get-notifications': { items: [], counts, more: false }, 'get-global-settings': { values }, 'get-open-questions': [question, { ...question, callId: 'q2', project: null, more: 0 }], 'dismiss-open-question': null });

test('the notification centre has the open questions above, to answer or to dismiss', async () => {
  const link = centre({});
  const screen = await renderView(view('alerts.notifications'), {}, link, { width: 120, height: 30 });
  assert.match(await screen.frame(), /Refactor: Red or blue\? \(\+ 2 more\)/);
  await screen.press('x');
  assert.deepEqual(link.callsOf('dismiss-open-question'), [['q1']]);
  await screen.press('down', 'return');
  assert.deepEqual([screen.place().viewId, screen.place().target.sessionId], ['terminal.live', 's3']);
  await screen.destroy();
  const off = await renderView(view('alerts.notifications'), {}, centre({ showOpenQuestions: false }));
  assert.doesNotMatch(await off.frame(), /Red or blue/);
  await off.destroy();
  const older = createFakeLink({ 'get-notifications': { items: [], counts, more: false } }, { missing: ['get-open-questions'] });
  await renderView(view('alerts.notifications'), {}, older);
  assert.equal(older.callsOf('get-global-settings').length, 0);
});
