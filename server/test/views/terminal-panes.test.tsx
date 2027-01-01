// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Several terminals on one screen: splitting, the pane in front, sizes, the saved layout and two boxes of one session.
import assert from 'node:assert/strict';
import { afterEach, test } from 'node:test';
import { createElement, useState, type ReactNode } from 'react';
import { App, createAppHosts } from '../../src/ui/app';
import type { ViewTarget } from '../../src/ui/contract';
import { keyOf } from '../../src/ui/navigation';
import { createShellStores } from '../../src/ui/shell-stores';
import { useStore } from '../../src/ui/store';
import { useSessionRename } from '../../src/ui/use-places';
import { VIEWS as SESSIONS } from '../../src/views/sessions/index';
import { VIEWS } from '../../src/views/terminal/index';
import { rememberLaunch } from '../../src/views/terminal/launch-memory';
import { SessionTerminal } from '../../src/views/terminal/session-terminal';
import { createDemoLink } from '../support/demo-data';
import { createFakeLink, type Answers, type FakeLink } from '../support/fake-link';
import { draw, type Screen } from '../support/harness';
import { assertInOrder } from '../support/in-order';
import { createHosts, renderInShell, type Hosts, type Rendered } from '../support/render-view';

const FOLDER = '/work/app';
const session = (sessionId: string, name: string, extra: object = {}) => ({ sessionId, name, projectPath: FOLDER, projectId: 'p', runtime: 'claude', ...extra });
const FOLDERS = [{ folder: '-work-app', projectPath: FOLDER, sessions: [session('s1', 'Tide table'), session('s2', 'Map zoom', { runtime: 'codex' }), session('s3', 'Third one'), session('s4', 'Loose notes', { projectId: null })] }];
const CLIS = [
  { id: 'claude', label: 'Claude Code', enabled: true },
  { id: 'codex', label: 'Codex', enabled: true },
  { id: 'opencode', label: 'OpenCode', enabled: false },
];
const PROJECTS = [{ id: 'p', name: 'app', root: FOLDER, status: 'active', folders: [{ path: '/work/docs', mode: 'in-place' }], tracks: [] }];
const STATES = [{ sessionId: 's1' }, { sessionId: 's2' }, { sessionId: 's3' }, { sessionId: 'gone', exited: true }];
const TARGET: ViewTarget = { sessionId: 's1', projectId: 'p', folder: FOLDER };

function fake(extra: Answers = {}): FakeLink {
  const link: FakeLink = createFakeLink({
    'fit-terminal': { cols: 80, rows: 24 },
    'attach-terminal': (id: unknown) => {
      link.emit('terminal-reset', id, `ready ${String(id)}> `, 0, null);
      return { seq: 0 };
    },
    'terminal-input': true,
    'detach-terminal': true,
    'unfit-terminal': null,
    'set-viewing': true,
    'get-projects': FOLDERS,
    'get-session-states': STATES,
    'get-harnesses': CLIS,
    'get-project-tree': { projects: PROJECTS },
    'launch-session': { sessionId: 't1' },
    ...extra,
  });
  return link;
}

const view = VIEWS[0] ?? assert.fail('no terminal view');

/** The shell's part with no terminal view on screen: a renamed session is followed all the same. */
function NoPane({ hosts }: Readonly<{ hosts: Hosts }>): null {
  useSessionRename({ navigation: hosts.navigation, ...hosts.stores });
  return null;
}

/** The view as the shell keeps it: drawn for where the navigation is. */
function Routed({ hosts }: Readonly<{ hosts: Hosts }>): ReactNode {
  const { top } = useStore(hosts.navigation.places);
  return (
    <>
      <NoPane hosts={hosts} />
      {top.viewId === view.id ? createElement(view.component, { key: keyOf(top), target: top.target, focused: true }) : <text>{top.viewId}</text>}
    </>
  );
}

