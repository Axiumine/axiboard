// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// A session that ends: a plain terminal, or one with no saved conversation, closes as on the desktop, and what stays
// offers only what can work.
import assert from 'node:assert/strict';
import { afterEach, test } from 'node:test';
import { deadOf, isDead, keepDead } from '../../src/ui/dead-sessions';
import type { LiveSessions } from '../../src/ui/live-sessions';
import { markRestarting } from '../../src/views/session-overview/memory';
import { rememberStart } from '../../src/views/sessions/start-again';
import { TerminalFront } from '../../src/views/terminal/agent-events';
import { keepOutput } from '../../src/views/terminal/last-output';
import { SessionTerminal } from '../../src/views/terminal/session-terminal';
import { createFakeLink, type Answers, type FakeLink, type FakeLinkOptions } from '../support/fake-link';
import type { Screen } from '../support/harness';
import { createHosts, renderInShell, type Rendered } from '../support/render-view';

const SESSIONS = [
  { sessionId: 'shell', projectPath: '/w', type: 'terminal' },
  { sessionId: 'saved', projectPath: '/w' },
];
const FOLDERS = [{ folder: '-w', projectPath: '/w', sessions: SESSIONS }];
const DATA: LiveSessions = { projects: [], folders: FOLDERS, live: {}, notices: { ready: new Set(), attention: new Set() }, confirmations: [], loading: false, error: null, reload: () => {} };

const shown = new Set<Screen>();
afterEach(async () => {
  for (const screen of shown) await screen.destroy();
  shown.clear();
});

function fake(extra: Answers = {}, options: FakeLinkOptions = {}): FakeLink {
  const link: FakeLink = createFakeLink(
    {
      'fit-terminal': { cols: 80, rows: 24 },
      'attach-terminal': (id: unknown) => {
        link.emit('terminal-reset', id, 'ready> ', 0, null);
        return { seq: 0 };
      },
      'detach-terminal': true,
      'unfit-terminal': null,
      'set-viewing': true,
      'list-pending-diffs': [],
      'get-projects': FOLDERS,
      ...extra,
    },
    options,
  );
  return link;
}

/** One box of the session 's', which no list holds: nothing of it was saved. */
async function box(link: FakeLink, resumed: string[] = []): Promise<Rendered> {
  const hosts = createHosts(link, 'terminal.live', { sessionId: 's' });
  const screen = await renderInShell(<SessionTerminal sessionId="s" front focused onPress={() => {}} onResumed={(id) => resumed.push(id)} />, hosts, { width: 160, height: 12 });
  shown.add(screen);
  return screen;
}

const end = (screen: Rendered, link: FakeLink, ...how: unknown[]): Promise<void> => screen.run(() => link.emit('process-exited', 's', ...how));

test('with no saved conversation and none to start again, no key is offered', async () => {
  const link = fake();
  const screen = await box(link);
  await end(screen, link, 0);
  assert.match(await screen.frame(), /not running, and it saved no conversation to resume\./);
  assert.deepEqual(screen.hints(), []);
  await screen.press('r');
  assert.deepEqual(link.callsOf('launch-session'), []);
});

test('a plain terminal started here is not started again by "r"', async () => {
  const link = fake();
  const screen = await box(link);
  rememberStart(screen.hosts.stores.preferences, 's', { mode: 'new', runtime: 'terminal', projectPath: '/w' });
  await end(screen, link, 0);
  assert.match(await screen.frame(), /saved no conversation to resume/);
  assert.deepEqual(screen.hints(), []);
});

test('one started here that saved no message is started again, under a new id', async () => {
  const link = fake({ 'launch-session': (spec: { mode: string }) => (spec.mode === 'new' ? { sessionId: 'next' } : { error: 'No saved conversation' }) });
  const resumed: string[] = [];
  const screen = await box(link, resumed);
  rememberStart(screen.hosts.stores.preferences, 's', { mode: 'new', runtime: 'claude', projectPath: '/w' });
  await end(screen, link, 0);
  assert.match(await screen.frame(), /ended before it saved a message\. Press r to start it again\./);
  assert.deepEqual(screen.hints(), [{ keys: 'r', label: 'start again' }]);
  keepDead(link, { sessionId: 's', projectPath: '/w' });
  await screen.press('r');
  assert.deepEqual(resumed, ['next']);
  // The new one takes the place of its row.
  assert.ok(!isDead(link, 's'));
});

test('one that died with nothing saved says how to get to Installation', async () => {
  const link = fake();
  const screen = await box(link);
  keepOutput(link, 's', 'claude: command not found');
  await end(screen, link, 127);
  assert.match(await screen.frame(), /Is its program installed\? i opens Installation\./);
  assert.deepEqual(screen.hints(), [{ keys: 'i', label: 'installation' }]);
  await screen.press('i');
  assert.equal(screen.place().viewId, 'installers.check');
});

test('a computer that cannot check itself is not sent to Installation', async () => {
  const link = fake({}, { missing: ['check-installation-part'] });
  const screen = await box(link);
  keepOutput(link, 's', 'boom');
  await end(screen, link, 1);
  assert.match(await screen.frame(), /saved no conversation/);
  assert.doesNotMatch(await screen.frame(), /Installation/);
});

