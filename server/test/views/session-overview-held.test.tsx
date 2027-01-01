// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What is typed from the moment the Session Overview asks for a session until its card has the keyboard: it reaches no
// other session, and goes to the new one or is dropped and said. And where a squad started from the page goes.
import assert from 'node:assert/strict';
import { afterEach, test, type TestContext } from 'node:test';
import { assertInOrder } from '../support/in-order';
import { createNavigationHost } from '../../src/ui/navigation';
import { createShellStores } from '../../src/ui/shell-stores';
import { cardChosen, starting } from '../../src/views/session-overview/holding';
import { pageMemory } from '../../src/views/session-overview/memory';
import { stayingOn } from '../../src/views/session-overview/staying';
import { VIEWS as SESSIONS } from '../../src/views/sessions/index';
import { start } from '../../src/views/sessions/session-actions';
import { afterStart } from '../../src/views/terminal/after-start';
import { createFakeLink, type FakeLink } from '../support/fake-link';
import { answer } from './screen';
import { fakeNavigation } from './support/fakes';
import { all, closeScreens, FOLDERS, show, type Overview } from './support/overview';
import { viewIn } from './support/pick';
import { renderView } from './support/screens';

afterEach(closeScreens);

const NOT_SENT = 'What you typed while the new session was starting was not sent.';

const BRAND_NEW = { folder: 'x', projectPath: '/work/harbor-app', sessions: [{ sessionId: 'n1', name: 'Brand new', projectId: 'harbor', projectPath: '/work/harbor-app', runtime: 'claude', modified: new Date().toISOString() }] };

/** The computer lists the new session: its card comes. */
const listed = (screen: Overview): Promise<void> =>
  screen.run(() => {
    screen.link.answer('get-projects', [...FOLDERS, BRAND_NEW]);
    screen.link.answer('get-session-states', [{ sessionId: 's1' }, { sessionId: 's2' }, { sessionId: 'n1' }]);
    screen.link.emit('projects-changed');
  });

/** All that was typed into a session. */
const into = (screen: Overview, sessionId: string): string =>
  screen.link
    .callsOf('terminal-input')
    .filter(([to]) => to === sessionId)
    .map(([, data]) => String(data))
    .join('');

const others = (screen: Overview): string => into(screen, 's1') + into(screen, 's2');

const said = (screen: Overview): string | undefined => screen.hosts.dialogs.notice.get()?.text;

function slowLaunch(link: FakeLink): PromiseWithResolvers<unknown> {
  const slow = Promise.withResolvers<unknown>();
  link.answer('launch-session', () => slow.promise);
  return slow;
}

/** "New session like this one" of the first card; `held` mocks the timers from the moment it is asked. */
async function likeThisOne(screen: Overview, held?: TestContext): Promise<void> {
  await screen.rightClick('Add the tide table');
  // After the click, which waits on a timer of its own.
  held?.mock.timers.enable({ apis: ['setTimeout'] });
  await answer(screen, 'new');
}

const wide = (): Promise<Overview> => show({ width: 160, height: 40 });

test('keys typed once a session is asked from a card go to no other, then to the new one', async () => {
  const screen = await wide();
  const slow = slowLaunch(screen.link);
  await likeThisOne(screen);
  await screen.type('zz');
  await screen.paste('pasted');
  await screen.run(() => slow.resolve({ sessionId: 'n1' }));
  // Answered, and its card is not listed yet.
  await screen.type('yy');
  assert.doesNotMatch(others(screen), /[yz]|pasted/);
  await listed(screen);
  assertInOrder(into(screen, 'n1'), 'zz', 'pasted', 'yy');
  assert.doesNotMatch(others(screen), /[yz]|pasted/);
  assert.equal(screen.place().target.sessionId, 'n1');
  assert.equal(said(screen), undefined);
});

test('back from the New session form the new card is in front, and takes what was typed meanwhile', async () => {
  const screen = await wide();
  const slow = slowLaunch(screen.link);
  await screen.command('cards-new');
  assert.equal(screen.place().viewId, 'sessions.new');
  const { dialogs, navigation, stores } = screen.hosts;
  const { preferences } = stores;
  const after = afterStart(navigation.navigation, preferences, screen.place().target);
  const deps = { link: screen.link, dialogs: dialogs.dialogs, navigation: after, reload: () => undefined, preferences };
  await screen.run(() => {
    void start(deps, { mode: 'new', projectPath: '/work/harbor-app', runtime: 'claude' }, 'Could not start');
  });
  await screen.type('zz');
  await screen.run(() => slow.resolve({ sessionId: 'n1' }));
  // The page still said the session that was in front before: the new one keeps the front all the same.
  assert.equal(screen.place().viewId, all.id);
  await screen.type('yy');
  await listed(screen);
  assert.match(into(screen, 'n1'), /zzyy/);
  assert.doesNotMatch(others(screen), /[yz]/);
  assert.equal(screen.place().target.sessionId, 'n1');
});

