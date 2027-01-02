// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The shell: the side bar, the tabs, the palette, the prefix and the status line around the views.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { useState } from 'react';
import type { ViewDefinition, ViewProps } from '../../src/ui/contract';
import { App, createAppHosts, type AppHosts } from '../../src/ui/app';
import { HostContext } from '../../src/ui/host';
import { PREFIX } from '../../src/ui/prefix';
import { TextField } from '../../src/ui/text-field';
import { useKeys } from '../../src/ui/hooks';
import { VIEWS as TERMINAL } from '../../src/views/terminal/index';
import { createDemoLink } from '../support/demo-data';
import type { FakeLink } from '../support/fake-link';
import { draw, type Screen } from '../support/harness';
import { pressKey } from '../support/keys';

function body(name: string) {
  return function Body({ target, focused }: ViewProps) {
    return <text>{`[${name}] ${target.sessionId ?? target.projectId ?? 'all'}${focused ? ' focused' : ''}`}</text>;
  };
}

const view = (id: string, title: string, scope: ViewDefinition['scope'], needs?: string): ViewDefinition => ({ id, title, scope, component: body(id), ...(needs ? { needs } : {}) });

const VIEWS: ViewDefinition[] = [view('terminal.live', 'Terminal', 'session'), view('chat.read', 'Chat', 'session'), view('git.changes', 'Changes', 'project'), view('alerts.questions', 'Alerts', 'app'), view('overview.all', 'Overview', 'app'), view('voice.board', 'Voice', 'app', 'get-voice-board')];

interface Shell extends Screen {
  readonly link: FakeLink;
  readonly hosts: AppHosts;
  readonly quits: number[];
}

async function open({ width = 120, link = createDemoLink(), views = VIEWS } = {}): Promise<Shell> {
  const hosts = createAppHosts(views);
  const quits: number[] = [];
  const screen = await draw(<App link={link} views={views} hosts={hosts} quit={() => quits.push(1)} />, { width, height: 30 });
  return { ...screen, link, hosts, quits };
}

test('it opens on the first view of the whole app, with the side bar in front', async () => {
  const shell = await open();
  const frame = await shell.frame();
  assert.match(frame, /≡ Axiboard/);
  assert.match(frame, /▸ harbor-app +1 waiting[\s\S]*● Add the tide table[\s\S]*! Fix the map zoom[\s\S]*▸ field-notes/);
  assert.match(frame, /Alerts +Overview/);
  assert.match(frame, /\[alerts\.questions] all *$/m);
  assert.match(frame, /side bar .*tab view .*q quit .*ctrl\+] menu/);
  await shell.destroy();
});

test('enter and a click open a project or a session, and tab gives the view the keyboard', async () => {
  const shell = await open();
  await shell.press('tab');
  assert.match(await shell.frame(), /\[alerts\.questions] all focused/);
  await shell.click('Add the tide table');
  assert.match(await shell.frame(), /Terminal +Chat +Changes[\s\S]*\[terminal\.live] s1 focused/);
  await shell.click('harbor-app');
  assert.match(await shell.frame(), /\[git\.changes] harbor focused/);
  await shell.click('[git.changes]');
  await shell.click('≡ Axiboard');
  assert.match(await shell.frame(), /\[alerts\.questions] all focused/);
  await shell.click('Overview');
  assert.match(await shell.frame(), /\[overview\.all] all focused/);
  await shell.click('Fix the map zoom');
  await shell.click('Chat');
  await shell.click('≡ Axiboard');
  assert.match(await shell.frame(), /\[overview\.all] all focused/);
  await shell.destroy();
});

test("a session chosen after a project's tab opens on a view of a session, the one used last", async () => {
  const shell = await open();
  await shell.click('Add the tide table');
  // The third tab is the project's, with the session still in its target.
  await shell.press('ctrl+]', '3');
  assert.match(await shell.frame(), /\[git\.changes] s1 focused/);
  await shell.press('ctrl+]', 'f');
  await shell.click('Fix the map zoom');
  assert.match(await shell.frame(), /\[terminal\.live] s2 focused/);
  await shell.press('ctrl+]', '2', 'ctrl+]', '3');
  assert.match(await shell.frame(), /\[git\.changes] s2 focused/);
  await shell.click('Add the tide table');
  assert.match(await shell.frame(), /\[chat\.read] s1 focused/);
  // Its tabs are as before.
  await shell.press('ctrl+]', '3');
  assert.match(await shell.frame(), /\[git\.changes] s1 focused/);
  await shell.destroy();
});