async function front(link: FakeLink, viewId = 'sessions.list', sessionId?: string, data = DATA) {
  const target = sessionId ? { sessionId } : {};
  const hosts = createHosts(link, viewId, target);
  const screen = await renderInShell(<TerminalFront target={target} data={data} />, hosts);
  shown.add(screen);
  const { navigation, places } = hosts.navigation;
  return {
    preferences: hosts.stores.preferences,
    open: (view: string, id: string) => screen.run(() => navigation.open(view, { sessionId: id })),
    exit: (id: string, ...how: unknown[]) => screen.run(() => link.emit('process-exited', id, ...how)),
    history: () => {
      const { top, under } = places.get();
      return [...under, top].map((place) => [place.viewId, place.target.sessionId]);
    },
  };
}

test('a plain terminal that ends closes its view, and no Back leads to it, however it ended', async () => {
  const screen = await front(fake());
  await screen.open('terminal.live', 'shell');
  await screen.exit('shell', 1);
  assert.deepEqual(screen.history(), [['sessions.list', undefined]]);
});

test('ended while another view is on screen, it leaves the history under it; a project view about it stays', async () => {
  const screen = await front(fake());
  await screen.open('terminal.live', 'shell');
  await screen.open('git.changes', 'shell');
  await screen.open('terminal.live', 'saved');
  // Heard of again, there is nothing left to take out.
  await screen.exit('shell', 0);
  await screen.exit('shell', 0);
  assert.deepEqual(screen.history(), [
    ['sessions.list', undefined],
    ['git.changes', 'shell'],
    ['terminal.live', 'saved'],
  ]);
});

test('with nothing to go back to, the start page is shown', async () => {
  const screen = await front(fake(), 'terminal.live', 'shell');
  await screen.exit('shell', 0);
  assert.deepEqual(screen.history(), [['sessions.start', undefined]]);
});

test('a session the user ends before it saved a message leaves too; one saved, one that died and one being restarted stay', async () => {
  const screen = await front(fake());
  await screen.open('sessions.chat', 'empty');
  await screen.exit('empty', 0, null, true);
  assert.deepEqual(screen.history(), [['sessions.list', undefined]]);
  await screen.open('terminal.live', 'saved');
  await screen.exit('saved', 0);
  await screen.open('terminal.live', 'died');
  await screen.exit('died', 127);
  const done = markRestarting('again');
  await screen.open('terminal.live', 'again');
  await screen.exit('again', 0, null, true);
  done();
  assert.deepEqual(
    screen.history().map(([, id]) => id),
    [undefined, 'saved', 'died', 'again'],
  );
});

test('one started here that ends before the lists ever had it keeps its row; a terminal closes', async () => {
  const link = fake();
  const screen = await front(link);
  rememberStart(screen.preferences, 'quick', { mode: 'new', projectPath: '/w', projectId: 'p1', trackId: 't1', runtime: 'codex' });
  rememberStart(screen.preferences, 'bare', { mode: 'new', projectPath: '/x' });
  rememberStart(screen.preferences, 'plain', { mode: 'new', projectPath: '/w', runtime: 'terminal' });
  rememberStart(screen.preferences, 'nowhere', { mode: 'new', runtime: 'claude' });
  for (const id of ['quick', 'bare', 'plain', 'nowhere']) {
    await screen.open('terminal.live', id);
    await screen.exit(id, 127);
  }
  assert.deepEqual(
    [...deadOf(link).get().values()].map(({ modified, ...row }) => [typeof modified, row]),
    [
      ['string', { sessionId: 'quick', projectPath: '/w', projectId: 'p1', trackId: 't1', runtime: 'codex' }],
      ['string', { sessionId: 'bare', projectPath: '/x', runtime: 'claude' }],
    ],
  );
  assert.deepEqual(
    screen.history().map(([, id]) => id),
    [undefined, 'quick', 'bare', 'nowhere'],
  );
});

test('one that died before it saved a message keeps its row and its page; one the user ended, or a terminal, does not', async () => {
  const link = fake();
  const listed = [...SESSIONS, { sessionId: 'crash', projectPath: '/w' }, { sessionId: 'quit', projectPath: '/w' }];
  const data = { ...DATA, folders: [{ folder: '-w', projectPath: '/w', sessions: listed }] };
  const screen = await front(link, 'sessions.list', undefined, data);
  await screen.open('terminal.live', 'crash');
  await screen.exit('crash', 137, 9);
  await screen.exit('quit', 0);
  await screen.exit('shell', 1);
  await screen.exit('saved', 1);
  assert.deepEqual([...deadOf(link).get().keys()], ['crash']);
  assert.deepEqual(
    screen.history().map(([, id]) => id),
    [undefined, 'crash'],
  );
  // The user ends it after all, as by a restart that fails and a stop: its row goes.
  await screen.exit('crash', 0, null, true);
  assert.ok(!isDead(link, 'crash'));
});
