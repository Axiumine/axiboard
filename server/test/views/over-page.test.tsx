// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What comes by itself over any page: Axiboard's questions and the box that answers them, the note of a session back
// from Later, and what is offered at a limit.
import type { Project, Session } from '@axiboard/shared/remote/dto';
import type { WaitView } from '@axiboard/shared/remote/dto-agents-unattended';
import assert from 'node:assert/strict';
import { afterEach, test } from 'node:test';
import { AnswerLayer } from '../../src/ui/answer-layer';
import { SHORTCUTS } from '../../src/ui/commands';
import type { LiveSessions } from '../../src/ui/live-sessions';
import { useChips } from '../../src/ui/waiting';
import { chipText, choicesOf, waitOf } from '../../src/views/alerts/limit';
import { OverPage } from '../../src/views/alerts/over-page';
import { untilText } from '../../src/views/alerts/question-details';
import { createFakeLink, type Answers, type FakeLink } from '../support/fake-link';
import { createHosts, renderInShell, type Rendered } from '../support/render-view';
import { wait } from './support/pick';

const session = (sessionId: string, more: Partial<Session> = {}): Session => ({ sessionId, projectPath: '/w', name: sessionId, ...more });

const live = (sessions: readonly Session[]): LiveSessions => ({ projects: [] as Project[], folders: [{ folder: 'f', projectPath: '/w', sessions: [...sessions] }], live: {}, notices: { ready: new Set(), attention: new Set() }, confirmations: [], loading: false, error: null, reload: () => undefined });

function Chips() {
  return useChips().map(([id, chip]) => <text key={id} onMouseDown={chip.press}>{`chip ${chip.text}`}</text>);
}

const shown = new Set<Rendered>();

// A test that fails must not leave the intervals of its screen behind.
afterEach(async () => {
  for (const screen of shown) await screen.destroy();
  shown.clear();
});

async function draw(link: FakeLink, sessionId = '', sessions: readonly Session[] = []) {
  const hosts = createHosts(link, 'alerts.needs', {});
  const screen = await renderInShell(
    <>
      <Chips />
      <OverPage target={sessionId ? { sessionId } : {}} data={live(sessions)} />
      <AnswerLayer waiting={hosts.stores.waiting} dialogs={hosts.dialogs} />
    </>,
    hosts,
    { width: 100, height: 30 },
  );
  shown.add(screen);
  const command = async (id: string): Promise<void> => {
    const found = hosts.stores.commands.offered
      .get()
      .flat()
      .find((one) => one.id === id);
    assert.ok(found, id);
    await screen.run(() => found.run());
  };
  const offered = (): string[] =>
    hosts.stores.commands.offered
      .get()
      .flat()
      .map(({ id }) => id);
  const end = async (): Promise<void> => {
    await screen.destroy();
    shown.delete(screen);
  };
  return { screen, hosts, command, offered, end };
}

const question = (id: string, title: string) => ({ id, sessionId: 's1', from: 'Fix login', tool: 'run_task', title, details: [{ label: 'Command', value: 'npm i' }], askedAt: 0, expiresAt: Date.now() + 60_000 });

test('the time left is told in seconds, and then by the clock', () => {
  assert.equal(untilText(10_000, 0), 'No answer in 10 s counts as a no.');
  assert.equal(untilText(0, 10_000), 'No answer in 0 s counts as a no.');
  assert.match(untilText(600_000, 0), /^No answer by .+ \(10 min left\) counts as a no\.$/);
});