test('after the prefix one key moves the focus, the tabs and the zoom, and goes back', async () => {
  const shell = await open();
  await shell.click('Add the tide table');
  await shell.press('ctrl+]');
  assert.match(await shell.frame(), /ctrl\+] .*space palette .*n\/p tab .*q quit/);
  await shell.press('n');
  assert.match(await shell.frame(), /\[chat\.read] s1 focused/);
  await shell.press('ctrl+]', 'p', 'ctrl+]', 'right', 'ctrl+]', 'left');
  assert.match(await shell.frame(), /\[terminal\.live] s1 focused/);
  await shell.press('ctrl+]', '3');
  assert.match(await shell.frame(), /\[git\.changes] s1 focused/);
  await shell.press('ctrl+]', '9', 'ctrl+]', 'x', 'ctrl+]', 'escape');
  assert.match(await shell.frame(), /\[git\.changes] s1 focused/);
  await shell.press('ctrl+]', 'b');
  assert.match(await shell.frame(), /\[terminal\.live] s1/);
  await shell.press('ctrl+]', 'f');
  assert.doesNotMatch(await shell.frame(), /] s1 focused/);
  await shell.press('ctrl+]', 'tab');
  assert.match(await shell.frame(), /] s1 focused/);
  await shell.press('ctrl+]', 'z');
  assert.doesNotMatch(await shell.frame(), /Axiboard|Chat/);
  await shell.press('ctrl+]', 'f');
  assert.match(await shell.frame(), /≡ Axiboard[\s\S]*Chat/);
  await shell.destroy();
});

test('quitting asks first, from the side bar or after the prefix', async () => {
  const shell = await open();
  await shell.press('q');
  assert.match(await shell.frame(), /Quit Axiboard Server[\s\S]*Sessions go on running/);
  await shell.press('ctrl+]', 'n');
  assert.deepEqual(shell.quits, []);
  await shell.press('ctrl+c', 'y');
  // The focus is on No: enter alone quits nothing.
  await shell.press('ctrl+]', 'q', 'return');
  assert.deepEqual(shell.quits, [1]);
  await shell.press('ctrl+]', 'q', 'y');
  assert.deepEqual(shell.quits, [1, 1]);
  await shell.destroy();
});

test('quitting says how many sessions it stops when they run inside the program, and promises nothing when not told', async () => {
  const asked = async (settings: unknown, active: unknown, says: RegExp): Promise<void> => {
    const link = createDemoLink();
    link.answer('get-global-settings', settings);
    link.answer('get-active-sessions', active);
    const shell = await open({ link });
    await shell.press('q');
    assert.match(await shell.frame(), says);
    await shell.press('n');
    await shell.destroy();
  };
  const inside = { values: {}, options: { terminalEngine: { engine: 'inside' } } };
  await asked(inside, ['a', 'b'], /The 2 running sessions are/);
  await asked(inside, ['a'], /The running session is/);
  await asked(inside, [], /No session is running\./);
  await asked(inside, 'nothing', /No session is running\./);
  await asked({ values: {} }, [], /Running sessions may be/);
});

test('a session that gets its real id keeps what is being written in its view', async () => {
  function Writer({ target, focused }: ViewProps) {
    const [text, setText] = useState('');
    return (
      <box flexDirection="column">
        <text>{`session ${target.sessionId ?? ''}`}</text>
        <TextField value={text} onChange={setText} focused={focused} />
      </box>
    );
  }
  const note: ViewDefinition = { id: 'terminal.live', title: 'Note', scope: 'session', component: Writer };
  const shell = await open({ views: [note] });
  await shell.click('Add the tide table');
  await shell.type('half a note');
  await shell.run(() => shell.link.emit('session-detected', 's1', 'real'));
  await shell.run(() => shell.link.emit('session-forked', 'real', 'forked'));
  assert.match(await shell.frame(), /session forked[\s\S]*half a note/);
  await shell.run(() => shell.hosts.navigation.navigation.open('terminal.live', { sessionId: 'forked', projectId: 'harbor', folder: '/work/harbor-app' }));
  assert.match(await shell.frame(), /half a note/);
  await shell.destroy();
});

