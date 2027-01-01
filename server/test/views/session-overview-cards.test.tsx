// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The cards of the Session Overview as their sessions end, start and are resumed; their menus and commands, the dock,
// the groups and the search; and a split whose plain terminal ends.
import assert from 'node:assert/strict';
import { afterEach, mock, test } from 'node:test';
import { isList } from '@axiboard/shared/is-record';
import { layoutsIn, splitBeside } from '../../src/ui/pane-layouts';
import { dockedIds } from '../../src/views/session-overview/dock';
import { pageMemory, startedOnPage } from '../../src/views/session-overview/memory';
import { DEFAULT_PAGE, prefsOf } from '../../src/views/session-overview/prefs';
import { TerminalFront } from '../../src/views/terminal/agent-events';
import { createFakeLink } from '../support/fake-link';
import { createHosts, renderInShell } from '../support/render-view';
import { answer, titleOfDialog } from './screen';
import { all, cards, closed, closeScreens, engine, FOLDERS, show, toClose, withClosed, type Overview } from './support/overview';

afterEach(closeScreens);

const memory = (screen: Overview) => pageMemory(screen.hosts.stores.preferences, 'all');
const dockOf = (screen: Overview): string[] => dockedIds(screen.hosts.stores.preferences.get(prefsOf('all')).dock);
const front = (screen: Overview): string => memory(screen).state.get().front ?? '';
const exit = (screen: Overview, sessionId: string, ...how: unknown[]): Promise<void> => screen.run(() => screen.link.emit('process-exited', sessionId, ...how));
const calls = (screen: Overview, method: 'attach-terminal' | 'fit-terminal', sessionId: string): number => screen.link.callsOf(method).filter(([id]) => id === sessionId).length;

function choices(screen: Overview): string[] {
  const [asked] = screen.hosts.dialogs.asked.get();
  assert.ok(asked?.kind === 'pick', 'No list is open');
  return asked.choices.map((one) => one.id);
}

async function menu(screen: Overview, title: string, id: string): Promise<void> {
  await screen.rightClick(title);
  await answer(screen, id);
}

/** Writes the query over the one the field has, and keeps it. */
async function search(screen: Overview, query: string, was = ''): Promise<void> {
  await screen.command('cards-search');
  if (query !== was) {
    for (let at = 0; at < was.length; at += 1) await screen.press('backspace');
    if (query) await screen.type(query);
  }
  await screen.press('return');
}

/** Used a minute ago: it stands after the two open sessions of the demo. */
const SHELL = { sessionId: 't1', name: 'Plain shell', type: 'terminal', projectId: 'harbor', projectPath: '/work/harbor-app', modified: new Date(Date.now() - 60_000).toISOString() };

test('a card the user ended leaves the page and the dock, a plain terminal too, and one that died stays', async () => {
  const link = engine();
  link.answer('get-projects', [...FOLDERS, { folder: 't', projectPath: '/work/harbor-app', sessions: [SHELL] }]);
  link.answer('get-session-states', [{ sessionId: 's1' }, { sessionId: 's2' }, { sessionId: 't1' }]);
  const screen = await show({ link, width: 160, height: 40 });
  await screen.click('◫');
  assert.deepEqual(dockOf(screen), ['s1']);
  await exit(screen, 's1', null, 'SIGHUP', true);
  await exit(screen, 't1', 1);
  await exit(screen, 's2', 1);
  const frame = await screen.frame();
  assert.doesNotMatch(frame, /Add the tide table|Plain shell/);
  assert.match(frame, /Fix the map zoom.*✕/);
  assert.deepEqual(dockOf(screen), []);
});

test('while a card fills the page nothing moves to another, and the page is whole once it is gone', async () => {
  const screen = await show();
  await screen.command('maximize-pane');
  for (const id of ['focus-pane-right', 'next-session', 'cards-next-page']) await screen.command(id);
  assert.equal(await screen.typedIn(), 's1');
  await exit(screen, 's1', 0);
  assert.match(await screen.frame(), /Fix the map zoom/);
  assert.equal(memory(screen).state.get().maximized, null);
  // One that died fills the page too, and Escape puts it back.
  await exit(screen, 's2', 1);
  await screen.command('maximize-pane');
  assert.equal(memory(screen).state.get().maximized, 's2');
  await screen.press('escape');
  assert.equal(memory(screen).state.get().maximized, null);
});