test('a question comes by itself, takes no key, and is answered in its box after a moment', async () => {
  const link = createFakeLink({ 'get-confirmations': [question('c1', 'Run a task?'), question('c2', 'Stop it?')], 'answer-confirmation': { ok: true } });
  const { screen, hosts, command, end } = await draw(link);
  const card = await screen.frame();
  assert.match(card, /Fix login asks/);
  assert.match(card, /Run a task\?/);
  assert.match(card, /ctrl\+] \. to read and answer · 1 more/);
  // Keys meant for a program answer nothing.
  await screen.press('y', 'n', 'return');
  assert.equal(link.callsOf('answer-confirmation').length, 0);
  await screen.click('Run a task?');
  assert.match(await screen.frame(), /Fix login asks \(1 of 2\)/);
  await screen.press('y');
  assert.equal(link.callsOf('answer-confirmation').length, 0);
  await screen.press('tab');
  assert.match(await screen.frame(), /Stop it\?/);
  await screen.run(() => wait(1100));
  await screen.press('y');
  assert.match(await screen.frame(), /Allow it\? Enter allows it, any other key goes back/);
  assert.equal(link.callsOf('answer-confirmation').length, 0);
  await screen.press('return');
  assert.deepEqual(link.callsOf('answer-confirmation'), [['c2', true]]);
  assert.equal(hosts.stores.waiting.box.get(), null);
  await command('answer-question');
  await screen.press('n');
  assert.deepEqual(link.callsOf('answer-confirmation')[1], ['c1', false]);
  await command('answer-question');
  await screen.press('escape');
  assert.equal(hosts.stores.waiting.box.get(), null);
  await end();
});

test('the box closes when nothing is left to answer, and no card is drawn over the questions themselves', async () => {
  const link = createFakeLink({ 'get-confirmations': [question('c1', 'Run a task?')] });
  const { screen, hosts, command, offered, end } = await draw(link);
  await command('answer-question');
  link.answer('get-confirmations', []);
  await screen.run(() => link.emit('confirmations-changed', []));
  assert.equal(hosts.stores.waiting.box.get(), null);
  assert.ok(!offered().includes('answer-question'));
  link.answer('get-confirmations', [question('c3', 'Again?')]);
  await screen.run(() => link.emit('confirmations-changed', []));
  assert.match(await screen.frame(), /Again\?/);
  await screen.run(() => hosts.stores.waiting.questionsShown.set(() => true));
  assert.doesNotMatch(await screen.frame(), /Again\?/);
  await screen.run(() => hosts.stores.waiting.questionsShown.set(() => false));
  await screen.run(() => hosts.stores.preferences.set(SHORTCUTS, { 'answer-question': null }));
  assert.match(await screen.frame(), /ctrl\+] space to read and answer/);
  link.answer('get-confirmations', () => Promise.reject(new Error('gone')));
  await command('answer-question');
  assert.match(await screen.frame(), /Error: gone/);
  await end();
});

test('the box takes one answer, however often the key is pressed before it closes', async () => {
  const slow = Promise.withResolvers<unknown>();
  const link = createFakeLink({ 'get-confirmations': [question('c1', 'Run a task?')], 'answer-confirmation': () => slow.promise });
  const { screen, command, end } = await draw(link);
  await command('answer-question');
  await screen.press('n', 'n');
  assert.deepEqual(link.callsOf('answer-confirmation'), [['c1', false]]);
  await screen.run(() => slow.resolve({ ok: true }));
  await end();
});

const note = { note: 'look at the logs', lastSentence: 'I stopped at the test.', files: ['a.ts', 'b.ts'], pullRequests: [{ url: 'https://example.invalid/pull/1', state: 'OPEN' }] };