test('escape that nothing takes goes back, then to the side bar; a terminal and a view with its own keep it', async () => {
  function Takes({ focused }: ViewProps) {
    const [times, setTimes] = useState(0);
    useKeys(focused, [{ key: 'escape', run: () => setTimes((was) => was + 1) }]);
    return <text>{`took ${times}`}</text>;
  }
  const own: ViewDefinition = { id: 'alerts.notifications', title: 'Own', scope: 'app', component: Takes };
  const shell = await open({ views: [...VIEWS, own] });
  await shell.press('tab');
  await shell.run(() => shell.hosts.navigation.navigation.open('overview.all', {}));
  await shell.press('escape');
  assert.match(await shell.frame(), /\[alerts\.questions] all focused/);
  await shell.press('escape');
  assert.match(await shell.frame(), /\[alerts\.questions] all *$/m);
  // In the side bar escape is the list's: nothing to go back to.
  await shell.press('escape', 'tab');
  await shell.run(() => shell.hosts.navigation.navigation.open('alerts.notifications', {}));
  await shell.press('escape');
  assert.match(await shell.frame(), /took 1/);
  await shell.destroy();
});

test("escape after jumps of one's own stays where it is, and goes to the side bar", async () => {
  const shell = await open();
  await shell.click('field-notes');
  await command(shell, 'harbor-app');
  await command(shell, 'Changes');
  await shell.press('escape');
  assert.match(await shell.frame(), /\[git\.changes] harbor *$/m);
  assert.match(await shell.frame(), /side bar/);
  await shell.destroy();
});

test("escape in a session's terminal is the program's", async () => {
  const shell = await open({ views: [...TERMINAL, ...VIEWS.filter((one) => one.scope === 'app')] });
  await shell.click('Add the tide table');
  await shell.press('escape');
  assert.deepEqual(shell.link.callsOf('terminal-input').at(-1)?.[0], 's1');
  assert.equal(shell.hosts.navigation.places.get().top.viewId, 'terminal.live');
  await shell.destroy();
});

test("the side bar's Enter into a session that waits says that what is typed was not sent", async () => {
  const shell = await open({ views: [...TERMINAL, ...VIEWS.filter((one) => one.scope === 'app')] });
  for (let row = 0; row < 12 && !/› +! Fix the map zoom/.test(await shell.frame()); row += 1) await shell.press('down');
  await shell.press('return');
  await shell.run(() => pressKey(shell.setup.mockInput, 'y'));
  await shell.run(() => pressKey(shell.setup.mockInput, 'return'));
  assert.deepEqual(
    shell.link.callsOf('terminal-input').filter(([id]) => id === 's2'),
    [],
  );
  assert.match(await shell.frame(), /This session waits for an answer/);
  await shell.destroy();
});

test('a view gets the same target object until what it says changes', async () => {
  const seen = new Set<object>();
  function Watches({ target }: ViewProps) {
    seen.add(target);
    return <text>{`folder ${target.folder ?? 'none'}`}</text>;
  }
  const watched: ViewDefinition = { id: 'terminal.live', title: 'Watched', scope: 'session', component: Watches };
  const shell = await open({ views: [watched] });
  await shell.click('Add the tide table');
  await shell.run(() => shell.link.emit('cli-busy-state', 's1', true));
  await shell.run(() => shell.link.emit('projects-changed'));
  await shell.run(() => shell.link.emit('cli-busy-state', 's1', false));
  // A dialog draws the workspace again too: an effect on the target that asks must not ask at each draw.
  await shell.press('ctrl+]', 'q');
  await shell.press('n');
  assert.match(await shell.frame(), /folder \/work\/harbor-app/);
  assert.equal(seen.size, 1);
  await shell.run(() => shell.hosts.navigation.navigation.open('terminal.live', { sessionId: 's2' }));
  assert.equal(seen.size, 2);
  await shell.destroy();
});