test('a card that does not come: what was typed is dropped and said, and the keys go back', async (t: TestContext) => {
  const screen = await wide();
  screen.link.answer('launch-session', { sessionId: 'n1' });
  // A page that never held it is left as it is.
  pageMemory(screen.hosts.stores.preferences, 'harbor');
  await likeThisOne(screen, t);
  await screen.type('zz');
  await screen.run(() => t.mock.timers.tick(5000));
  assert.equal(said(screen), NOT_SENT);
  assert.equal(await screen.typedIn(), 's1');
  assert.doesNotMatch(others(screen), /z/);
});

test('a card that takes too long gets nothing of what was typed, and then the keys', async (t: TestContext) => {
  const screen = await wide();
  const slow = slowLaunch(screen.link);
  await likeThisOne(screen, t);
  await screen.run(() => t.mock.timers.tick(5000));
  assert.equal(said(screen), undefined);
  // Still held from the other sessions, and dropped.
  await screen.type('zz');
  assert.equal(said(screen), NOT_SENT);
  await screen.run(() => slow.resolve({ sessionId: 'n1' }));
  await listed(screen);
  assert.doesNotMatch(others(screen) + into(screen, 'n1'), /z/);
  assert.equal(await screen.typedIn(), 'n1');
});

test('another card chosen by hand has the keys, and what was held is dropped', async () => {
  const screen = await wide();
  screen.link.answer('launch-session', { sessionId: 'n1' });
  await likeThisOne(screen);
  await screen.type('zz');
  await screen.click('Fix the map zoom');
  assert.equal(said(screen), NOT_SENT);
  assert.equal(await screen.typedIn(), 's2');
  assert.doesNotMatch(others(screen), /z/);
});

test('a card chosen before the new one is known: what is typed for it does not go to the new one', async () => {
  const screen = await wide();
  const slow = slowLaunch(screen.link);
  await likeThisOne(screen);
  await screen.click('Fix the map zoom');
  await screen.type('yy');
  assert.doesNotMatch(others(screen), /y/);
  await screen.run(() => slow.resolve({ sessionId: 'n1' }));
  assert.equal(said(screen), NOT_SENT);
  // Nor what is typed after the answer, while its card is not there.
  await screen.type('zz');
  await listed(screen);
  assert.doesNotMatch(others(screen) + into(screen, 'n1'), /[yz]/);
  assert.equal(await screen.typedIn(), 'n1');
});

test('a click on the card that is being resumed keeps what was typed for it', async () => {
  const screen = await show();
  const slow = Promise.withResolvers<string | undefined>();
  await screen.run(() => {
    void starting(screen.link, () => slow.promise);
  });
  await screen.type('zz');
  await screen.run(() => cardChosen(screen.link, 's1'));
  await screen.run(() => slow.resolve('s1'));
  assert.match(into(screen, 's1'), /zz/);
  assert.equal(said(screen), undefined);
});

test('the new card itself, chosen by hand before it is there, keeps what was typed for it', async () => {
  const screen = await wide();
  screen.link.answer('launch-session', { sessionId: 'n1' });
  await likeThisOne(screen);
  await screen.type('zz');
  await screen.run(() => cardChosen(screen.link, 'n1'));
  await listed(screen);
  assert.match(into(screen, 'n1'), /zz/);
  assert.equal(said(screen), undefined);
});

test('keys typed on another view are for it, and none held for the new session is typed later', async () => {
  const screen = await wide();
  const slow = slowLaunch(screen.link);
  await likeThisOne(screen);
  await screen.type('zz');
  await screen.run(() => screen.hosts.navigation.navigation.open('other.view', {}));
  const heard: string[] = [];
  screen.setup.renderer.keyInput.on('keypress', ({ name }) => heard.push(name));
  screen.setup.renderer.keyInput.on('paste', () => heard.push('paste'));
  await screen.type('y');
  await screen.paste('aside');
  assert.deepEqual(heard, ['y', 'paste']);
  assert.equal(said(screen), NOT_SENT);
  await screen.run(() => slow.resolve({ sessionId: 'n1' }));
  await listed(screen);
  assert.doesNotMatch(others(screen) + into(screen, 'n1'), /[yz]|aside/);
});

test('keys typed while the side bar has the keyboard are its own', async () => {
  const screen = await wide();
  const slow = slowLaunch(screen.link);
  await likeThisOne(screen);
  await screen.type('zz');
  await screen.focus(false);
  const heard: string[] = [];
  screen.setup.renderer.keyInput.on('keypress', ({ name }) => heard.push(name));
  await screen.press('down');
  assert.deepEqual(heard, ['down']);
  assert.equal(said(screen), NOT_SENT);
  await screen.focus(true);
  await screen.run(() => slow.resolve({ sessionId: 'n1' }));
  await listed(screen);
  assert.doesNotMatch(others(screen) + into(screen, 'n1'), /z/);
  assert.equal(await screen.typedIn(), 'n1');
});

test('a card that comes while the shell waits for the key after the prefix takes none of what was held', async () => {
  const screen = await wide();
  screen.link.answer('launch-session', { sessionId: 'n1' });
  await likeThisOne(screen);
  await screen.type('zz');
  await screen.press('ctrl+]');
  await listed(screen);
  assert.equal(said(screen), NOT_SENT);
  assert.doesNotMatch(others(screen) + into(screen, 'n1'), /z/);
});