test('a session back from Later says what was left, until got it', async () => {
  const link = createFakeLink({ 'get-agent-resume-note': note, 'dismiss-agent-resume-note': { ok: true } }, { missing: ['get-confirmations'] });
  const { screen, command, end } = await draw(link, 's1', [session('s1', { runtime: 'opencode' })]);
  const frame = await screen.frame();
  assert.match(frame, /Back from Later/);
  assert.match(frame, /Your note: look at the logs/);
  assert.match(frame, /Last said: I stopped at the test\./);
  assert.match(frame, /Files: a\.ts, b\.ts/);
  assert.match(frame, /pull\/1 · open/);
  link.answer('get-agent-resume-note', null);
  await command('got-it');
  assert.deepEqual(link.callsOf('dismiss-agent-resume-note'), [['s1']]);
  assert.doesNotMatch(await screen.frame(), /Back from Later/);
  await end();
  const empty = createFakeLink({ 'get-agent-resume-note': { note: '', lastSentence: '', files: [], pullRequests: [] }, 'dismiss-agent-resume-note': { ok: true } });
  const again = await draw(empty, 's2');
  // A click beside "Got it" does not take the note away.
  await again.screen.click('Back from Later');
  assert.equal(empty.callsOf('dismiss-agent-resume-note').length, 0);
  await again.screen.click('Got it');
  assert.deepEqual(empty.callsOf('dismiss-agent-resume-note'), [['s2']]);
  await again.end();
});

const HARNESSES = [
  { id: 'claude', label: 'Claude', enabled: true },
  { id: 'codex', label: 'Codex', enabled: true },
];
const FULL = { limits: [{ kind: 'session', percent: 100 }] };
const RESETS = Date.now() + 3_600_000;
const WAIT: WaitView = { id: 'w9', sessionId: 's9', session: 'Deploy', text: 'waits for the checks', kind: 'ci', createdAt: 0, expiresAt: 0 };

const atLimit = (more: Answers = {}): Answers => ({
  'get-claude-accounts': { accounts: [{ id: 'default' }], current: 'default', pending: false },
  'get-usage': FULL,
  'get-codex-usage': { limitReached: true },
  'get-harnesses': HARNESSES,
  'get-global-settings': { values: {} },
  'get-continue-at': { resetsAt: RESETS, waitId: null },
  'get-unattended-state': { waits: [WAIT], night: [] },
  'continue-at-reset': { ok: true, at: RESETS },
  'cancel-session-wait': { ok: true },
  ...more,
});

test('what can be chosen at a limit, and what the status line says', () => {
  const offer = { label: 'Claude', other: 'codex', resetsAt: RESETS, waitId: 'w1' };
  const choices = choicesOf(offer, [WAIT, { ...WAIT, id: 'w1' }]);
  assert.deepEqual(
    choices.map(({ id }) => id),
    ['continue', 'other', 'wait:w9'],
  );
  assert.match(choices[0]?.title ?? '', /^Continues at \d\d:\d\d\. Cancel$/);
  assert.equal(choices[1]?.title, 'Claude limit reached. Continue in another CLI');
  assert.deepEqual(choicesOf({ ...offer, other: undefined, resetsAt: null }, []), []);
  assert.deepEqual(choicesOf(null, []), []);
  assert.deepEqual([waitOf('wait:w9'), waitOf('other')], ['w9', null]);
  assert.match(chipText(offer, 0) ?? '', /^Continues at \d\d:\d\d$/);
  assert.equal(chipText({ ...offer, waitId: null }, 0), 'Claude limit');
  assert.deepEqual([chipText(null, 0), chipText(null, 1), chipText(null, 2)], [null, '1 waits to go on', '2 wait to go on']);
});

test('at the limit of the session in front: continue at the reset, in another CLI, or stop a wait', async () => {
  const link = createFakeLink(atLimit());
  const { screen, hosts, command, offered, end } = await draw(link, 's1', [session('s1')]);
  assert.match(await screen.frame(), /chip Claude limit/);
  assert.deepEqual(
    offered().filter((id) => id.startsWith('limit')),
    ['limit-reached', 'limit:continue', 'limit:other'],
  );
  await command('limit:continue');
  assert.deepEqual(link.callsOf('continue-at-reset'), [['s1']]);
  await command('limit:other');
  assert.deepEqual([hosts.navigation.places.get().top.viewId, hosts.navigation.places.get().top.target.focusOn], ['sessions.handoff', { runtime: 'codex' }]);
  await screen.click('chip Claude limit');
  assert.match(await screen.frame(), /Stop waiting: Deploy/);
  await screen.press('down', 'down', 'return');
  assert.deepEqual(link.callsOf('cancel-session-wait'), [['w9']]);
  await command('limit-reached');
  await screen.press('escape');
  assert.equal(link.callsOf('cancel-session-wait').length, 1);
  link.answer('get-continue-at', { resetsAt: RESETS, waitId: 'w1' });
  await screen.run(() => link.emit('unattended-changed'));
  assert.match(await screen.frame(), /chip Continues at \d\d:\d\d/);
  await command('limit:continue');
  assert.deepEqual(link.callsOf('cancel-session-wait')[1], ['w1']);
  await end();
});