test('the palette goes to views, projects and sessions, and keeps the last used on top', async () => {
  const shell = await open();
  await shell.press('ctrl+]', 'space');
  assert.match(await shell.frame(), /Go to or run[\s\S]*Alerts[\s\S]*Zoom the view/);
  await shell.type('tide');
  await shell.press('return');
  assert.match(await shell.frame(), /\[terminal\.live] s1 focused/);
  await shell.press('ctrl+]', 'return');
  assert.match(await shell.frame(), /› Add the tide table[\s\S]*Chat/);
  await shell.type('Chat');
  await shell.press('return');
  assert.match(await shell.frame(), /\[chat\.read] s1/);
  await shell.press('ctrl+]', 'ctrl+]');
  await shell.type('field-notes');
  await shell.press('return');
  assert.match(await shell.frame(), /\[git\.changes] notes/);
  await shell.press('ctrl+]', 'space');
  await shell.type('Overview');
  await shell.press('return');
  assert.match(await shell.frame(), /\[overview\.all] all/);
  await shell.press('ctrl+]', 'space', 'escape');
  assert.doesNotMatch(await shell.frame(), /Go to or run/);
  await shell.destroy();
});

async function command(shell: Shell, words: string): Promise<void> {
  await shell.press('ctrl+]', 'space');
  await shell.type(words);
  await shell.press('return');
}

test('the palette zooms, reads again, changes the prefix and quits', async () => {
  const shell = await open();
  await command(shell, 'Zoom');
  assert.doesNotMatch(await shell.frame(), /≡ Axiboard/);
  const reads = shell.link.callsOf('get-projects').length;
  await command(shell, 'Read projects');
  assert.equal(shell.link.callsOf('get-projects').length, reads + 1);
  await command(shell, 'prefix key');
  await shell.press('ctrl+u', 'backspace', 'backspace', 'backspace', 'backspace', 'backspace', 'backspace');
  await shell.type('a');
  await shell.press('return');
  assert.match(await shell.frame(), /a cannot be the prefix/);
  await command(shell, 'prefix key');
  await shell.press('return');
  await command(shell, 'prefix key');
  await shell.press('escape');
  assert.equal(shell.hosts.preferences.get(PREFIX), 'ctrl+]');
  assert.match(await shell.frame(), /The prefix is now ctrl\+]/);
  await command(shell, 'Quit');
  await shell.press('y');
  assert.deepEqual(shell.quits, [1]);
  await shell.destroy();
});

test('on a narrow terminal the side bar takes the screen while it has the keyboard', async () => {
  const shell = await open({ width: 80 });
  assert.doesNotMatch(await shell.frame(), /\[alerts\.questions]/);
  await shell.click('Add the tide table');
  const frame = await shell.frame();
  assert.match(frame, /\[terminal\.live] s1 focused/);
  assert.doesNotMatch(frame, /≡ Axiboard/);
  await shell.press('ctrl+]', 'f');
  assert.match(await shell.frame(), /≡ Axiboard/);
  await shell.destroy();
});

test('it follows the engine: what sessions do, new ids, the theme, and a view another view opens', async () => {
  const shell = await open();
  await shell.run(() => shell.link.emit('cli-busy-state', 's3', true));
  assert.match(await shell.frame(), /● Export/);
  await shell.run(() => shell.link.emit('session-notices-changed', { ready: ['s3'], attention: [] }));
  await shell.run(() => shell.link.emit('cli-busy-state', 's3', false));
  assert.match(await shell.frame(), /◆ Export/);
  await shell.run(() => shell.link.emit('confirmations-changed', [{ id: 'c1' }]));
  await shell.run(() => shell.link.emit('confirmations-changed', 'nothing'));
  assert.match(await shell.frame(), /Questions to answer +1/);
  await shell.click('Questions to answer');
  assert.match(await shell.frame(), /\[alerts\.questions] all focused/);
  await shell.click('Add the tide table');
  await shell.run(() => shell.link.emit('session-detected', 's1', 'real'));
  await shell.run(() => shell.link.emit('session-forked', 7, 'x'));
  assert.match(await shell.frame(), /\[terminal\.live] real/);
  await shell.run(() => shell.hosts.navigation.navigation.open('git.changes', { projectId: 'notes' }));
  assert.match(await shell.frame(), /\[git\.changes] notes focused/);
  shell.link.answer('get-global-settings', { values: { appTheme: 'light-modern' } });
  await shell.run(() => shell.link.emit('global-settings-changed'));
  const spans = shell.setup.captureSpans().lines[0]?.spans ?? [];
  assert.ok(spans.some((span) => span.bg.r > 0.8 && span.bg.g > 0.8));
  await shell.destroy();
});

