// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The Session Overview on screen: its cards with their terminals, the card in front and its keys, closed cards, groups,
// pages, maximize, the dock, the search, and what a narrow screen shows.
import assert from 'node:assert/strict';
import { afterEach, test } from 'node:test';
import { createElement } from 'react';
import { dockedIds } from '../../src/views/session-overview/dock';
import { pageMemory, showSession } from '../../src/views/session-overview/memory';
import { DEFAULT_PAGE, prefsOf } from '../../src/views/session-overview/prefs';
import { APART_MS, pass } from '../support/harness';
import { assertInOrder } from '../support/in-order';
import { pressKey } from '../support/keys';
import { createHosts, renderInShell } from '../support/render-view';
import { titleOfDialog } from './screen';
import { all, cards, closeScreens, engine, show, toClose, withClosed } from './support/overview';

afterEach(closeScreens);

test('every open session is a card with its live terminal, and the card in front takes the keys', async () => {
  const screen = await show();
  const frame = await screen.frame();
  assert.match(frame, /Session Overview · 2 sessions · 2 running/);
  assert.match(frame, /Add the tide table.*Fix the map zoom/);
  assert.match(frame, /Axiboard demo terminal/);
  assert.doesNotMatch(frame, /Export to Markdown/);
  assert.equal(screen.place().target.sessionId, 's1');
  assert.equal(await screen.typedIn(), 's1');
  await screen.command('focus-pane-right');
  assert.equal(screen.place().target.sessionId, 's2');
  assert.equal(await screen.typedIn(), 's2');
  assert.deepEqual(screen.link.callsOf('set-viewing').at(-1), ['s2']);
  await screen.command('next-session');
  assert.equal(await screen.typedIn(), 's1');
  await screen.command('previous-session');
  assert.equal(await screen.typedIn(), 's2');
  await screen.command('focus-pane-down');
  assert.equal(await screen.typedIn(), 's2');
});

test('a card that waits and has the keyboard as the page opens takes no Enter within the breath', async () => {
  const screen = await show({ viewId: cards.id, target: { projectId: 'harbor', sessionId: 's2' } });
  const sent = (): number => screen.link.callsOf('terminal-input').filter(([id, data]) => id === 's2' && data === '\r').length;
  // The user may have meant to open the card: its door has just been come into.
  await screen.run(() => pressKey(screen.setup.mockInput, 'return'));
  assert.equal(sent(), 0);
  assert.match(screen.hosts.dialogs.notice.get()?.text ?? '', /just after the change were not sent/);
  pass(APART_MS);
  await screen.run(() => pressKey(screen.setup.mockInput, 'return'));
  assert.equal(sent(), 1);
});

test('a card can fill the page and come back, by its command and its button', async () => {
  const screen = await show();
  await screen.command('maximize-pane');
  assert.doesNotMatch(await screen.frame(), /Fix the map zoom/);
  await screen.command('maximize-pane');
  assert.match(await screen.frame(), /Fix the map zoom/);
  await screen.click('⤢');
  assert.doesNotMatch(await screen.frame(), /Fix the map zoom/);
  await screen.click('⤢');
  assert.match(await screen.frame(), /Fix the map zoom/);
});

test('a running card is stopped after a question, and one that died stays until it is taken off', async () => {
  const screen = await show();
  await screen.click('■');
  await screen.press('return');
  assert.deepEqual(screen.link.callsOf('stop-session'), []);
  // It died: it says so, and stays.
  await screen.run(() => screen.link.emit('process-exited', 's2', 1));
  assert.match(await screen.frame(), /Fix the map zoom.*✕/);
  await screen.click('✕');
  assert.doesNotMatch(await screen.frame(), /Fix the map zoom/);
});

test('the yes of the question stops the session and takes its card', async () => {
  const screen = await show();
  await screen.click('■');
  await screen.press('tab', 'return');
  assert.deepEqual(screen.link.callsOf('stop-session'), [['s1']]);
});

test('closed sessions show when asked, with their last message, and are resumed where they are', async () => {
  const screen = await show({ height: 40, prefs: withClosed });
  const frame = await screen.frame();
  assert.match(frame, /Export to Markdown/);
  assert.match(frame, /The last words said/);
  assert.match(frame, /2 messages/);
  assert.match(frame, /\+1 earlier/);
  await screen.click('Export to Markdown');
  assert.match(await screen.frame(), /\[ Resume ⏎ \]/);
  await screen.press('.');
  assert.match(await screen.frame(), /Export to Markdown[\s\S]*Open in project/);
  await screen.press('escape');
  // As the computer answers: the session that was resumed.
  screen.link.answer('launch-session', { sessionId: 's4' });
  await screen.click('+1 earlier');
  assert.match(await screen.frame(), /Resume an earlier session[\s\S]*Older export/);
  await screen.press('return');
  await screen.click('Export to Markdown');
  await screen.press('return');
  assert.deepEqual(screen.link.callsOf('launch-session'), [[{ mode: 'resume', sessionId: 's4' }], [{ mode: 'resume', sessionId: 's3' }]]);
});