interface Panes extends Rendered {
  readonly link: FakeLink;
  readonly offered: () => string[];
  readonly command: (id: string) => Promise<void>;
  /** The session that got the last keys. */
  readonly typedIn: () => Promise<unknown>;
  /** The columns a session's program was last given. */
  readonly columns: (sessionId: string) => unknown;
}

const shown = new Set<Screen>();

afterEach(async () => {
  for (const screen of shown) await screen.destroy();
  shown.clear();
});

/** `stores` is what outlives a view: the saved layouts among the preferences. */
async function show({ link = fake(), stores = createShellStores(null), width = 100, target = TARGET } = {}): Promise<Panes> {
  const hosts = { ...createHosts(link, view.id, target), stores };
  const screen = await renderInShell(<Routed hosts={hosts} />, hosts, { width, height: 24 });
  shown.add(screen);
  const offered = () => stores.commands.offered.get().flat();
  return {
    ...screen,
    link,
    // What each terminal offers of its own (find, scroll, links, panel) is another test's.
    offered: () => offered().flatMap((command) => (command.id.startsWith('terminal-') || command.id.startsWith('scroll-') ? [] : [command.id])),
    command: (id) =>
      screen.run(() =>
        offered()
          .find((command) => command.id === id)
          ?.run(),
      ),
    typedIn: async () => {
      await screen.type('k');
      return link.callsOf('terminal-input').at(-1)?.[0];
    },
    columns: (sessionId) => link.callsOf('fit-terminal').findLast(([id]) => id === sessionId)?.[1],
  };
}

async function split(screen: Panes, command: string, name: string): Promise<void> {
  await screen.command(command);
  await screen.type(name);
  await screen.press('return');
}

const attaches = (screen: Panes, sessionId: string): number => screen.link.callsOf('attach-terminal').filter(([id]) => id === sessionId).length;

test('one pane has no line over it, and offers only the splitting', async () => {
  const screen = await show();
  const frame = await screen.frame();
  assert.match(frame, /ready s1>/);
  assert.doesNotMatch(frame, /Tide table|✕/);
  assert.deepEqual(screen.offered(), ['split-right', 'split-down', 'add-to-split']);
  assert.deepEqual(screen.link.callsOf('get-projects'), []);
});

test('add to split puts a running session beside, which takes the front and the keys', async () => {
  const screen = await show();
  await screen.command('add-to-split');
  const asked = await screen.frame();
  assertInOrder(asked, 'Add to split', 'Map zoom', 'Third one');
  assert.doesNotMatch(asked, /gone|Loose notes/);
  await screen.type('Map');
  await screen.press('return');
  const frame = await screen.frame();
  assertInOrder(frame, 'Tide table', '✕', '▸ Map zoom', '✕');
  assert.match(frame, /ready s1>.*│ready s2>/);
  assert.equal(screen.offered().length, 14);
  assert.equal(await screen.typedIn(), 's2');
  assert.deepEqual(screen.link.callsOf('set-viewing').at(-1), ['s2']);
  // The first pane was sized again and not attached again.
  assert.deepEqual([screen.columns('s1'), screen.columns('s2'), attaches(screen, 's1')], [50, 49, 1]);
});

test('the layout is saved, and either of its sessions shows it', async () => {
  const stores = createShellStores(null);
  const first = await show({ stores });
  await split(first, 'add-to-split', 'Map');
  await first.destroy();
  shown.delete(first);
  const again = await show({ stores, target: { sessionId: 's2' } });
  assert.match(await again.frame(), /Tide table.*▸ Map zoom/);
  assert.equal(await again.typedIn(), 's2');
});

test('the focus and the borders move with the commands', async () => {
  const screen = await show();
  await split(screen, 'add-to-split', 'Map');
  await screen.command('focus-pane-left');
  assert.equal(await screen.typedIn(), 's1');
  await screen.command('focus-pane-up');
  assert.equal(await screen.typedIn(), 's1');
  await screen.command('resize-pane-right');
  assert.deepEqual([screen.columns('s1'), screen.columns('s2')], [54, 45]);
});