test('a session just started takes no other card the keys until it is listed', async () => {
  const screen = await show();
  await screen.run(() => startedOnPage(screen.hosts.stores.preferences, 'all', 's9'));
  const typed = screen.link.callsOf('terminal-input').length;
  await screen.type('q');
  assert.equal(screen.link.callsOf('terminal-input').length, typed);
  assert.equal(screen.place().target.sessionId, undefined);
  await screen.run(() => {
    screen.link.answer('get-projects', [...FOLDERS, { folder: 'x', projectPath: '/work/harbor-app', sessions: [{ ...SHELL, sessionId: 's9', name: 'Brand new', type: 'claude' }] }]);
    screen.link.answer('get-session-states', [{ sessionId: 's1' }, { sessionId: 's2' }, { sessionId: 's9' }]);
    screen.link.emit('projects-changed');
  });
  assert.equal(await screen.typedIn(), 's9');
});

test('an earlier session resumed from its card is in front before it has a card of its own', async () => {
  const link = engine();
  link.answer('launch-session', { sessionId: 's4' });
  const screen = await show({ link, height: 40, prefs: withClosed });
  await screen.click('+1 earlier');
  await answer(screen, 's4');
  assert.deepEqual([front(screen), screen.place().target.sessionId], ['s4', undefined]);
  await screen.run(() => {
    link.answer('get-session-states', [{ sessionId: 's1' }, { sessionId: 's2' }, { sessionId: 's4' }]);
    link.emit('projects-changed');
  });
  assert.equal(await screen.typedIn(), 's4');
});

test('what the menu of a card starts stays on the page, and a resumed session keeps its place', async () => {
  const screen = await show({ height: 40, prefs: withClosed });
  const ofClosed = (id: string): Promise<void> => menu(screen, 'Export to Markdown', id);
  const back = (): Promise<void> => screen.run(() => screen.hosts.navigation.navigation.close());
  await ofClosed('resume');
  assert.deepEqual([screen.place().viewId, front(screen), memory(screen).places.newIds.size], [all.id, 's3', 0]);
  screen.link.answer('launch-session', { sessionId: 'f1' });
  await ofClosed('fork');
  assert.deepEqual([screen.place().viewId, [...memory(screen).places.newIds]], [all.id, ['f1']]);
  await ofClosed('new-here');
  assert.deepEqual(screen.place(), { viewId: 'sessions.new', target: { projectId: 'notes', folder: '/work/field-notes', focusOn: { stay: 'all' } } });
  await back();
  await ofClosed('resume-options');
  assert.deepEqual(screen.place().target.focusOn, { resume: 's3', stay: 'all' });
  await back();
  // The session's own entry for its chat goes there as it is.
  await ofClosed('chat');
  assert.deepEqual(screen.place(), { viewId: 'sessions.chat', target: { sessionId: 's3' } });
  await back();
  await ofClosed('open');
  assert.equal(screen.place().viewId, 'sessions.chat');
});