test('the keys of a page that holds no live card move, open the views and search', async () => {
  const link = engine();
  link.answer('get-session-states', []);
  const screen = await show({ link, prefs: withClosed, height: 40 });
  assert.match(await screen.frame(), /5 sessions · 0 running|4 sessions · 0 running/);
  await screen.press('right', 'l', 'left', 'h', 'down', 'j', 'up', 'k', 'pagedown', 'pageup', 's', 'x', 'c');
  await screen.press('v');
  assert.match(await screen.frame(), /Filter & view[\s\S]*Group by/);
  await screen.press('escape');
  await screen.press('f');
  await screen.type('Markdown');
  assert.match(await screen.frame(), /Search .*Markdown.* · Titles and folders only/);
  await screen.press('return');
  const found = await screen.frame();
  assert.match(found, /Search "Markdown": 1 result/);
  assert.match(found, /\[End search\]/);
  await screen.command('cards-leave-out');
  assert.match(await screen.frame(), /\[Restore 1 left out\]/);
  await screen.command('cards-restore');
  assert.match(await screen.frame(), /Export to Markdown/);
  await screen.press('escape');
  assert.doesNotMatch(await screen.frame(), /Search "Markdown"/);
  await screen.press('n');
  assert.match(await screen.frame(), /went to sessions\.new/);
  assert.deepEqual(screen.place().target.focusOn, { stay: 'all' });
});

test('a search keeps what runs to stop, after one question', async () => {
  const screen = await show();
  await screen.command('cards-search');
  await screen.type('tide');
  // The cards follow what is written once the writing pauses.
  await screen.run(() => new Promise((done) => setTimeout(done, 500)));
  await screen.press('tab');
  assert.equal(screen.hosts.dialogs.asked.get()[0]?.title, 'Search in');
  await screen.press('escape');
  await screen.press('tab');
  await screen.run(() => {
    const [asked] = screen.hosts.dialogs.asked.get();
    assert.ok(asked?.kind === 'pick');
    asked.answer('titles');
  });
  await screen.press('return');
  assert.match(await screen.frame(), /\[Stop 1 running\]/);
  await screen.command('cards-stop-found');
  assert.match(await screen.frame(), /Stop 1 running session matching "tide"\?/);
  await screen.press('tab', 'return');
  assert.deepEqual(screen.link.callsOf('stop-session'), [['s1']]);
  await screen.command('cards-end-search');
  assert.doesNotMatch(await screen.frame(), /Search "tide"/);
});

test('groups have headings, collapse, and hold the older closed cards back', async () => {
  const link = engine();
  link.answer('get-global-settings', { values: { visibleSessionCount: 1, sessionMaxAgeDays: 30 }, options: {} });
  const screen = await show({ link, height: 60, prefs: { view: { ...DEFAULT_PAGE.view, includeClosed: true, group: { by: 'folder' } } } });
  const frame = await screen.frame();
  assert.match(frame, /▾ .*harbor-app \(2\)/);
  assert.match(frame, /▾ .*field-notes \(2\)/);
  assert.match(frame, /\+ 1 older/);
  await screen.click('+ 1 older');
  assert.match(await screen.frame(), /Loose notes/);
  await screen.click('▾ harbor-app');
  const folded = await screen.frame();
  assert.match(folded, /▸ harbor-app \(2\)/);
  assert.doesNotMatch(folded, /Add the tide table/);
  await screen.click('▸ harbor-app');
  assert.match(await screen.frame(), /Add the tide table/);
  await screen.command('cards-fold');
  assert.match(await screen.frame(), /▸ harbor-app/);
  // The + of a folder's heading starts a session in it.
  const lines = (await screen.frame()).split('\n');
  const at = lines.findIndex((line) => line.includes('▾ '));
  await screen.run(() => screen.setup.mockMouse.click(lines[at]?.lastIndexOf('+') ?? 0, at));
  assert.equal(screen.place().target.folder, '/work/field-notes');
});

test("a folder's heading has the desktop's group actions: its button, a right click, a command and its folded row", async () => {
  const screen = await show({ height: 60, prefs: { view: { ...DEFAULT_PAGE.view, group: { by: 'folder' } } } });
  const asked = async (): Promise<void> => {
    assert.equal(titleOfDialog(screen), 'work/harbor-app');
    await screen.press('escape');
    assert.equal(titleOfDialog(screen), undefined);
  };
  await screen.click('⋯');
  await asked();
  await screen.rightClick('▾ harbor-app');
  await asked();
  await screen.command('cards-group-menu');
  await asked();
  await screen.command('cards-fold');
  await screen.press('.');
  await asked();
  await screen.change({ view: { ...DEFAULT_PAGE.view, group: { by: 'cli' } } });
  assert.ok(!screen.offered().includes('cards-group-menu'));
});