test('a press of the mouse takes a pane to the front, also when its program takes the mouse', async () => {
  const screen = await show();
  await split(screen, 'add-to-split', 'Map');
  await screen.click('ready s1>');
  assert.equal(await screen.typedIn(), 's1');
  await screen.run(() => screen.link.emit('terminal-data', 's2', '\x1b[?1000h', 0));
  await screen.click('ready s2>');
  assert.equal(await screen.typedIn(), 's2');
  await screen.click('Tide table');
  assert.equal(await screen.typedIn(), 's1');
});

test('a maximized pane is alone, the others are taken down, and it comes back', async () => {
  const screen = await show();
  await split(screen, 'add-to-split', 'Map');
  await screen.command('maximize-pane');
  const alone = await screen.frame();
  assert.match(alone, /▸ Map zoom \(maximized, 2 panes\)/);
  assert.doesNotMatch(alone, /ready s1>/);
  assert.deepEqual(screen.link.callsOf('detach-terminal'), [['s1']]);
  await screen.command('maximize-pane');
  assert.match(await screen.frame(), /ready s1>.*│ready s2>/);
  assert.equal(attaches(screen, 's1'), 2);
  // The button of the other pane takes that one.
  await screen.click('⤢');
  assert.match(await screen.frame(), /▸ Tide table \(maximized, 2 panes\)/);
  await screen.click('⤢');
  assert.doesNotMatch(await screen.frame(), /maximized/);
});

test('closing the pane in front leaves its sibling, and its session goes on', async () => {
  const screen = await show();
  await split(screen, 'add-to-split', 'Map');
  await screen.command('close-pane');
  const frame = await screen.frame();
  assert.doesNotMatch(frame, /✕|ready s2>/);
  assert.equal(await screen.typedIn(), 's1');
  assert.deepEqual(screen.link.callsOf('detach-terminal'), [['s2']]);
  assert.deepEqual(screen.offered(), ['split-right', 'split-down', 'add-to-split']);
});

test('the view is about the pane in front, also after the pane it was opened for is closed', async () => {
  const screen = await show();
  await split(screen, 'add-to-split', 'Map');
  assert.deepEqual(screen.place().target, { sessionId: 's2' });
  await screen.click('✕');
  assert.deepEqual(screen.place().target, { sessionId: 's2' });
  assert.doesNotMatch(await screen.frame(), /✕|ready s1>/);
});

test('closing a pane that is not in front leaves the keys in the pane they were in', async () => {
  const screen = await show();
  await split(screen, 'add-to-split', 'Map');
  await split(screen, 'add-to-split', 'Third');
  await screen.click('✕');
  assert.equal(screen.place().target.sessionId, 's3');
  assert.match(await screen.frame(), /Map zoom.*✕/);
  assert.equal(await screen.typedIn(), 's3');
});

test('a session that gets its own id while the other one is chosen is still split', async () => {
  const screen = await show();
  await screen.command('add-to-split');
  await screen.run(() => screen.link.emit('session-detected', 's1', 's7'));
  await screen.type('Map');
  await screen.press('return');
  assert.match(await screen.frame(), /ready s7>.*│ready s2>/);
});

test('the button of a pane that is not in front closes that one', async () => {
  const screen = await show();
  await split(screen, 'add-to-split', 'Map');
  await split(screen, 'add-to-split', 'Third');
  const top = (await screen.frame()).split('\n')[0] ?? '';
  await screen.run(() => screen.setup.mockMouse.click(top.lastIndexOf('✕'), 0));
  const frame = await screen.frame();
  assert.doesNotMatch(frame, /Map zoom/);
  assert.match(frame, /Tide table.*▸ Third one/);
  assert.equal(await screen.typedIn(), 's3');
});