test('a newer version shows in the status line, and a click gives its command; no is no copy', async () => {
  const shell = await open();
  const copied: string[] = [];
  shell.setup.renderer.copyToClipboardOSC52 = (text) => copied.push(text) > 0;
  assert.doesNotMatch(await shell.frame(), /is out/);
  shell.link.answer('updater-state', { mode: 'manual', phase: 'available', version: '9.9.9', details: 'sh install-server.sh' });
  await shell.run(() => shell.link.emit('updater-event'));
  await shell.click('↑ 9.9.9 is out');
  assert.match(await shell.frame(), /Axiboard Server 9\.9\.9 is out[\s\S]*sh install-server\.sh/);
  await shell.press('n');
  assert.deepEqual(copied, []);
  await shell.destroy();
});

test('with no project yet, the view starts with the keyboard, as it says how to make one', async () => {
  const link = createDemoLink();
  link.answer('get-project-tree', { projects: [] });
  const shell = await open({ link });
  assert.match(await shell.frame(), /\[alerts\.questions] all focused/);
  await shell.destroy();
});

test("the side bar's cursor stays on its session when newer ones push it off the list: enter opens that one", async () => {
  const link = createDemoLink();
  const at = (day: number): string => `2026-03-${String(day).padStart(2, '0')}T00:00:00Z`;
  const folders = (newer: number) => [{ folder: 'f', projectPath: '/work/harbor-app', sessions: Array.from({ length: newer + 1 }, (_, day) => ({ sessionId: `d${day}`, name: `Day ${day}`, projectId: 'harbor', projectPath: '/work/harbor-app', modified: at(day + 1) })) }];
  link.answer('get-projects', folders(2));
  link.answer('get-session-states', []);
  const shell = await open({ link });
  await shell.press('down', 'down', 'down', 'down');
  assert.match(await shell.frame(), /› +· Day 0/);
  link.answer('get-projects', folders(9));
  await shell.run(() => link.emit('projects-changed'));
  assert.match(await shell.frame(), /› +· Day 0/);
  await shell.press('return');
  assert.match(await shell.frame(), /\[terminal\.live] d0 focused/);
  await shell.destroy();
});

test('copies what is selected with the mouse', async () => {
  const shell = await open();
  const copied: string[] = [];
  const { renderer } = shell.setup;
  renderer.copyToClipboardOSC52 = (text) => copied.push(text) > 0;
  await shell.run(() => renderer.emit('selection', { getSelectedText: () => 'picked' }));
  await shell.run(() => renderer.emit('selection', { getSelectedText: () => '' }));
  assert.deepEqual(copied, ['picked']);
  await shell.destroy();
});

test('with no view for where it is, it says what to do, and a failed read is said', async () => {
  const link = createDemoLink();
  link.answer('get-project-tree', () => {
    throw new Error('database is closed');
  });
  const shell = await open({ link, views: [] });
  await shell.press('tab');
  assert.match(await shell.frame(), /Error: database is closed[\s\S]*Choose a project or a session/);
  await shell.press('ctrl+]', 'n', 'ctrl+]', '1');
  await shell.destroy();
});

test('the status bar says the version that runs, where the engine says one', async () => {
  for (const [said, shown] of [
    ['4.5.6', true],
    [7, false],
  ] as const) {
    const link = createDemoLink();
    link.answer('get-app-version', said);
    const shell = await open({ link, width: 220 });
    assert.equal((await shell.frame()).includes('v4.5.6'), shown);
    await shell.destroy();
  }
});

