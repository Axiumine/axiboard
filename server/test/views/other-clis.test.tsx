// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The CLIs the user added: in Settings, in the New session form and a session's menu and header, and what is done when one
// ends. Axiboard only starts them.
import assert from 'node:assert/strict';
import { afterEach, test } from 'node:test';
import type { Session } from '@axiboard/shared/remote/dto';
import { fieldsOf } from '../../../src/common/unknown-values';
import { createPreferences } from '../../src/ui/preferences';
import type { LiveSessions } from '../../src/ui/live-sessions';
import { pageMemory, releaseEnded } from '../../src/views/session-overview/memory';
import { newLikeThis } from '../../src/views/sessions/like-this';
import { VIEWS as SESSION_VIEWS } from '../../src/views/sessions/index';
import { openSession } from '../../src/views/sessions/session-actions';
import { SessionHeader } from '../../src/views/sessions/session-header';
import { menuOf, type MenuFacts } from '../../src/views/sessions/session-menu';
import { rememberStart, resumeSession } from '../../src/views/sessions/start-again';
import { VIEWS as SETTINGS_VIEWS } from '../../src/views/settings/index';
import { otherCliRows } from '../../src/views/settings/other-clis';
import type { PressDeps, SettingRow } from '../../src/views/settings/rows';
import { rowsOfTab } from '../../src/views/settings/search';
import { TerminalFront } from '../../src/views/terminal/agent-events';
import { askSplit, splitChoices } from '../../src/views/terminal/pane-split';
import { SessionTerminal } from '../../src/views/terminal/session-terminal';
import { createFakeLink, type FakeLink } from '../support/fake-link';
import type { Screen } from '../support/harness';
import { createHosts, renderInShell } from '../support/render-view';
import { infoWith } from './settings/fixtures';
import { fakeDeps, fakeDialogs, fakeNavigation } from './support/fakes';
import { closed, closeScreens, engine, show, withClosed } from './support/overview';
import { viewIn } from './support/pick';
import { renderView } from './support/screens';

const MINE = { id: 'mine', name: 'Mine', command: 'mine --fast' };
const GONE = 'This CLI is no longer in Settings › CLIs. Add it again, or open a Terminal.';
const OTHER: Session = { sessionId: 's', projectPath: '/w', projectId: 'p1', name: 'Mine', type: 'terminal', otherCli: { id: 'mine', name: 'Mine' } };

const shown = new Set<Screen>();
afterEach(async () => {
  for (const screen of shown) await screen.destroy();
  shown.clear();
  await closeScreens();
});

const project = { id: 'p1', name: 'Web', root: '/r/web', status: 'active', snoozedUntil: null, defaultCwd: null, folders: [], tracks: [], schedules: [], sessions: [] };

function formLink(over: { projects?: readonly object[]; started?: unknown } = {}): FakeLink {
  const link = createFakeLink({
    'get-harnesses': [{ id: 'claude', label: 'Claude', enabled: true }],
    'get-claude-accounts': { accounts: [] },
    'get-effective-settings': {},
    'get-project-tree': { projects: over.projects ?? [project] },
    'get-projects': [],
    'get-session-states': [],
    'get-session-notices': {},
    'get-confirmations': [],
  });
  link.answer('get-other-clis', [MINE]);
  link.answer('start-other-cli', over.started ?? { sessionId: 'n1' });
  return link;
}

const form = (link: FakeLink, runtime: string) => renderView(viewIn(SESSION_VIEWS, 'sessions.new'), { projectId: 'p1', focusOn: { runtime } }, link, { width: 100, height: 40 });

test('the New session form offers one that was added, which takes the folder alone', async () => {
  const link = formLink();
  const screen = await form(link, 'other:mine');
  const frame = await screen.frame();
  assert.match(frame, /New Mine Session/);
  assert.match(frame, /Mine \(Start only\)/);
  assert.match(frame, /Start only\. Axiboard opens it in a terminal/);
  assert.doesNotMatch(frame, /First message|Permission/);
  await screen.press('ctrl+s');
  const [[id, place] = []] = link.callsOf('start-other-cli');
  assert.deepEqual([id, fieldsOf(place)['projectPath'], fieldsOf(place)['projectId']], ['mine', '/r/web', 'p1']);
  assert.deepEqual(link.callsOf('launch-session'), []);
  assert.deepEqual(screen.place(), { viewId: 'terminal.live', target: { sessionId: 'n1' } });
});