test('a new terminal starts in the folder of the session it goes beside', async () => {
  const screen = await show();
  await split(screen, 'split-down', 'Terminal');
  assert.deepEqual(screen.link.callsOf('launch-session'), [[{ mode: 'new', runtime: 'terminal', projectPath: FOLDER, projectId: 'p' }]]);
  assert.equal(await screen.typedIn(), 't1');
  await screen.destroy();
  shown.delete(screen);

  const elsewhere = await show({ target: { sessionId: 's9', folder: '/work/other' } });
  await split(elsewhere, 'split-right', 'Terminal');
  assert.deepEqual(elsewhere.link.callsOf('launch-session'), [[{ mode: 'new', runtime: 'terminal', projectPath: '/work/other' }]]);
  await elsewhere.destroy();
  shown.delete(elsewhere);

  // A session no list holds, opened with no folder: the computer chooses it.
  const nowhere = await show({ target: { sessionId: 's9' } });
  await split(nowhere, 'split-right', 'Terminal');
  assert.deepEqual(nowhere.place().target, { sessionId: 't1' });
});

test('a split that is left, or that starts nothing, changes nothing; a refusal is said', async () => {
  const screen = await show({ link: fake({ 'launch-session': { ok: true } }) });
  await screen.command('split-right');
  await screen.press('escape');
  await split(screen, 'split-right', 'Terminal');
  assert.deepEqual(screen.offered(), ['split-right', 'split-down', 'add-to-split']);
  screen.link.answer('launch-session', { error: 'No room for it' });
  await split(screen, 'split-right', 'Terminal');
  assert.match(await screen.frame(), /No room for it/);
});

test('a line between two panes is dragged with the mouse', async () => {
  const screen = await show();
  await split(screen, 'add-to-split', 'Map');
  await screen.run(() => screen.setup.mockMouse.drag(50, 5, 30, 5));
  assert.deepEqual([screen.columns('s1'), screen.columns('s2')], [30, 69]);
  await screen.destroy();
  shown.delete(screen);

  const stacked = await show();
  await split(stacked, 'split-down', 'Terminal');
  const line = (await stacked.frame()).split('\n').findIndex((text) => text.startsWith('───'));
  await stacked.run(() => stacked.setup.mockMouse.drag(10, line, 10, line - 4));
  const after = (await stacked.frame()).split('\n').findIndex((text) => text.startsWith('───'));
  assert.equal(after < line, true);
});

test('a pane too small says so, and its program is not given that size', async () => {
  const screen = await show({ width: 30 });
  await split(screen, 'add-to-split', 'Map');
  assert.match(await screen.frame(), /Too small/);
  assert.deepEqual([screen.columns('s1'), screen.columns('s2'), attaches(screen, 's2')], [30, undefined, 0]);
  await screen.type('k');
  assert.equal(
    screen.link.callsOf('terminal-input').some(([, data]) => data === 'k'),
    false,
  );
  await screen.resize(100, 24);
  assert.doesNotMatch(await screen.frame(), /Too small/);
  assert.deepEqual([screen.columns('s2'), attaches(screen, 's2')], [49, 1]);
  // What came while the first pane was too small was drawn wrong: its output is asked for again.
  assert.equal(attaches(screen, 's1'), 2);
});

test('a session that gets another id keeps its pane, also while no pane is on screen', async () => {
  const stores = createShellStores(null);
  const link = fake();
  const screen = await show({ link, stores });
  await split(screen, 'add-to-split', 'Map');
  await screen.run(() => link.emit('session-forked', 'nobody', 'else'));
  await screen.run(() => link.emit('session-forked', 's2', 's7'));
  assert.match(await screen.frame(), /ready s7>/);
  assert.equal(await screen.typedIn(), 's7');
  await screen.destroy();
  shown.delete(screen);
  const hosts = { ...createHosts(link, view.id, TARGET), stores };
  const elsewhere = await renderInShell(<NoPane hosts={hosts} />, hosts, { width: 20, height: 4 });
  await elsewhere.run(() => link.emit('session-detected', 's7', 's8'));
  await elsewhere.destroy();
  const again = await show({ link, stores });
  assert.match(await again.frame(), /ready s1>.*│ready s8>/);
});