test('a prefix saved before it was refused gives way to ctrl+], and that is said', async () => {
  const hosts = createAppHosts(VIEWS);
  hosts.preferences.kept.set(() => ({ prefix: 'ctrl+c' }));
  const screen = await draw(<App link={createDemoLink()} views={VIEWS} hosts={hosts} quit={() => undefined} />, { width: 120, height: 30 });
  await screen.settle();
  assert.equal(hosts.dialogs.notice.get()?.text, 'ctrl+c cannot be the prefix: the programs in a terminal need it to be interrupted. The prefix is ctrl+] again.');
  assert.equal(hosts.preferences.kept.get()['prefix'], 'ctrl+]');
  await screen.destroy();
});

test('a kept prefix that is no key at all gives way too', async () => {
  const hosts = createAppHosts(VIEWS);
  hosts.preferences.kept.set(() => ({ prefix: 'a' }));
  const screen = await draw(<App link={createDemoLink()} views={VIEWS} hosts={hosts} quit={() => undefined} />, { width: 120, height: 30 });
  await screen.settle();
  assert.equal(hosts.dialogs.notice.get()?.text, 'a cannot be the prefix. The prefix is ctrl+] again.');
  assert.equal(hosts.preferences.get(PREFIX), 'ctrl+]');
  await screen.destroy();
});

test('the key the tmux of the Docker image keeps is no prefix: one saved before gives way, with the reason', async (context) => {
  process.env['AXIBOARD_IMAGE_KEY'] = 'ctrl+\\';
  context.after(() => delete process.env['AXIBOARD_IMAGE_KEY']);
  const hosts = createAppHosts(VIEWS);
  hosts.preferences.kept.set(() => ({ prefix: 'ctrl+\\' }));
  const screen = await draw(<App link={createDemoLink()} views={VIEWS} hosts={hosts} quit={() => undefined} />, { width: 120, height: 30 });
  await screen.settle();
  assert.equal(hosts.dialogs.notice.get()?.text, 'ctrl+\\ cannot be the prefix here: the tmux this container runs Axiboard in takes it, to detach. The prefix is ctrl+] again.');
  assert.equal(hosts.preferences.get(PREFIX), 'ctrl+]');
  await screen.destroy();
});

test("a prefix that is the tmux's own around the program is said, once it starts", async () => {
  const hosts = createAppHosts(VIEWS);
  const host = { dataDir: '', ring: () => undefined, outerKey: 'ctrl+]' };
  const screen = await draw(
    <HostContext.Provider value={host}>
      <App link={createDemoLink()} views={VIEWS} hosts={hosts} quit={() => undefined} />
    </HostContext.Provider>,
    { width: 120, height: 30 },
  );
  await screen.settle();
  assert.equal(hosts.dialogs.notice.get()?.text, 'tmux takes ctrl+] first: press it twice here, or choose another prefix in Settings › Shortcuts');
  await screen.destroy();
});

/** "New session" of the palette, on a page that says which project it was opened for. */
const STARTING: ViewDefinition[] = [...VIEWS, view('sessions.new', 'New session', 'app')];

test('the palette starts a new session where the user is: the project on screen, its session, or none', async () => {
  const shell = await open({ views: STARTING });
  await command(shell, 'New session');
  assert.match(await shell.frame(), /\[sessions\.new] all/);
  await shell.click('field-notes');
  await command(shell, 'New session');
  assert.match(await shell.frame(), /\[sessions\.new] notes/);
  await shell.click('Fix the map zoom');
  await command(shell, 'New session');
  assert.match(await shell.frame(), /\[sessions\.new] harbor/);
  await shell.destroy();
});

test('with the keyboard on the side bar, the row under the cursor says where', async () => {
  const shell = await open({ views: STARTING });
  // The cursor goes down from the row of the app to the first project, which is not opened.
  await shell.press('down');
  await command(shell, 'New session');
  assert.match(await shell.frame(), /\[sessions\.new] harbor/);
  await shell.destroy();
});