test('one removed meanwhile is refused in the computer’s words, and with no folder none is started', async () => {
  const link = formLink({ started: { error: GONE } });
  const screen = await form(link, 'other:gone');
  assert.match(await screen.frame(), /New Removed CLI Session/);
  assert.match(await screen.frame(), /‹ Removed CLI ›/);
  assert.doesNotMatch(await screen.frame(), /other:gone/);
  await screen.press('ctrl+s');
  assert.match(await screen.frame(), /This CLI is no longer in Settings/);
  const bare = formLink({ projects: [] });
  const empty = await form(bare, 'other:mine');
  await empty.press('ctrl+s');
  assert.match(await empty.frame(), /Choose a folder/);
  assert.deepEqual(bare.callsOf('start-other-cli'), []);
});

function pressing(link: FakeLink, ...script: unknown[]) {
  const dialogs = fakeDialogs(...script);
  const navigation = fakeNavigation();
  const deps: PressDeps = { link, dialogs, navigation, preferences: createPreferences(null), copy: () => true };
  return { deps, dialogs, navigation };
}

const rowNamed = (rows: readonly SettingRow[], id: string): SettingRow => rows.find((row) => row.id === id) ?? assert.fail(id);

test('Settings lists them after the CLIs, with one to add', () => {
  assert.deepEqual(otherCliRows(undefined), []);
  const titles = rowsOfTab('agents', { info: infoWith(), otherClis: [MINE] }).map(({ title }) => title);
  assert.deepEqual(titles.slice(0, 4), ['Claude Code', 'Codex', 'Mine', 'Add a CLI…']);
  const rows = otherCliRows([MINE]);
  assert.deepEqual([rows[0]?.value, rows[0]?.section, rows[1]?.opens], ['mine --fast', 'Other CLIs', 'settings.cli']);
});

test('a row of one changes it or removes it after a yes', async () => {
  const link = createFakeLink();
  link.answer('remove-other-cli', undefined);
  const row = rowNamed(otherCliRows([MINE]), 'other-cli:mine');
  const press = row.press ?? assert.fail('press');
  const edit = pressing(link, 'edit');
  await press(edit.deps);
  assert.deepEqual(edit.navigation.opened, [{ viewId: 'settings.cli', target: { focusOn: { id: 'mine' } } }]);
  const no = pressing(link, 'remove', false);
  await press(no.deps);
  assert.deepEqual(link.callsOf('remove-other-cli'), []);
  const yes = pressing(link, 'remove', true);
  await press(yes.deps);
  assert.deepEqual([yes.dialogs.asked[1]?.title, yes.dialogs.asked[1]?.asked['text']], ['Remove Mine?', 'Sessions already open go on.']);
  assert.deepEqual(link.callsOf('remove-other-cli'), [['mine']]);
  await press(pressing(link).deps);
});

const cliView = (link: FakeLink, id?: string) => renderView(viewIn(SETTINGS_VIEWS, 'settings.cli'), id ? { focusOn: { id } } : {}, link, { width: 120, height: 30 });

test('a CLI is added by a name and a command, and what is refused is said', async () => {
  const link = createFakeLink();
  link.answer('save-other-cli', { error: 'Another CLI has this name.' });
  const screen = await cliView(link);
  assert.match(await screen.frame(), /Add a CLI/);
  assert.match(await screen.frame(), /No keys or tokens here/);
  await screen.type('Mine');
  await screen.press('return');
  await screen.type('mine');
  await screen.press('return');
  assert.deepEqual(link.callsOf('save-other-cli'), [[null, { name: 'Mine', command: 'mine' }]]);
  assert.match(await screen.frame(), /Another CLI has this name\./);
  link.answer('save-other-cli', { id: 'new' });
  await screen.press('escape', 'ctrl+s');
  assert.equal(link.callsOf('save-other-cli').length, 2);
  await screen.press('escape');
});