test('a session that does not start says that what was typed was not sent, and the keys go back', async () => {
  const screen = await wide();
  const slow = slowLaunch(screen.link);
  await likeThisOne(screen);
  await screen.type('zz');
  await screen.run(() => slow.resolve({ error: 'No CLI' }));
  assert.equal(said(screen), 'No CLI What you typed meanwhile was not sent.');
  assert.equal(await screen.typedIn(), 's1');
  assert.doesNotMatch(others(screen), /z/);
});

test('the prefix and the key after it, and the keys of a dialog, are not held', async () => {
  const screen = await wide();
  const slow = slowLaunch(screen.link);
  await likeThisOne(screen);
  await screen.type('a');
  await screen.press('ctrl+]', 'p');
  await screen.type('b');
  const answers: boolean[] = [];
  await screen.run(() => {
    void screen.hosts.dialogs.dialogs.confirm({ title: 'Sure?', text: 'Quite?' }).then((yes) => answers.push(yes));
  });
  await screen.paste('aside');
  await screen.press('n');
  assert.deepEqual(answers, [false]);
  await screen.type('c');
  await screen.run(() => slow.resolve({ sessionId: 'n1' }));
  await listed(screen);
  assert.match(into(screen, 'n1'), /abc/);
  assert.doesNotMatch(into(screen, 'n1'), /[np]|aside/);
});

test('a start over another drops what was typed for the first, and one already in front takes the keys at once', async () => {
  const screen = await show();
  const asked = (ask: PromiseWithResolvers<string | undefined>): Promise<void> =>
    screen.run(() => {
      void starting(screen.link, () => ask.promise).catch(() => undefined);
    });
  const first = Promise.withResolvers<string | undefined>();
  const second = Promise.withResolvers<string | undefined>();
  await asked(first);
  await screen.type('a');
  await asked(second);
  assert.equal(said(screen), NOT_SENT);
  await screen.run(() => first.resolve('gone'));
  await screen.type('b');
  assert.doesNotMatch(others(screen), /[ab]/);
  await screen.run(() => second.resolve('s1'));
  assert.match(into(screen, 's1'), /b/);
  assert.doesNotMatch(into(screen, 's1'), /a/);
  // One that was replaced may fail, and one may give no session: neither keeps the keys.
  const third = Promise.withResolvers<string | undefined>();
  const fourth = Promise.withResolvers<string | undefined>();
  await asked(third);
  await asked(fourth);
  await screen.run(() => third.reject(new Error('late')));
  await screen.run(() => fourth.resolve(undefined));
  assert.equal(await screen.typedIn(), 's1');
  // Asked away from the cards, nothing is held.
  await screen.run(() => screen.hosts.navigation.navigation.open('other.view', {}));
  assert.equal(await starting(screen.link, () => Promise.resolve('s9')), 's9');
});

const project = { id: 'p1', name: 'Web', root: '/r/web', status: 'active', snoozedUntil: null, defaultCwd: null, folders: [], tracks: [], schedules: [], sessions: [] };

test('a squad started for a page of cards stays on it, its lead in front', async () => {
  const link = createFakeLink({
    'get-project-tree': { projects: [project] },
    'get-projects': [],
    'get-session-states': [],
    'get-session-notices': {},
    'get-confirmations': [],
    'get-squad-presets': { presets: { pair: [{ name: 'lead', cli: 'claude' }] }, clis: ['claude'] },
    'get-harnesses': [{ id: 'claude', label: 'Claude', enabled: true }],
    'start-squad': { sessions: [{ name: 'lead', sessionId: 'l1' }, { name: 'reviewer', sessionId: 'r1' }, {}] },
  });
  const screen = await renderView(viewIn(SESSIONS, 'sessions.squad'), { projectId: 'p1', focusOn: { stay: 'all' } }, link, { width: 120, height: 50 });
  await screen.press('tab');
  await screen.type('Ship it');
  await screen.press('ctrl+s');
  const page = pageMemory(screen.hosts.stores.preferences, 'all');
  assert.equal(page.state.get().front, 'l1');
  assert.deepEqual(
    [...page.places.newIds].toSorted((a, b) => a.localeCompare(b)),
    ['l1', 'r1'],
  );
  link.answer('start-squad', {});
  await screen.press('ctrl+s');
  assert.equal(page.state.get().front, 'l1');
});

test('the New squad form asked from a page of cards comes back to it', () => {
  const host = createNavigationHost({ viewId: 'session-overview.cards', target: { projectId: 'p1' } });
  host.navigation.open('sessions.squad', { projectId: 'p1' });
  assert.deepEqual(host.places.get().top.target.focusOn, { stay: 'p1' });
  const navigation = fakeNavigation();
  const { preferences } = createShellStores(null);
  stayingOn(navigation, { preferences, scope: () => 'all', knows: () => false }).open('sessions.squad', { projectId: 'p1' });
  assert.deepEqual(navigation.opened, [{ viewId: 'sessions.squad', target: { projectId: 'p1', focusOn: { stay: 'all' } } }]);
});