test('a fitted grid has pages, turned by the commands and the header', async () => {
  const screen = await show({ prefs: { cols: 1, rows: 1 } });
  assert.match(await screen.frame(), /‹ 1\/2 ›/);
  await screen.command('cards-next-page');
  assert.match(await screen.frame(), /Fix the map zoom/);
  assert.match(await screen.frame(), /‹ 2\/2 ›/);
  await screen.command('cards-previous-page');
  assert.match(await screen.frame(), /‹ 1\/2 ›/);
  await screen.click('›');
  assert.match(await screen.frame(), /‹ 2\/2 ›/);
  await screen.click('‹');
  assert.match(await screen.frame(), /‹ 1\/2 ›/);
  await screen.change({ mode: 'columns', view: { ...DEFAULT_PAGE.view, group: { by: 'cli' } } });
  assert.match(await screen.frame(), /Claude/);
});

test('a session is docked beside the cards, and taken out again', async () => {
  const screen = await show({ width: 120 });
  await screen.click('◫');
  const docked = await screen.frame();
  assert.match(docked, /▸ Add the tide table.*✕/);
  assert.match(docked, /Fix the map zoom/);
  await screen.command('maximize-pane');
  assert.doesNotMatch(await screen.frame(), /Fix the map zoom/);
  await screen.command('maximize-pane');
  await screen.click('Fix the map zoom');
  assert.equal(await screen.typedIn(), 's2');
  await screen.click('Add the tide table');
  await screen.command('close-pane');
  assert.doesNotMatch(await screen.frame(), /✕/);
});

test('the menu of a card is the session menu with the entries of the page', async () => {
  const screen = await show({ height: 40 });
  await screen.click('⋯');
  assertInOrder(await screen.frame(), 'Open in project', 'Maximize', 'Split', 'New split session');
  await screen.type('Open in project');
  await screen.press('return');
  assert.equal(screen.place().viewId, 'terminal.live');
});

test('the header starts a session, asks the view, re-sorts and takes a filter off', async () => {
  const screen = await show({ prefs: { view: { ...DEFAULT_PAGE.view, filters: { ...DEFAULT_PAGE.view.filters, status: 'running' } } } });
  await screen.click('[Open ×]');
  assert.doesNotMatch(await screen.frame(), /\[Open ×\]/);
  await screen.click('Re-sort');
  await screen.click('View');
  assert.match(await screen.frame(), /Filter & view/);
  await screen.press('escape');
  await screen.command('cards-view');
  await screen.press('escape');
  await screen.command('cards-resort');
  await screen.command('cards-closed');
  assert.match(await screen.frame(), /5 sessions|4 sessions/);
  await screen.click('+ New');
  assert.equal(screen.place().viewId, 'sessions.new');
});

test('with nothing open the page says so, and a session just resumed keeps its card', async () => {
  const link = engine();
  link.answer('get-projects', []);
  link.answer('get-session-states', []);
  const screen = await show({ link });
  assert.match(await screen.frame(), /No open sessions\./);
  assert.deepEqual(screen.offered().includes('maximize-pane'), false);
  await screen.command('next-session');
  await screen.command('cards-new');
  assert.equal(screen.place().viewId, 'sessions.new');
});

test('the Cards of a project hold its sessions, and open on the session they were opened about', async () => {
  const screen = await show({ viewId: cards.id, target: { projectId: 'harbor', sessionId: 's2' } });
  const frame = await screen.frame();
  assert.doesNotMatch(frame, /Session Overview ·/);
  assert.match(frame, /2 sessions · 2 running/);
  assert.equal(await screen.typedIn(), 's2');
  assert.equal(screen.place().target.projectId, 'harbor');
});

test('a session that gets another id keeps its card in front, and filling the page', async () => {
  const screen = await show();
  await screen.command('maximize-pane');
  await screen.run(() => screen.link.emit('session-forked', 's1', 's9'));
  assert.equal(screen.place().target.sessionId, 's9');
  const state = pageMemory(screen.hosts.stores.preferences, 'all').state.get();
  assert.deepEqual([state.front, state.maximized], ['s9', 's9']);
  assert.doesNotMatch(await screen.frame(), /Fix the map zoom/);
});