test('one that is there opens with what it has', async () => {
  const link = createFakeLink();
  link.answer('get-other-clis', [MINE]);
  link.answer('save-other-cli', { id: 'mine' });
  const screen = await cliView(link, 'mine');
  assert.match(await screen.frame(), /Edit the CLI/);
  await screen.press('ctrl+s');
  assert.deepEqual(link.callsOf('save-other-cli'), [['mine', { name: 'Mine', command: 'mine --fast' }]]);
});

test('pressed again before the computer answers, one is added', async () => {
  const link = createFakeLink();
  const held = Promise.withResolvers<unknown>();
  link.answer('save-other-cli', () => held.promise);
  const screen = await cliView(link);
  await screen.press('ctrl+s', 'ctrl+s');
  assert.equal(link.callsOf('save-other-cli').length, 1);
  await screen.run(() => held.resolve({ id: 'new' }));
});

const FACTS: MenuFacts = { running: false, unread: false, projects: [], later: undefined, pulls: [], changed: false };

test('the menu of one that ended shows it, and offers no resume and no commands', () => {
  const ids = (running: boolean) => menuOf(fakeDeps(), OTHER, { ...FACTS, running }).map(({ id }) => id);
  for (const running of [true, false]) {
    assert.ok(ids(running).includes('terminal'));
    assert.ok(!ids(running).some((id) => id === 'resume' || id === 'commands'));
  }
});

test('a click on one that ended starts nothing, and one started like it runs the same CLI', async () => {
  const deps = fakeDeps();
  openSession(deps, OTHER, () => false);
  assert.deepEqual(deps.navigation.opened, [{ viewId: 'terminal.live', target: { sessionId: 's' } }]);
  assert.deepEqual(deps.link.calls, []);
  deps.link.answer('start-other-cli', { sessionId: 'n2' });
  await newLikeThis(deps, OTHER);
  assert.deepEqual(deps.link.callsOf('start-other-cli'), [['mine', { mode: 'new', projectPath: '/w', projectId: 'p1' }]]);
  deps.link.answer('start-other-cli', { error: GONE });
  await newLikeThis(deps, OTHER);
  assert.deepEqual(deps.dialogs.notices, [GONE]);
});

test('one that saved nothing is never started again as a shell', async () => {
  const link = createFakeLink({ 'launch-session': { error: 'No saved conversation' }, 'get-projects': [] });
  const preferences = createPreferences(null);
  rememberStart(preferences, 's', { mode: 'new', runtime: 'terminal', projectPath: '/w', otherCli: { id: 'mine', name: 'Mine' } });
  await assert.rejects(resumeSession(link, preferences, { sessionId: 's' }), /No saved conversation/);
  assert.equal(link.callsOf('launch-session').length, 1);
});

const dataOf = (session: Session): LiveSessions => ({ projects: [], folders: [{ folder: '-w', projectPath: '/w', sessions: [session] }], live: {}, notices: { ready: new Set(), attention: new Set() }, confirmations: [], loading: false, error: null, reload: () => {} });

test('the header says that it is only started', async () => {
  const hosts = createHosts(createFakeLink(), 'terminal.live', { sessionId: 's' });
  const screen = await renderInShell(<SessionHeader target={{ sessionId: 's' }} data={dataOf(OTHER)} />, hosts, { width: 120, height: 5 });
  shown.add(screen);
  assert.match(await screen.frame(), /Mine · Start only/);
});

function terminalLink(): FakeLink {
  const link: FakeLink = createFakeLink({
    'fit-terminal': { cols: 80, rows: 24 },
    'attach-terminal': (id: unknown) => {
      link.emit('terminal-reset', id, 'mine: command not found', 0, null);
      return { seq: 0 };
    },
    'detach-terminal': true,
    'unfit-terminal': null,
    'set-viewing': true,
    'list-pending-diffs': [],
    'get-projects': [],
  });
  return link;
}