test('a pane beside that ended is resumed where it is', async () => {
  const screen = await show();
  await split(screen, 'add-to-split', 'Map');
  await screen.run(() => screen.link.emit('process-exited', 's2', 0));
  await screen.press('r');
  assert.match(await screen.frame(), /ready s1>.*│ready t1>/);
  assert.equal(screen.place().target.sessionId, 't1');
  assert.equal(await screen.typedIn(), 't1');
});

function Twice(): ReactNode {
  const [front, setFront] = useState(0);
  const [boxes, setBoxes] = useState([0, 1]);
  return (
    <box flexDirection="row" width="100%" height="100%">
      {boxes.map((box) => (
        <box key={box} flexDirection="column" flexGrow={1} flexBasis={0}>
          <SessionTerminal sessionId="s1" front={front === box} focused={front === box} onPress={() => setFront(box)} onResumed={() => undefined} />
        </box>
      ))}
      <box position="absolute" bottom={0} left={0} onMouseDown={() => setBoxes([0])}>
        <text>one only</text>
      </box>
    </box>
  );
}

test('of two boxes of one session one holds the terminal, the one last in front', async () => {
  const link = fake();
  const screen = await renderInShell(<Twice />, createHosts(link, view.id, TARGET), { width: 100, height: 12 });
  shown.add(screen);
  assert.match(await screen.frame(), /ready s1>.*in another pane/);
  assert.equal(link.callsOf('attach-terminal').length, 1);
  await screen.click('in another pane');
  assert.match(await screen.frame(), /in another pane.*ready s1>/);
  assert.deepEqual([link.callsOf('attach-terminal').length, link.callsOf('detach-terminal').length], [2, 1]);
  await screen.click('one only');
  assert.doesNotMatch(await screen.frame(), /another pane/);
  assert.match(await screen.frame(), /ready s1>/);
});

test('the actions of the session in front are those of the pane the keys go to', async () => {
  const views = [...VIEWS, ...SESSIONS];
  const link = createDemoLink();
  link.answer('get-sessions-later', { isOn: false, bySession: {} });
  link.answer('get-session-pull-requests', { bySession: {} });
  link.answer('get-changed-sessions', []);
  const hosts = createAppHosts(views);
  const screen = await draw(<App link={link} views={views} hosts={hosts} quit={() => undefined} />, { width: 140, height: 30 });
  shown.add(screen);
  await screen.click('Add the tide table');
  await screen.press('ctrl+]', 'a');
  await screen.type('map');
  await screen.press('return');
  await screen.press('ctrl+]', 'm');
  assert.equal(hosts.dialogs.asked.get()[0]?.title, 'Fix the map zoom');
});

test('in the program the split is on its key after the prefix, and in the palette', async () => {
  const link = createDemoLink();
  const screen = await draw(<App link={link} views={VIEWS} hosts={createAppHosts(VIEWS)} quit={() => undefined} />, { width: 140, height: 30 });
  shown.add(screen);
  await screen.click('Add the tide table');
  await screen.press('ctrl+]', 'a');
  assert.match(await screen.frame(), /Add to split/);
  await screen.type('map');
  await screen.press('return');
  assertInOrder(await screen.frame(), 'Add the tide table', '✕', '▸ Fix the map zoom', '✕');
  await screen.press('ctrl+]', 'space');
  await screen.type('close pane');
  await screen.press('return');
  assert.doesNotMatch(await screen.frame(), /✕/);
});