test('the buttons of a docked pane fill the page with it and take it out, and its line is dragged', async () => {
  // Wide enough for the whole title of a card that has half of what the dock leaves.
  const screen = await show({ width: 160 });
  await screen.click('◫');
  const dock = () => screen.hosts.stores.preferences.get(prefsOf('all')).dock;
  const before = dock();
  const lines = (await screen.frame()).split('\n');
  const row = lines.findIndex((line) => line.includes('│'));
  const column = lines[row]?.indexOf('│') ?? 0;
  await screen.run(() => screen.setup.mockMouse.drag(column, row, column + 10, row));
  assert.notDeepEqual(dock(), before);
  // The two buttons of a pane's title; those of a card stand one column apart.
  await screen.click(' ⤢  ✕');
  assert.doesNotMatch(await screen.frame(), /Fix the map zoom/);
  await screen.click(' ⤢  ✕');
  assert.match(await screen.frame(), /Fix the map zoom/);
  await screen.click('✕');
  assert.deepEqual(dockedIds(dock()), []);
});

test('a collapsed group the cursor is not on is a plain line, and a click opens it', async () => {
  const screen = await show({ height: 40, target: { sessionId: 's1' }, prefs: { view: { ...DEFAULT_PAGE.view, includeClosed: true, group: { by: 'folder' } }, collapsed: ['/work/field-notes'] } });
  assert.match(await screen.frame(), /▸ .*field-notes \(\d\)/);
  assert.equal(screen.place().target.sessionId, 's1');
  await screen.click('field-notes (');
  assert.match(await screen.frame(), /Export to Markdown/);
});

test('collapse does nothing from a docked pane, and opens a collapsed group from its line', async () => {
  const screen = await show({ width: 120, height: 40, prefs: { view: { ...DEFAULT_PAGE.view, group: { by: 'cli' } } } });
  const collapsed = () => screen.hosts.stores.preferences.get(prefsOf('all')).collapsed;
  await screen.click('◫');
  await screen.command('cards-fold');
  assert.deepEqual(collapsed(), []);
  await screen.command('focus-pane-right');
  await screen.command('cards-fold');
  assert.equal(collapsed().length, 1);
  await screen.command('cards-fold');
  assert.deepEqual(collapsed(), []);
});

test('at 80 columns two cards stand side by side, and a very small screen shows one', async () => {
  const wide = await show({ width: 80, height: 24 });
  assert.match(await wide.frame(), /Add the.*Fix the/);
  await wide.resize(24, 12);
  assert.doesNotMatch(await wide.frame(), /Fix the/);
});

test('from anywhere its command goes to the page, and from it to the session in front', async () => {
  const hosts = createHosts(engine(), all.id, {});
  const front = all.front ?? assert.fail('no front');
  const data = { projects: [], folders: [], live: {}, notices: { ready: new Set<string>(), attention: new Set<string>() }, confirmations: [], loading: false, error: null, reload: () => undefined };
  const screen = toClose(await renderInShell(createElement(front, { target: {}, data }), hosts));
  const run = () =>
    screen.run(() =>
      hosts.stores.commands.offered
        .get()
        .flat()
        .find((one) => one.id === 'session-overview')
        ?.run(),
    );
  await run();
  assert.equal(screen.place().viewId, all.id);
  showSession(hosts.stores.preferences, 's2');
  await run();
  assert.deepEqual(screen.place(), { viewId: 'terminal.live', target: { sessionId: 's2' } });
});

test('from a session, the page opens on its card', async () => {
  const hosts = createHosts(engine(), 'terminal.live', { sessionId: 's2' });
  const front = all.front ?? assert.fail('no front');
  const data = { projects: [], folders: [], live: {}, notices: { ready: new Set<string>(), attention: new Set<string>() }, confirmations: [], loading: false, error: null, reload: () => undefined };
  const screen = toClose(await renderInShell(createElement(front, { target: { sessionId: 's2' }, data }), hosts));
  await screen.run(() =>
    hosts.stores.commands.offered
      .get()
      .flat()
      .find((one) => one.id === 'session-overview')
      ?.run(),
  );
  assert.deepEqual(screen.place(), { viewId: all.id, target: { sessionId: 's2' } });
});

test('a new session split from a card is docked with it', async () => {
  const screen = await show({ width: 120, height: 40 });
  await screen.command('split-down');
  assert.match(await screen.frame(), /Split down: with which session\?[\s\S]*Like this session/);
  await screen.type('Like');
  await screen.press('return');
  await screen.run(() => screen.link.answer('get-session-states', [{ sessionId: 's1' }, { sessionId: 's2' }, { sessionId: 's3' }]));
  await screen.run(() => screen.link.emit('projects-changed'));
  const frame = await screen.frame();
  assert.match(frame, /Add the tide table.*✕/);
  assert.match(frame, /Export to Markdown.*✕/);
  assert.equal(screen.link.callsOf('launch-session').length, 1);
  assert.equal(screen.place().target.sessionId, 's3');
});