/** Its box and what follows every end, as the shell has them. */
async function ended(session: Session | undefined, how: readonly unknown[], prepare: (preferences: ReturnType<typeof createPreferences>) => void = () => {}) {
  const link = terminalLink();
  const hosts = createHosts(link, 'terminal.live', { sessionId: 's' });
  prepare(hosts.stores.preferences);
  const data = session ? dataOf(session) : { ...dataOf(OTHER), folders: [] };
  const screen = await renderInShell(
    <box flexDirection="column" width="100%" height="100%">
      <TerminalFront target={{ sessionId: 's' }} data={data} />
      <SessionTerminal sessionId="s" front focused onPress={() => {}} onResumed={() => {}} />
    </box>,
    hosts,
    { width: 160, height: 14 },
  );
  shown.add(screen);
  await screen.run(() => link.emit('process-exited', 's', ...how));
  return screen;
}

test('one that failed keeps what it wrote and says where its command is, with no key to press', async () => {
  const screen = await ended(OTHER, [127]);
  const frame = await screen.frame();
  assert.match(frame, /command not found/);
  assert.match(frame, /This session is not running\. Check the command in Settings › CLIs › Other CLIs\./);
  assert.deepEqual(screen.hints(), []);
});

test('one ended by a signal does not blame its command', async () => {
  const screen = await ended(OTHER, [null, 'SIGKILL']);
  assert.match(await screen.frame(), /This session is not running\./);
  assert.doesNotMatch(await screen.frame(), /Check the command/);
});

test('one that fails before the lists have it is known by what it was started with', async () => {
  const screen = await ended(undefined, [127], (preferences) => rememberStart(preferences, 's', { mode: 'new', runtime: 'terminal', projectPath: '/w', otherCli: { id: 'mine', name: 'Mine' } }));
  assert.match(await screen.frame(), /Check the command in Settings/);
});

test('one the user ended closes as a shell does', async () => {
  const screen = await ended(OTHER, [0]);
  assert.notEqual(screen.place().viewId, 'terminal.live');
});

test('a card of one that died stays, as that of any CLI', () => {
  const preferences = createPreferences(null);
  const { places } = pageMemory(preferences, 'all');
  places.held.set('s', OTHER);
  releaseEnded(preferences, 's', { exitCode: 127, signal: undefined, userStopped: false });
  assert.deepEqual([...places.held.keys()], ['s']);
  releaseEnded(preferences, 's', { exitCode: 0, signal: undefined, userStopped: true });
  assert.deepEqual([...places.held.keys()], []);
});

test('a split like one of them starts the same CLI in its folder', async () => {
  assert.equal(splitChoices(OTHER, [], [])[0]?.detail, 'Mine');
  const link = createFakeLink({ 'get-projects': [{ folder: '-w', projectPath: '/w', sessions: [OTHER] }], 'get-harnesses': [], 'get-project-tree': { projects: [] } });
  link.answer('start-other-cli', { sessionId: 'n3' });
  const shell = { link, navigation: fakeNavigation(), dialogs: fakeDialogs('like'), keysFree: true, showKeys: () => () => undefined };
  const made = await askSplit(shell, createPreferences(null), { title: 'Split', beside: 's', target: {}, side: 'right' });
  assert.deepEqual(made, { sessionId: 'n3', projectId: 'p1', folder: '/w' });
  assert.deepEqual(link.callsOf('start-other-cli'), [['mine', { projectPath: '/w', projectId: 'p1' }]]);
});

test('a closed card of one offers to open it, and starts nothing', async () => {
  const link = engine();
  link.answer('get-projects', [{ folder: 'n', projectPath: '/work/field-notes', sessions: [closed('o1', 'Mine', { type: 'terminal', otherCli: { id: 'mine', name: 'Mine' } })] }]);
  link.answer('get-session-states', []);
  const screen = await show({ link, prefs: withClosed, height: 40 });
  const frame = await screen.frame();
  assert.match(frame, /\[ Open ⏎ \]/);
  assert.doesNotMatch(frame, /Resume/);
  await screen.press('return');
  assert.deepEqual(screen.place(), { viewId: 'terminal.live', target: { sessionId: 'o1' } });
  assert.deepEqual(link.callsOf('launch-session'), []);
});