test('the menu of a card asks to restart it, leaves it out of a search that keeps it out, and takes an ended one off', async () => {
  const screen = await show({ height: 40 });
  await menu(screen, 'Add the tide table', 'restart');
  await answer(screen, false);
  assert.deepEqual(screen.link.callsOf('stop-session'), []);
  await screen.command('cards-search');
  await screen.press('escape');
  await search(screen, 'the');
  await menu(screen, 'Add the tide table', 'leave-out');
  assert.match(await screen.frame(), /Search "the": 1 result .*\[Restore 1 left out\]/);
  await search(screen, 'the', 'the');
  assert.match(await screen.frame(), /\[Restore 1 left out\]/);
  await search(screen, '', 'the');
  assert.doesNotMatch(await screen.frame(), /Restore|Search "/);
  await exit(screen, 's2', 1);
  await menu(screen, 'Fix the map zoom', 'dismiss');
  assert.doesNotMatch(await screen.frame(), /Fix the map zoom/);
});

test('"Stop N running" stops nothing without a yes, and goes past one that cannot be stopped', async () => {
  const link = engine();
  link.answer('stop-session', (id: unknown) => (id === 's1' ? { ok: false, error: 'not running' } : { ok: true }));
  const screen = await show({ link });
  await search(screen, 'the');
  assert.match(await screen.frame(), /Search "the": 2 results/);
  await screen.command('cards-stop-found');
  await answer(screen, false);
  assert.deepEqual(link.callsOf('stop-session'), []);
  await screen.command('cards-stop-found');
  await answer(screen, true);
  assert.deepEqual(link.callsOf('stop-session'), [['s1'], ['s2']]);
});

test('a command is offered where it does something, and a card splits beside the cards from the keyboard', async () => {
  const screen = await show({ width: 160, height: 40 });
  assert.ok(screen.offered().includes('add-to-split'));
  assert.ok(!screen.offered().includes('close-pane'));
  await screen.command('split-right');
  await answer(screen, null);
  await screen.command('add-to-split');
  assert.deepEqual(dockOf(screen), ['s1']);
  assert.ok(!screen.offered().includes('add-to-split'));
  await exit(screen, 's2', 1);
  await menu(screen, 'Fix the map zoom', 'dismiss');
  assert.deepEqual(dockOf(screen), ['s1']);
  await screen.command('cards-open');
  assert.deepEqual(screen.place(), { viewId: 'terminal.live', target: { sessionId: 's1' } });

  const link = engine();
  link.answer('get-session-states', []);
  const ended = await show({ link, prefs: withClosed });
  assert.ok(ended.offered().includes('cards-open'));
  for (const id of ['maximize-pane', 'split-right', 'add-to-split', 'close-pane']) assert.ok(!ended.offered().includes(id), id);
});

test('docked sessions have their menu, the focus moves between their panes, and a resumed one keeps its pane', async () => {
  const screen = await show({ width: 160, height: 40 });
  await screen.click('◫');
  await screen.click('◫');
  assert.deepEqual(dockOf(screen), ['s1', 's2']);
  await screen.command('focus-pane-left');
  assert.equal(await screen.typedIn(), 's1');
  await screen.command('focus-pane-right');
  assert.equal(await screen.typedIn(), 's2');
  await screen.rightClick('▸ Fix the map zoom');
  const offered = choices(screen);
  assert.deepEqual([offered.includes('undock'), offered.includes('dock-down'), offered.includes('leave-out')], [true, true, false]);
  await answer(screen, 'undock');
  assert.deepEqual(dockOf(screen), ['s1']);
  assert.equal(await screen.typedIn(), 's2');

  screen.link.answer('launch-session', { sessionId: 'n1' });
  await exit(screen, 's1', 1);
  await screen.click('Add the tide table');
  await screen.press('r');
  assert.deepEqual(dockOf(screen), ['n1']);
  await exit(screen, 'n1', 1);
  await screen.press('x');
  assert.deepEqual(dockOf(screen), []);

  screen.link.answer('launch-session', { sessionId: 'n2' });
  await exit(screen, 's2', 1);
  await screen.click('Fix the map zoom');
  await screen.press('r');
  assert.equal(front(screen), 'n2');
  await exit(screen, 'n2', 1);
  await screen.press('x');
  assert.equal(memory(screen).places.held.has('n2'), false);
});

test('a docked session no list holds is still shown, with no menu and nothing to open', async () => {
  const link = engine();
  link.answer('get-session-states', [{ sessionId: 's1' }, { sessionId: 'ghost' }]);
  const screen = await show({ link, width: 120, prefs: { dock: { split: 'row', ratio: 0.5, a: { session: 'ghost' }, b: { cards: true } } } });
  await screen.rightClick('  Session');
  assert.equal(screen.hosts.dialogs.asked.get().length, 0);
  assert.equal(front(screen), 'ghost');
  await screen.command('cards-open');
  assert.equal(screen.place().viewId, all.id);
});

test('the cursor goes with a group that folds, and to what an older row held back', async () => {
  const link = engine();
  link.answer('get-session-states', []);
  link.answer('get-global-settings', { values: { visibleSessionCount: 1, sessionMaxAgeDays: 30 }, options: {} });
  const screen = await show({ link, height: 60, prefs: { view: { ...DEFAULT_PAGE.view, includeClosed: true, group: { by: 'folder' } } } });
  const first = front(screen);
  await screen.press('c');
  assert.match(front(screen), /^folded:/);
  await screen.press('return');
  assert.equal(front(screen), first);
  const onOlder = (): Promise<void> => screen.run(() => memory(screen).state.set((was) => ({ ...was, front: 'older:/work/field-notes' })));
  await onOlder();
  // "." on the row has the actions of its folder, as the group's heading; "x" finds nothing to take off.
  await screen.press('.');
  assert.equal(titleOfDialog(screen), 'work/field-notes');
  await answer(screen, null);
  await screen.press('x');
  assert.equal(screen.hosts.dialogs.asked.get().length, 0);
  assert.equal(front(screen), 'older:/work/field-notes');
  await screen.command('next-session');
  assert.doesNotMatch(front(screen), /^older:/);
  await onOlder();
  await screen.press('return');
  assert.equal(front(screen), 's5');
});

test('a group by project starts sessions from its heading, one by CLI does not', async () => {
  const screen = await show({ height: 40, prefs: { view: { ...DEFAULT_PAGE.view, group: { by: 'cli' } } } });
  const lines = async (): Promise<string[]> => (await screen.frame()).split('\n');
  const heading = async (): Promise<string> => (await lines()).find((line) => line.includes('▾ ')) ?? '';
  assert.doesNotMatch(await heading(), / \+ /);
  await screen.change({ view: { ...DEFAULT_PAGE.view, group: { by: 'project' } } });
  assert.match(await heading(), /harbor-app \(2\) +\+/);
  const row = (await lines()).findIndex((line) => line.includes('▾ '));
  const column = (await heading()).lastIndexOf('+');
  await screen.run(() => screen.setup.mockMouse.click(column, row));
  assert.deepEqual(screen.place().target, { projectId: 'harbor', focusOn: { stay: 'all' } });
});

test('a closed card says what it has of its session, and reads its last message once the computer has it', async () => {
  mock.timers.enable({ apis: ['setInterval'] });
  try {
    const link = engine();
    const stray = { projectId: undefined, projectPath: '/work/stray' };
    link.answer('get-session-states', [{ sessionId: 's1', context: { tokens: 95, window: 100 } }]);
    link.answer('get-projects', [...FOLDERS.slice(0, 1), { folder: 'x', projectPath: '/work/stray', sessions: [closed('s7', 'One message', { ...stray, messageCount: 1 }), closed('s8', 'No date', { ...stray, messageCount: undefined, modified: undefined })] }]);
    link.answer('get-session-previews', () => ({}));
    const screen = await show({ link, height: 40, prefs: withClosed });
    const frame = await screen.frame();
    assert.match(frame, /95%/);
    assert.match(frame, /1 message ·/);
    link.answer('get-session-previews', (ids: unknown) => Object.fromEntries((isList(ids) ? ids : []).map((id) => [String(id), 'Said at last'])));
    await screen.run(() => mock.timers.tick(60_000));
    assert.match(await screen.frame(), /Said at last/);
    const asked = link.callsOf('get-session-previews').length;
    await screen.run(() => mock.timers.tick(60_000));
    assert.equal(link.callsOf('get-session-previews').length, asked);
    // One with no date is older than any: its card is drawn once it is asked for.
    await screen.click('+ 1 older');
    assert.match(await screen.frame(), /No date/);
  } finally {
    mock.timers.reset();
  }
});

test('the page says what it cannot read, and stands without what the engine has not', async () => {
  const broken = engine();
  broken.answer('get-projects', () => {
    throw new Error('no index');
  });
  assert.match(await (await show({ link: broken, viewId: cards.id })).frame(), /Error: no index/);

  const old = engine();
  const without = new Set(['get-global-settings', 'get-session-previews', 'get-changed-sessions']);
  const bare = await show({ link: { ...old, has: (method) => !without.has(method) }, prefs: withClosed, height: 40 });
  assert.doesNotMatch(await bare.frame(), /The last words said/);
  await bare.rightClick('Add the tide table');
  assert.equal(choices(bare).includes('maximize'), true);

  const failing = engine();
  failing.answer('get-changed-sessions', () => {
    throw new Error('not now');
  });
  const project = await show({ link: failing, viewId: cards.id, target: { projectId: 'harbor' } });
  await project.rightClick('Add the tide table');
  const [asked] = project.hosts.dialogs.asked.get();
  assert.ok(asked?.kind === 'pick');
  assert.equal(asked.choices[0]?.title, 'Show in Split');
});

test('a question that is left changes nothing, a refusal is said, and "Filter & view" changes the grid', async () => {
  const link = engine();
  link.answer('launch-session', { ok: true });
  link.answer('stop-session', () => {
    throw new Error('no such process');
  });
  const screen = await show({ link, height: 40, prefs: withClosed });
  await screen.click('+1 earlier');
  await answer(screen, null);
  await screen.click('[ Resume ]');
  assert.equal(front(screen), 's1');
  await screen.click('■');
  await answer(screen, true);
  assert.equal(screen.hosts.dialogs.notice.get()?.text, 'no such process');
  await screen.command('cards-view');
  await answer(screen, 'Columns');
  await answer(screen, '3');
  assert.equal(screen.hosts.stores.preferences.get(prefsOf('all')).cols, 3);
});

test('a card, docked too, says that it is one: the program gets its size back when it goes', async () => {
  const screen = await show({ width: 160, height: 40 });
  const asCard = (sessionId: string): boolean => {
    const asked = screen.link.callsOf('fit-terminal').filter(([id]) => id === sessionId);
    return asked.length > 0 && asked.every((call) => call[3] === true);
  };
  assert.deepEqual([asCard('s1'), asCard('s2')], [true, true]);
  await screen.click('◫');
  assert.deepEqual(dockOf(screen), ['s1']);
  assert.equal(asCard('s1'), true);
});

test('a session resumed from elsewhere is attached again, and only the card in front takes its size back', async () => {
  const screen = await show();
  await screen.run(() => {
    screen.link.emit('terminal-size', 's1', 33, 11);
    screen.link.emit('terminal-size', 's2', 33, 11);
  });
  const ofFront = calls(screen, 'fit-terminal', 's1');
  const ofOther = calls(screen, 'fit-terminal', 's2');
  await screen.run(() => screen.setup.renderer.emit('focus'));
  assert.deepEqual([calls(screen, 'fit-terminal', 's1'), calls(screen, 'fit-terminal', 's2')], [ofFront + 1, ofOther]);
  await exit(screen, 's2', 1);
  const attached = calls(screen, 'attach-terminal', 's2');
  await screen.run(() => screen.link.emit('projects-changed'));
  assert.equal(calls(screen, 'attach-terminal', 's2'), attached + 1);
  // With states that cannot be read, an ended one stays as it is.
  await exit(screen, 's1', 1);
  screen.link.answer('get-session-states', () => {
    throw new Error('busy');
  });
  const before = calls(screen, 'attach-terminal', 's1');
  await screen.run(() => screen.link.emit('projects-changed'));
  assert.equal(calls(screen, 'attach-terminal', 's1'), before);
});

test('a plain terminal that ends leaves its split, and the pane beside it takes the front', async () => {
  const hosts = createHosts(createFakeLink({}), 'terminal.live', { sessionId: 't1' });
  const layouts = layoutsIn(hosts.stores.preferences);
  splitBeside(layouts, { beside: 't1', added: 's1', direction: 'right' });
  const sessions = [SHELL, { sessionId: 's1', projectPath: '/work/harbor-app' }];
  const data = { projects: [], folders: [{ folder: 'f', projectPath: '/work/harbor-app', sessions }], live: {}, notices: { ready: new Set<string>(), attention: new Set<string>() }, confirmations: [], loading: false, error: null, reload: () => undefined };
  const screen = toClose(await renderInShell(<TerminalFront target={{ sessionId: 't1' }} data={data} />, hosts));
  await screen.run(() => hosts.link.emit('process-exited', 's1', 0));
  assert.ok(layouts.layoutOf('t1'));
  await screen.run(() => hosts.link.emit('process-exited', 't1', 0));
  assert.equal(layouts.layoutOf('s1'), null);
  assert.equal(screen.place().target.sessionId, 's1');
  // Out of every split, it is heard of again with nothing to do.
  await screen.run(() => hosts.link.emit('process-exited', 't1', 0));
  assert.equal(layouts.layoutOf('s1'), null);
});