test('a CLI that comes while the limit stands is offered', async () => {
  const link = createFakeLink(atLimit({ 'get-harnesses': HARNESSES.slice(0, 1) }));
  const { screen, offered, end } = await draw(link, 's1', [session('s1')]);
  assert.ok(!offered().includes('limit:other'));
  link.answer('get-harnesses', HARNESSES);
  await screen.run(() => link.emit('harnesses-changed'));
  assert.ok(offered().includes('limit:other'));
  await end();
});

test('Codex says its own limit, and with the offer off and no reset there is only what waits', async () => {
  const link = createFakeLink(atLimit({ 'get-global-settings': { values: { offerOtherCli: false } }, 'get-harnesses': [], 'get-continue-at': { resetsAt: null, waitId: null } }));
  const { screen, command, offered, end } = await draw(link, 's1', [session('s1', { runtime: 'codex' })]);
  assert.match(await screen.frame(), /chip codex limit/);
  assert.deepEqual(
    offered().filter((id) => id.startsWith('limit')),
    ['limit-reached'],
  );
  await command('limit-reached');
  assert.match(await screen.frame(), /codex limit reached/);
  await end();
});

test('the usage of the account of the session alone, and nothing for a plain terminal', async () => {
  const two = createFakeLink(atLimit({ 'get-claude-accounts': { accounts: [{ id: 'default' }, { id: 'work' }], current: 'work', pending: false } }));
  const first = await draw(two, 's1', [session('s1')]);
  assert.deepEqual(two.callsOf('get-usage'), [['work']]);
  await first.end();
  const pending = createFakeLink(atLimit({ 'get-claude-accounts': { accounts: [], current: '', pending: true }, 'get-unattended-state': { waits: [], night: [] } }));
  const second = await draw(pending, 's1', [session('s1')]);
  assert.equal(pending.callsOf('get-usage').length, 0);
  assert.doesNotMatch(await second.screen.frame(), /chip/);
  await second.end();
  const left = createFakeLink(atLimit({ 'get-usage': { limits: [{ kind: 'session', percent: 40 }] }, 'get-unattended-state': { waits: [], night: [] } }));
  const quota = await draw(left, 's1', [session('s1')]);
  assert.doesNotMatch(await quota.screen.frame(), /chip/);
  assert.ok(!quota.offered().includes('limit-reached'));
  await quota.end();
  const older = createFakeLink(atLimit(), { missing: ['get-claude-accounts', 'get-continue-at', 'get-unattended-state', 'get-agent-resume-note'] });
  const third = await draw(older, 's1', [session('s1')]);
  assert.match(await third.screen.frame(), /chip Claude limit/);
  await third.end();
  const plain = createFakeLink(atLimit({ 'get-unattended-state': { waits: [WAIT], night: [] } }));
  const fourth = await draw(plain, 't1', [session('t1', { type: 'terminal' })]);
  assert.match(await fourth.screen.frame(), /chip 1 waits to go on/);
  await fourth.command('limit-reached');
  assert.match(await fourth.screen.frame(), /Sessions that wait/);
  assert.equal(plain.callsOf('get-usage').length, 0);
  await fourth.end();
});