test('a split like this session repeats what it was launched with, and another CLI takes the folder', async () => {
  const link = fake();
  const stores = createShellStores(null);
  rememberLaunch(stores.preferences, 's1', { model: 'opus', initialPrompt: 'Once' });
  const screen = await show({ link, stores });
  await split(screen, 'split-right', 'Like this session');
  await screen.command('focus-pane-left');
  await split(screen, 'split-down', 'Codex');
  assert.deepEqual(link.callsOf('launch-session'), [[{ mode: 'new', projectPath: FOLDER, projectId: 'p', runtime: 'claude', options: { model: 'opus' } }], [{ mode: 'new', projectPath: FOLDER, projectId: 'p', runtime: 'codex' }]]);
});

test('a configured split opens the New session form, filled with the launch, and says where the session goes', async () => {
  const stores = createShellStores(null);
  rememberLaunch(stores.preferences, 's1', { model: 'opus' });
  const screen = await show({ stores });
  await split(screen, 'split-right', 'Claude Code, configure');
  const { viewId, target } = screen.place();
  assert.equal(viewId, 'sessions.new');
  assert.deepEqual(target.focusOn, { runtime: 'claude', beside: 's1', side: 'right', options: JSON.stringify({ model: 'opus', worktree: false }) });
});

test('with no other open session nothing is added; even sizes share the room', async () => {
  const alone = await show({ link: fake({ 'get-session-states': [{ sessionId: 's1' }] }) });
  await alone.command('add-to-split');
  assert.match(await alone.frame(), /No other open session to add/);
  await alone.destroy();
  shown.delete(alone);
  const screen = await show();
  await split(screen, 'add-to-split', 'Map');
  await screen.command('focus-pane-left');
  await screen.command('resize-pane-right');
  await screen.command('even-panes');
  assert.deepEqual([screen.columns('s1'), screen.columns('s2')], [50, 49]);
});

test('what the menu of a session asks of the split is done once', async () => {
  const add = await show({ target: { ...TARGET, focusOn: { split: 'add' } } });
  assert.match(await add.frame(), /Add to split/);
  assert.equal(add.place().target.focusOn, undefined);
  await add.type('Map');
  await add.press('return');
  await add.run(() => add.hosts.navigation.navigation.open(view.id, { sessionId: 's2', focusOn: { split: 'remove' } }));
  assert.doesNotMatch(await add.frame(), /✕/);
  assert.deepEqual(add.link.callsOf('forget-session-launch'), []);
  for (const split of ['right', 'down', 'unknown']) {
    await add.run(() => add.hosts.navigation.navigation.open(view.id, { ...TARGET, focusOn: { split } }));
    await add.press('escape');
  }
  assert.equal(add.link.callsOf('launch-session').length, 0);
});

test('a running session no list holds can be added too, and its pane is named for what it is', async () => {
  // Just started, its state already says its project; another project's is not offered.
  const states = [{ sessionId: 's1' }, { sessionId: 'ghost', projectId: 'p' }, { sessionId: 'stray', projectId: 'q' }];
  const screen = await show({ link: fake({ 'get-session-states': states }) });
  await screen.command('add-to-split');
  assert.doesNotMatch(await screen.frame(), /stray/);
  await screen.press('escape');
  assert.doesNotMatch(await screen.frame(), /✕/);
  await screen.command('add-to-split');
  await screen.press('return');
  assert.match(await screen.frame(), /▸ Session/);
});

test('a pane whose session ended is forgotten once it is taken out, and a right click on a title asks for the menu', async () => {
  const link = fake();
  const screen = await show({ link });
  await split(screen, 'add-to-split', 'Map');
  const asked: string[] = [];
  screen.hosts.stores.commands.offerMenu((at) => asked.push(at.sessionId ?? ''));
  await screen.rightClick('Tide table');
  assert.deepEqual(asked, ['s1']);
  link.answer('get-session-states', [{ sessionId: 's1' }, { sessionId: 's2', exited: true }]);
  link.answer('forget-session-launch', null);
  await screen.command('close-pane');
  assert.deepEqual(link.callsOf('forget-session-launch'), [['s2']]);
});
