// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// @ts-check
'use strict';
// A project's Sessions tab (sessions-tab.js; later views/sessions-tab): Chat, Terminal or
// Cards per project, the bar under the tabs (#sessions-bar: the switch, Add to
// split, Sort / direction / "Filter & view" with its badge / Re-sort, the
// buttons of the session in focus moved in from #terminal-header, "Stop N
// running"), the Filter & view popover (the Overview's panel, closed by an outside
// press or Esc), and dragging a session into the split (dragstart, dragover with
// the drop hint, drop). Driven through the page's globals and DOM events
// (sessions-tab-page.js, which is r18a's Overview page with the tab on top), so
// the same scenarios run before and after the conversion
// (test/sessions-tab-golden.test.js).
// Goldens: testing/golden/r18b/__goldens__/sessions-tab-*.json.
//
// What a module has to keep (found by reading the legacy file):
// 1. ORDER AT LOAD. sessions-tab.js comes after the Overview family and
//    projects-view.js in index.html. At DOMContentLoaded (once; only when
//    window.api exists and neither PROJECT_WINDOW nor SESSION_WINDOW is set) it
//    builds the bar (buildSessionsBar: `#sessions-bar` inserted as the FIRST child
//    of #terminal-area, from the SESSIONS_BAR_HTML markup below) and registers on
//    `document`: mousedown + mouseup (capture), dragstart, dragenter / dragleave
//    (capture), dragleave, dragover (capture), drop (capture), dragend (capture),
//    in this order. Its bar-building reads SessionViewModel.sortChoices(true).
// 2. THE BAR'S MARKUP (attribute for attribute; the sort select's options come
//    from SessionViewModel): .ax-seg (role group, aria-label "Show the sessions
//    as") with two buttons [data-mode] Chat, Terminal and Cards, .ax-tools.ax-split-tools
//    with button.ax-btn.ax-add "+ Add to split", .ax-tools.ax-cards-tools with
//    select.session-filter-select.ax-sort, button.ax-icon-btn.ax-dir (aria-pressed),
//    button.ax-btn.ax-view (aria-haspopup dialog, aria-expanded) holding
//    span.ax-badge[hidden], button.ax-btn.ax-resort, then span.ax-spacer,
//    div.ax-session-tools (aria-label "The session in focus") and
//    button.ax-btn.ax-stop[hidden]. refreshSessionsBar sets: the class `ax-cards`
//    on the bar, `active` and aria-pressed on the switch's buttons, `disabled` on
//    .ax-add, the select's value (not while it has the focus), `active` and
//    aria-pressed on .ax-dir, the badge's text and `hidden`, and the stop button's
//    `hidden` and text ("Stop N running").
// 3. THE BUTTONS OF THE SESSION IN FOCUS. command-catalog-btn then
//    prompt-improver-btn are moved (not copied) into .ax-session-tools while the
//    bar shows a project (refreshSessionsBar), and put back into
//    #terminal-header-controls by syncSessionsBar when no project's page is around
//    its sessions: before the next of the two that is in the header, else before
//    #project-files-btn, else before #terminal-stop-btn, else last.
// 4. THE POPOVER: `div.ax-view-popover[role=dialog][aria-label="Filter and view"]`
//    appended to <body> holding `div.ovp-in-bar`, positioned with style top / left
//    / max-height from the anchor's rect and the window; the anchor gets
//    aria-expanded and `active`; the panel is drawn in it by showOverviewPanelIn
//    and given back by hideOverviewPanelIn. The outside-press and Esc listeners are
//    registered one timer tick later (setTimeout 0) and only if it is still open.
// 5. THE DROP HINT: `div#session-drop-hint` made on first use, appended to <body>,
//    shown with style left / top / width / height.
// 6. Page functions other scripts call by bare name: sessionsTabMode,
//    projectHasOpenSessions, showProjectCards, showProjectTerminal, leaveProjectCards,
//    syncSessionsBar, refreshSessionsBar, startSessionDrag, projectOpenSessions,
//    addToSplitCandidates, canDropSession, sessionsTabUnavailable.
const { loadSessionsTabPage } = require('./sessions-tab-page');
const { runPage, savedSort, legacyExists, GOLDENS, must, two } = require('./common');

/** Whether the legacy script is the one under test (phase A) or the module has replaced it (phase B). */
const legacySessionsTab = () => legacyExists('sessions-tab.js');

/** @type {Record<string, import('./types').Scenario>} */
const SCENARIOS = {};

const BAR = '#sessions-bar';
const ROWS = '#sidebar-content';

const run = (/** @type {import('./types').Golden} */ golden, /** @type {import('./types').SessionsTabPageOptions} */ opts, /** @type {import('./types').Body<import('./types').SessionsTabPage>} */ body) => runPage(golden, loadSessionsTabPage(golden, opts), body, BAR);

/** The same, with the drawer's rows (their `draggable`) as the HTML of each step. @param {import('./types').Golden} golden @param {import('./types').SessionsTabPageOptions} opts @param {import('./types').Body<import('./types').SessionsTabPage>} body */
const runRows = (golden, opts, body) => runPage(golden, loadSessionsTabPage(golden, opts), body, ROWS);

/** The bar's page-side state: the tab's mode, the page that is open, what the sidebar says. @param {import('./types').SessionsTabPage} p */
const tab = p => ({
  mode: p.w.sessionsTabMode('p1'),
  working: p.w.projectsUi.working,
  cardsOpen: p.w.isSessionOverviewOpen(),
  scope: p.w.overviewProjectScope(),
  popover: !!p.doc.querySelector('.ax-view-popover'),
});

/** The header's buttons and where they are. @param {import('./types').SessionsTabPage} p */
const buttons = (/** @type {import('./types').SessionsTabPage} */ p) => Object.fromEntries(['command-catalog-btn', 'prompt-improver-btn', 'project-files-btn', 'terminal-stop-btn'].map(id => {
  const el = p.doc.getElementById(id);
  return [id, el ? (must(el.parentNode).id || must(el.parentNode).className) : null];
}));
const headerOrder = (/** @type {import('./types').SessionsTabPage} */ p) => [...p.doc.querySelectorAll('#terminal-header-controls > *')].map(el => el.id || el.className);

const SEG = (/** @type {string} */ mode) => `#sessions-bar .ax-seg button[data-mode="${mode}"]`;

/** Project p1 in focus on a session of its own. @param {import('./types').SessionsTabPage} p @param {number} [i] */
function focusSession(p, i = 0) { p.w.activeSessionId = must(p.ids[i]); }

// ---- Load, windows, the tab's state ----

SCENARIOS['load'] = golden => run(golden, { sessions: 2, keepLoad: true }, async (p, add) => {
  const { w, doc } = p;
  add('the bar is built at load: the first child of #terminal-area, not shown yet (no project working)', { first: doc.getElementById('terminal-area').firstElementChild.id, tab: tab(p), headerOrder: headerOrder(p) });
  add('the globals the other scripts use', {
    types: ['sessionsTabMode', 'setSessionsTabMode', 'projectOpenSessions', 'projectHasOpenSessions', 'projectCardsOpen', 'showProjectCards', 'showProjectTerminal', 'showProjectChat',
      'leaveProjectCards', 'buildSessionsBar', 'sessionsBarProject', 'placeSessionsBarButtons', 'syncSessionsBar', 'refreshSessionsBar', 'sessionsViewChoicesOn',
      'addToSplitCandidates', 'showAddToSplitMenu', 'projectRunningSessions', 'stopProjectSessions', 'toggleSessionsViewPopover', 'closeSessionsViewPopover',
      'canDropSession', 'startSessionDrag', 'sessionDropHint', 'hideSessionDropHint', 'sessionDropAt', 'endSessionDrag', 'armSessionRowDrag', 'disarmSessionRowDrag',
      'onSessionRowDragStart', 'sessionsTabUnavailable']
      .map(name => `${name}: ${w.eval(`typeof ${name}`)}`),
  });
});

SCENARIOS['windows'] = async golden => {
  /** @type {object[]} */
  const steps = [];
  for (const kind of /** @type {Array<'project' | 'session'>} */ (['project', 'session'])) {
    const p = await loadSessionsTabPage(golden, { sessions: 3, window: kind, keepLoad: true });
    try {
      const { w, doc } = p;
      const add = (/** @type {string} */ name, /** @type {object} */ extra = {}) => steps.push({ step: `${kind} window: ${name}`, ...extra, ...p.snap('#terminal-area > :first-child') });
      add('loaded: no bar', { unavailable: w.sessionsTabUnavailable(), bar: !!doc.getElementById('sessions-bar') });
      w.buildSessionsBar();
      w.syncSessionsBar();
      w.refreshSessionsBar();
      add('buildSessionsBar, syncSessionsBar, refreshSessionsBar do nothing', { bar: !!doc.getElementById('sessions-bar') });
      w.projectsUi.working = true;
      w.showProjectCards(two(p.projects())[0]);
      add('showProjectCards does nothing', { cardsOpen: w.isSessionOverviewOpen(), mode: w.sessionsTabMode('p1') });
      const row = p.drawerRows([must(p.ids[0])])(must(p.ids[0]));
      row.dispatchEvent(new w.MouseEvent('mousedown', { bubbles: true, cancelable: true, button: 0 }));
      add('no row is armed for a drag', { draggable: row.draggable });
      add('mode and open sessions are still answered', { mode: w.sessionsTabMode('p1'), open: w.projectOpenSessions(two(p.projects())[0]).map(s => p.short(s.sessionId)), has: w.projectHasOpenSessions(two(p.projects())[0]) });
    } finally {
      p.env.close();
    }
  }
  return { steps };
};

SCENARIOS['mode'] = golden => run(golden, { sessions: 2 }, async (p, add) => {
  const { w } = p;
  const [p1, p2] = two(p.projects());
  const modes = () => ({ p1: w.sessionsTabMode(p1), p2: w.sessionsTabMode(p2), byId: w.sessionsTabMode('p2'), none: w.sessionsTabMode(null), unknown: w.sessionsTabMode('nope') });
  add('Terminal by default, for a project, an id, nothing or an unknown id', { modes: modes() });
  w.setSessionsTabMode(p1, 'cards');
  add('Cards for p1 (a project object)', { modes: modes() });
  w.setSessionsTabMode('p2', 'cards');
  add('Cards for p2 (an id)', { modes: modes() });
  w.setSessionsTabMode(p1, 'mosaic');
  w.setSessionsTabMode(null, 'cards');
  w.setSessionsTabMode('', 'cards');
  add('an unknown mode and no project are ignored', { modes: modes() });
  w.setSessionsTabMode('p1', 'terminal');
  add('back to Terminal', { modes: modes() });
  add('which project a bar is for', { barProject: w.sessionsBarProject(), working: w.projectsUi.working });
});

SCENARIOS['open-sessions'] = golden => run(golden, { sessions: 8, state: (/** @type {number} */ i) => (i === 2 ? 'stopped' : 'running') }, async (p, add) => {
  const { w, ids } = p;
  const [p1, p2] = two(p.projects());
  const list = (/** @type {import('./types').PageProject | null} */ project) => w.projectOpenSessions(project).map(s => p.short(s.sessionId));
  add('p1 has S1, S5, S7 open (S3 stopped); p2 has S2, S6', { p1: list(p1), p2: list(p2), has1: w.projectHasOpenSessions(p1), has2: w.projectHasOpenSessions(p2) });
  Reflect.set(must(w.sessionMap.get(must(ids[4]))), 'archived', 1);
  add('an archived session is not open for the tab', { p1: list(p1) });
  must(w.openSessions.get(must(ids[0]))).closed = true;
  must(w.openSessions.get(must(ids[6]))).closed = true;
  add('closed entries are skipped: none left', { p1: list(p1), has1: w.projectHasOpenSessions(p1) });
  w.sessionMap.delete(must(ids[1]));
  add('a session the app forgot is still answered from its entry', { p2: list(p2) });
  add('no project', { none: list(null), hasNone: w.projectHasOpenSessions(null) });
  w.openSessions.clear();
  add('no terminal at all', { p1: list(p1), p2: list(p2) });
});

// ---- The bar: Chat, Terminal, Cards, counts ----

SCENARIOS['empty-project'] = golden => run(golden, { sessions: 0 }, async (p, add) => {
  const { w, doc, env } = p;
  const [p1] = two(p.projects());
  w.enterWorking(p1, null);
  add('a project with no session: Split, Add to split disabled, no Stop', { tab: tab(p), has: w.projectHasOpenSessions(p1) });
  w.showProjectTerminal(p1);
  add('Terminal with nothing to show: the project\'s Overview tab', { tab: tab(p) });
  doc.querySelector(SEG('cards')).click();
  await env.settle();
  add('Cards: the Overview of a project with no session', { tab: tab(p) });
  doc.querySelector('.ax-resort').click();
  await env.settle();
  add('Re-sort with no card', { tab: tab(p) });
  w.leaveProjectCards('p1', null);
  add('leaving the Cards with no session: Terminal, which has nothing to show', { tab: tab(p) });
});

SCENARIOS['bar-split'] = golden => run(golden, {}, async (p, add) => {
  const { w, ids } = p;
  const [p1] = two(p.projects());
  add('built, no project working: the markup, the buttons in the header', { tab: tab(p), buttons: buttons(p) });
  focusSession(p, 0);
  w.enterWorking(p1, null);
  add('a project working, Split: Add to split is enabled (the project has other open sessions), the header\'s buttons are in the bar', { tab: tab(p), buttons: buttons(p), headerOrder: headerOrder(p) });
  w.activeSessionId = must(ids[1]);
  w.refreshSessionsBar();
  add('the session in focus is another project\'s: nothing to add', { tab: tab(p) });
  p.config.running = [must(ids[0]), must(ids[2])];
  focusSession(p, 0);
  w.refreshSessionsBar();
  add('two running sessions: "Stop 2 running"', { tab: tab(p) });
  p.config.running = [must(ids[0]), must(ids[2]), must(ids[4]), must(ids[6])];
  w.refreshSessionsBar();
  add('four running', { tab: tab(p) });
  p.config.running = [];
  w.refreshSessionsBar();
  add('none running: the button is hidden (its text follows)', { tab: tab(p) });
  w.projectsUi.working = false;
  w.syncSessionsBar();
  add('the project\'s page left: the header\'s buttons are back, in their order', { tab: tab(p), buttons: buttons(p), headerOrder: headerOrder(p) });
  w.refreshSessionsBar();
  add('refreshSessionsBar with no project working does nothing', { tab: tab(p), buttons: buttons(p) });
});

SCENARIOS['bar-cards'] = golden => run(golden, {}, async (p, add) => {
  const { w, doc, env } = p;
  const [p1] = two(p.projects());
  w.showProjectCards(p1);
  await env.settle();
  add('Cards: hideAllViewers, the project\'s page, the Overview of the project, the bar for Cards', { tab: tab(p), mode: w.sessionsTabMode('p1') });
  const prefs = (/** @type {import('../r18a/types').OverviewSavedPrefs} */ patch) => { w.setOverviewPrefs(patch); w.refreshSessionsBar(); };
  prefs({ sort: { by: 'name', dir: 'asc' } });
  add('sort by name, ascending: the select and the direction button follow', { tab: tab(p) });
  prefs({ filters: { status: 'running' } });
  add('one filter: the badge says 1', { tab: tab(p) });
  prefs({ filters: { pinned: 'pinned', clis: ['claude'], period: 'day' }, includeClosed: true });
  add('status, pinned, a CLI, a period and Include closed: 5', { tab: tab(p) });
  w.setOverviewSearch({ query: 'sess', ids: new w.Set([must(p.ids[0])]) });
  await env.settle();
  w.refreshSessionsBar();
  add('and a search: 6', { tab: tab(p) });
  const select = doc.querySelector('.ax-sort');
  select.focus();
  prefs({ sort: { by: 'status' } });
  add('the sort select has the focus: its value is left alone', { tab: tab(p), focused: doc.activeElement === select });
  select.blur();
  w.refreshSessionsBar();
  add('without the focus it follows', { tab: tab(p) });
  prefs({ filters: { status: 'all', pinned: 'all', clis: [], period: 'any' }, includeClosed: false });
  w.setOverviewSearch(null);
  await env.settle();
  w.refreshSessionsBar();
  add('everything cleared: the badge is hidden', { tab: tab(p) });
});

SCENARIOS['badge-count'] = golden => run(golden, { sessions: 1 }, async (p, add) => {
  const { w } = p;
  const base = { filters: { status: 'all', pinned: 'all', clis: [], period: 'any', place: null }, includeClosed: false };
  add('sessionsViewChoicesOn', {
    none: w.sessionsViewChoicesOn(base),
    status: w.sessionsViewChoicesOn({ ...base, filters: { ...base.filters, status: 'running' } }),
    pinned: w.sessionsViewChoicesOn({ ...base, filters: { ...base.filters, pinned: 'pinned' } }),
    clis: w.sessionsViewChoicesOn({ ...base, filters: { ...base.filters, clis: ['codex', 'claude'] } }),
    period: w.sessionsViewChoicesOn({ ...base, filters: { ...base.filters, period: 'day' } }),
    place: w.sessionsViewChoicesOn({ ...base, filters: { ...base.filters, place: { kind: 'folder', path: '/demo/alpha' } } }),
    closed: w.sessionsViewChoicesOn({ ...base, includeClosed: true }),
    all: w.sessionsViewChoicesOn({ includeClosed: true, filters: { status: 'busy', pinned: 'pinned', clis: ['codex'], period: 'week', place: { kind: 'project', id: 'p1' } } }),
  });
});

// ---- Switching ----

SCENARIOS['switch-cards-split'] = golden => run(golden, {}, async (p, add) => {
  const { w, doc, env, ids } = p;
  const [p1] = two(p.projects());
  focusSession(p, 0);
  w.enterWorking(p1, null);
  p.snap();
  doc.querySelector(SEG('cards')).click();
  await env.settle();
  add('Cards clicked: hideAllViewers, the page around, the Overview of p1', { tab: tab(p) });
  doc.querySelector(SEG('cards')).click();
  await env.settle();
  add('Cards clicked again: nothing more happens', { tab: tab(p) });
  p.config.remembered = must(ids[4]);
  doc.querySelector(SEG('terminal')).click();
  await env.settle();
  add('Terminal clicked: the Cards close for a session, the session the tab remembers is shown', { tab: tab(p) });
  doc.querySelector('#sessions-bar .ax-seg').dispatchEvent(new w.MouseEvent('click', { bubbles: true, cancelable: true }));
  add('a click on the switch itself, not a button: nothing', { tab: tab(p) });
  w.projectsUi.working = false;
  w.syncSessionsBar();
  doc.querySelector(SEG('cards')).click();
  add('no project working: the switch does nothing', { tab: tab(p) });
});

SCENARIOS['switch-chat'] = golden => run(golden, {}, async (p, add) => {
  const { w, doc, env, ids } = p;
  const [p1] = two(p.projects());
  // #chat-view is the app shell's (Containers.tsx): this page has none of its own, so it is made here.
  const area = doc.getElementById('terminal-area');
  const chatView = doc.createElement('div');
  chatView.id = 'chat-view';
  area.appendChild(chatView);
  // The chat host (views/chat/chat-host) is stood in for by one that records what it is told.
  /** @type {string[]} */
  const host = [];
  w.chatHostSource.load = async () => ({
    mountChatHost: el => {
      host.push(`mounted on #${el.id}`);
      return { setSession: id => { host.push(`setSession ${id ? p.short(id) : 'null'}`); }, dispose: () => { host.push('disposed'); } };
    },
  });
  const view = () => ({ ...tab(p), host: host.splice(0), chatShown: area.classList.contains('sessions-chat'), barClass: doc.querySelector(BAR).className, focus: p.short(w.activeSessionId) });
  const chatButton = () => { const b = doc.querySelector(SEG('chat')); return { disabled: b.hasAttribute('disabled'), title: b.title }; };
  focusSession(p, 0);
  w.enterWorking(p1, null);
  add('Terminal by default: the terminals show, Chat is offered for a session with an agent', { view: view(), chat: chatButton() });
  doc.querySelector(SEG('chat')).click();
  await env.settle();
  add('Chat clicked: the tab is Chat, #terminal-area hides the terminals for #chat-view, the bar has no tools', { view: view(), chat: chatButton() });
  w.activeSessionId = must(ids[2]);
  w.refreshSessionsBar();
  add('another session of the project in focus: still Chat, now of that session', { view: view() });
  must(w.sessionMap.get(must(ids[2]))).type = 'terminal';
  w.refreshSessionsBar();
  add('a plain terminal session in focus has no chat: the terminal shows, Chat is disabled with its reason, the mode is remembered', { view: view(), chat: chatButton() });
  w.activeSessionId = must(ids[4]);
  w.refreshSessionsBar();
  add('a session with an agent in focus again: the chat is back', { view: view(), chat: chatButton() });
  doc.querySelector(SEG('terminal')).click();
  await env.settle();
  add('Terminal clicked: the terminals show again, through showSession', { view: view() });
  doc.querySelector(SEG('chat')).click();
  doc.querySelector(SEG('cards')).click();
  await env.settle();
  add('Cards from Chat: the chat gives way to the cards, Chat stays offered (a session of the project has an agent)', { view: view(), chat: chatButton() });
  doc.querySelector(SEG('chat')).click();
  await env.settle();
  add('Chat from the Cards: the cards close, the chat of a session with an agent shows', { view: view() });
  w.enterWorking(p1, { sessionId: must(ids[0]), projectId: 'p1' });
  add('a session shown while in Chat keeps the Chat (enterWorking does not reset the tab to Terminal)', { view: view() });
  w.projectsUi.working = false;
  w.syncSessionsBar();
  add('the project\'s page left: #terminal-area is not the chat\'s any more', { view: view() });
  w.projectsUi.working = true;
  for (const id of [must(ids[0]), must(ids[2]), must(ids[4]), must(ids[6])]) must(w.sessionMap.get(id)).type = 'terminal';
  w.showProjectChat(p1);
  add('only plain terminal sessions are open: no chat to show, the project\'s Overview tab, the mode is Terminal', { view: view() });
});

SCENARIOS['show-split'] = golden => run(golden, {}, async (p, add) => {
  const { w, ids } = p;
  const [p1] = two(p.projects());
  w.activeSessionId = must(ids[2]);
  w.showProjectTerminal(p1);
  add('no remembered session: the one in focus (an open session of the project)', { tab: tab(p) });
  p.config.remembered = must(ids[4]);
  w.showProjectTerminal(p1);
  add('the remembered session wins', { tab: tab(p) });
  w.showProjectTerminal(p1, must(ids[6]));
  add('a session asked for wins over both', { tab: tab(p) });
  w.showProjectTerminal(p1, must(ids[1]));
  add('a session asked for that is another project\'s: not taken', { tab: tab(p) });
  p.config.remembered = must(ids[1]);
  w.activeSessionId = must(ids[3]);
  w.showProjectTerminal(p1);
  add('remembered and in focus not of this project: the first open one', { tab: tab(p) });
  w.setSessionsTabMode(p1, 'cards');
  w.showProjectTerminal(p1);
  add('the mode is Terminal from now on', { tab: tab(p) });
  for (const id of [must(ids[0]), must(ids[2]), must(ids[4]), must(ids[6])]) w.__setState(id, 'stopped');
  w.showProjectTerminal(p1);
  add('no open session: the project\'s Overview tab', { tab: tab(p) });
  w.showProjectTerminal(null);
  add('no project', { tab: tab(p) });
});

SCENARIOS['show-cards'] = golden => run(golden, {}, async (p, add) => {
  const { w, env, ids } = p;
  const [p1, p2] = two(p.projects());
  w.showProjectCards(p1);
  await env.settle();
  add('Cards for p1', { tab: tab(p) });
  w.projectsUi.working = false;
  w.showProjectCards(p1);
  await env.settle();
  add('the Cards are open, the page around them gone (another sidebar tab took it): it comes back, nothing is opened again', { tab: tab(p) });
  w.showProjectCards(p2);
  await env.settle();
  add('Cards for another project: its own Overview', { tab: tab(p), mode2: w.sessionsTabMode('p2') });
  w.showProjectCards(null);
  w.showProjectCards(undefined);
  add('no project: nothing');
  w.closeSessionOverview('page');
  add('the Overview closed by another page: the mode stays Cards', { tab: tab(p), mode: w.sessionsTabMode('p1'), ids: ids.length });
});

SCENARIOS['leave-cards'] = golden => run(golden, {}, async (p, add) => {
  const { w, env, ids } = p;
  const [p1] = two(p.projects());
  const open = async () => { w.showProjectCards(p1); await env.settle(); p.snap(); };
  await open();
  w.leaveProjectCards('p1', must(ids[2]));
  add('Show in Split of a session of the project: the Cards close, the tab is Terminal, the session shows', { tab: tab(p) });
  await open();
  w.leaveProjectCards('p1', must(ids[1]));
  add('a session of another project: the Cards close and it shows in its own page; this project keeps its Cards for later', { tab: tab(p), mode: w.sessionsTabMode('p1') });
  await open();
  w.leaveProjectCards('p1', null);
  add('no session: the project\'s Terminal', { tab: tab(p) });
  await open();
  w.leaveProjectCards('p1', 'unknown-session');
  add('a session nobody knows: shown as asked', { tab: tab(p) });
  await open();
  w.leaveProjectCards('nobody', null);
  add('a project the tree does not have', { tab: tab(p) });
});

// ---- Add to split ----

SCENARIOS['add-to-split'] = golden => run(golden, {}, async (p, add) => {
  const { w, doc, ids } = p;
  const [p1] = two(p.projects());
  const titles = () => w.lastMenu.map(i => i.label);
  focusSession(p, 0);
  w.enterWorking(p1, null);
  p.snap();
  doc.querySelector('.ax-add').click();
  add('+ Add to split: the project\'s other open sessions, under the button', { titles: titles(), candidates: w.addToSplitCandidates(p1).map(s => p.short(s.sessionId)) });
  must(w.lastMenu[0]).onClick();
  add('the first one: placed beside the session in focus (placeTileSplit) and shown', { layouts: p.layouts() });
  focusSession(p, 0);
  w.tileState.tree = { split: 'row', ratio: 0.5, a: { session: must(ids[0]) }, b: { session: must(ids[2]) } };
  w.refreshSessionsBar();
  add('S1 and S3 on screen in a layout: they are not offered again', { candidates: w.addToSplitCandidates(p1).map(s => p.short(s.sessionId)) });
  w.tileState.tree = { split: 'row', ratio: 0.5, a: { session: must(ids[1]) }, b: { session: must(ids[2]) } };
  w.refreshSessionsBar();
  add('a layout that does not hold the session in focus is not the one on screen', { candidates: w.addToSplitCandidates(p1).map(s => p.short(s.sessionId)) });
  w.tileState.tree = null;
  must(w.openSessions.get(must(ids[2]))).shadow = {};
  w.refreshSessionsBar();
  add('a session in a window of its own is not offered', { candidates: w.addToSplitCandidates(p1).map(s => p.short(s.sessionId)) });
  for (const id of [must(ids[4]), must(ids[6])]) w.__setState(id, 'stopped');
  w.refreshSessionsBar();
  add('nothing left: the button is disabled', { candidates: w.addToSplitCandidates(p1).length });
  Reflect.set(w, 'lastMenu', null);
  w.showAddToSplitMenu(doc.querySelector('.ax-add'));
  add('the menu with nothing to offer does not open', { menu: w.lastMenu });
  w.activeSessionId = null;
  w.refreshSessionsBar();
  add('no session in focus', { candidates: w.addToSplitCandidates(p1).length });
  w.showProjectCards(p1);
  w.refreshSessionsBar();
  add('Cards on screen: no candidates', { candidates: w.addToSplitCandidates(p1).length });
});

// ---- Stop N running ----

SCENARIOS['stop-running'] = golden => run(golden, {}, async (p, add) => {
  const { w, doc, env, ids } = p;
  const [p1] = two(p.projects());
  focusSession(p, 0);
  w.enterWorking(p1, null);
  p.snap();
  doc.querySelector('.ax-stop').click();
  await env.settle();
  add('no running session: the button is hidden and does nothing');
  p.config.running = [must(ids[0]), must(ids[2]), must(ids[4])];
  p.config.busy = [must(ids[2])];
  w.refreshSessionsBar();
  doc.querySelector('.ax-stop').click();
  await env.settle();
  add('Stop 3 running: confirmed (the busy one marked), stopped, the sidebar and the bar refreshed', { tab: tab(p) });
  p.config.confirm = false;
  doc.querySelector('.ax-stop').click();
  await env.settle();
  add('not confirmed: nothing is stopped');
  p.config.confirm = true;
  p.config.running = [];
  await w.stopProjectSessions(p1);
  add('stopProjectSessions with none running (the button was hidden)');
  p.config.running = [must(ids[0])];
  w.projectsUi.working = false;
  w.syncSessionsBar();
  p.snap();
  doc.querySelector('.ax-stop').click();
  await env.settle();
  add('no project working: the button asks nobody (stopProjectSessions(null))');
});

// ---- Sort, direction, Re-sort ----

SCENARIOS['cards-controls'] = golden => run(golden, {}, async (p, add) => {
  const { w, doc, env } = p;
  const [p1] = two(p.projects());
  w.showProjectCards(p1);
  await env.settle();
  p.snap();
  const select = doc.querySelector('.ax-sort');
  add('the sort choices of the bar (a project\'s: "Folder or project" is its folder alone)', { options: [...select.querySelectorAll('option')].map(o => `${o.value}: ${o.textContent}`) });
  select.value = 'name';
  select.dispatchEvent(new w.Event('change', { bubbles: true }));
  await env.settle();
  add('a sort chosen: the project\'s prefs (overview.prefs.project.v1)', { prefs: p.env.localStorage.getItem('overview.prefs.project.v1') });
  doc.querySelector('.ax-dir').click();
  await env.settle();
  add('the direction button reverses it (ascending)', { prefs: savedSort(p.env.localStorage) });
  doc.querySelector('.ax-dir').click();
  await env.settle();
  add('and back (descending)', { prefs: savedSort(p.env.localStorage) });
  doc.querySelector('.ax-resort').click();
  await env.settle();
  add('Re-sort: the Overview is drawn again with a new order');
});

SCENARIOS['cards-controls-saved'] = golden => run(golden, {
  localStorage: { 'overview.prefs.project.v1': JSON.stringify({ sort: { by: 'priority', dir: 'asc' }, filters: { status: 'running' } }) },
}, async (p, add) => {
  const { w, env } = p;
  const [p1] = two(p.projects());
  w.showProjectCards(p1);
  await env.settle();
  add('the project\'s saved prefs on the bar: sort, direction ascending, one filter', { tab: tab(p) });
});

// ---- Filter & view popover ----

SCENARIOS['view-popover'] = golden => run(golden, {}, async (p, add) => {
  const { w, doc, env } = p;
  const [p1] = two(p.projects());
  w.showProjectCards(p1);
  await env.settle();
  p.snap();
  const view = doc.querySelector('.ax-view');
  const pop = () => doc.querySelector('.ax-view-popover');
  view.click();
  add('Filter & view opens the Overview\'s panel in a popover under the button', { open: !!pop(), popoverHtml: pop() ? p.htmlOf('.ax-view-popover') : null, style: pop() && pop().getAttribute('style') });
  view.click();
  add('the button again closes it (the panel is given back)', { open: !!pop(), expanded: view.getAttribute('aria-expanded'), active: view.classList.contains('active') });
  view.click();
  await env.tick(1);
  const inside = pop().querySelector('.ovp-in-bar');
  inside.dispatchEvent(new w.MouseEvent('mousedown', { bubbles: true, cancelable: true }));
  add('a press inside it: stays open', { open: !!pop() });
  view.dispatchEvent(new w.MouseEvent('mousedown', { bubbles: true, cancelable: true }));
  add('a press on its button: stays open (the click toggles it)', { open: !!pop() });
  const menu = doc.createElement('div');
  menu.className = 'context-menu';
  doc.body.appendChild(menu);
  menu.dispatchEvent(new w.MouseEvent('mousedown', { bubbles: true, cancelable: true }));
  add('a press on a menu the panel opened: stays open', { open: !!pop() });
  menu.remove();
  doc.getElementById('elsewhere').dispatchEvent(new w.MouseEvent('mousedown', { bubbles: true, cancelable: true }));
  add('a press outside: closed', { open: !!pop(), expanded: view.getAttribute('aria-expanded') });
  view.click();
  await env.tick(1);
  const key = new w.KeyboardEvent('keydown', { key: 'a', bubbles: true, cancelable: true });
  doc.body.dispatchEvent(key);
  add('another key: stays open', { open: !!pop() });
  const esc = new w.KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true });
  let reached = false;
  doc.body.addEventListener('keydown', () => { reached = true; });
  doc.body.dispatchEvent(esc);
  add('Esc: closed, the key does not go on (stopPropagation), the button has the focus', { open: !!pop(), reached, focus: doc.activeElement === view });
  doc.body.dispatchEvent(new w.KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }));
  add('Esc with nothing open: left alone');
});

SCENARIOS['view-popover-timing'] = golden => run(golden, {}, async (p, add) => {
  const { w, doc, env } = p;
  const [p1] = two(p.projects());
  w.showProjectCards(p1);
  await env.settle();
  p.snap();
  const view = doc.querySelector('.ax-view');
  const pop = () => doc.querySelector('.ax-view-popover');
  view.click();
  doc.getElementById('elsewhere').dispatchEvent(new w.MouseEvent('mousedown', { bubbles: true, cancelable: true }));
  add('a press in the same tick as the click: the listeners are not on yet, it stays open', { open: !!pop() });
  await env.tick(1);
  view.click();
  view.click();
  view.click();
  await env.tick(1);
  doc.getElementById('elsewhere').dispatchEvent(new w.MouseEvent('mousedown', { bubbles: true, cancelable: true }));
  add('opened, closed and opened again in one tick: the timers of the first two find another popover and do nothing; the third one\'s listens', { open: !!pop() });
  view.click();
  await env.tick(1);
  w.projectsUi.working = false;
  w.syncSessionsBar();
  add('the project\'s page left: the popover closes with the bar', { open: !!pop(), expanded: view.getAttribute('aria-expanded') });
  w.projectsUi.working = true;
  w.syncSessionsBar();
  view.click();
  await env.tick(1);
  w.closeSessionOverview('page');
  w.setSessionsTabMode(p1, 'terminal');
  w.refreshSessionsBar();
  add('switched to Terminal: the popover closes', { open: !!pop(), tab: tab(p) });
  Reflect.set(w, 'showOverviewPanelIn', undefined);
  doc.querySelector('.ax-view').click();
  add('no showOverviewPanelIn: nothing opens', { open: !!pop() });
});

// ---- The header's buttons in the bar and back ----

SCENARIOS['buttons-in-bar'] = golden => run(golden, {}, async (p, add) => {
  const { w, doc } = p;
  const [p1] = two(p.projects());
  w.enterWorking(p1, null);
  add('both in the bar, in order', { buttons: buttons(p), tools: [...doc.querySelectorAll('.ax-session-tools > *')].map(el => el.id) });
  w.projectsUi.working = false;
  w.syncSessionsBar();
  add('back in the header: command catalog, improve prompt, files, stop', { headerOrder: headerOrder(p), buttons: buttons(p) });
  // One of them back first, then the other.
  w.projectsUi.working = true;
  w.syncSessionsBar();
  doc.getElementById('terminal-header-controls').insertBefore(doc.getElementById('prompt-improver-btn'), doc.getElementById('project-files-btn'));
  w.placeSessionsBarButtons(false);
  add('placeSessionsBarButtons(false): the catalog goes before the improver that is already there', { headerOrder: headerOrder(p) });
  doc.getElementById('project-files-btn').remove();
  doc.getElementById('prompt-improver-btn').remove();
  doc.getElementById('command-catalog-btn').remove();
  w.placeSessionsBarButtons(true);
  w.placeSessionsBarButtons(false);
  add('no buttons at all: nothing to place');
  const catalog = doc.createElement('button');
  catalog.id = 'command-catalog-btn';
  doc.getElementById('terminal-header-controls').insertBefore(catalog, doc.getElementById('terminal-stop-btn'));
  w.projectsUi.working = true;
  w.refreshSessionsBar();
  add('a button made after the bar showed (the catalog\'s) comes in at the next refresh', { tools: [...doc.querySelectorAll('.ax-session-tools > *')].map(el => el.id) });
  w.projectsUi.working = false;
  w.syncSessionsBar();
  add('and goes back before the stop button (no files button)', { headerOrder: headerOrder(p) });
  w.refreshSessionsBar();
  w.placeSessionsBarButtons(false);
  add('placing twice changes nothing', { headerOrder: headerOrder(p) });
});

SCENARIOS['buttons-no-header'] = golden => run(golden, { headerButtons: false }, async (p, add) => {
  const { w, doc } = p;
  const [p1] = two(p.projects());
  w.enterWorking(p1, null);
  add('a page without the two buttons: the bar\'s slot stays empty', { tools: doc.querySelectorAll('.ax-session-tools > *').length, headerOrder: headerOrder(p) });
  doc.getElementById('terminal-header-controls').remove();
  w.projectsUi.working = false;
  w.syncSessionsBar();
  add('no #terminal-header-controls: nothing is moved', { tools: doc.querySelectorAll('.ax-session-tools > *').length });
});

// ---- Dragging a session into the split ----

/** A DataTransfer stand-in. */
const dataTransfer = () => ({
  /** @type {Record<string, string>} */ data: {},
  /** @type {string[]} */ types: [],
  effectAllowed: '',
  dropEffect: '',
  setData(/** @type {string} */ type, /** @type {string} */ value) { this.data[type] = value; if (!this.types.includes(type)) this.types.push(type); },
  getData(/** @type {string} */ type) { return this.data[type] || ''; },
});

/** A drag or mouse event of `type` on `target`. @param {import('./types').SessionsTabPage} p */
function fire(p, /** @type {Element} */ target, /** @type {string} */ type, /** @type {{ dt?: object, x?: number, y?: number, related?: Element | null, button?: number }} */ options = {}) {
  const { dt, x = 0, y = 0, related = null, button = 0 } = options;
  const event = new p.w.MouseEvent(type, { bubbles: true, cancelable: true, clientX: x, clientY: y, relatedTarget: related, button });
  if (dt) Object.defineProperty(event, 'dataTransfer', { value: dt });
  target.dispatchEvent(event);
  return event;
}

/** The session shown alone in the terminal area, as the drop target. @param {import('./types').SessionsTabPage} p @param {number} i */
function showAlone(p, i) {
  p.w.activeSessionId = must(p.ids[i]);
  const entry = must(p.w.openSessions.get(must(p.ids[i])));
  entry.element.classList.add('visible');
  return entry.element;
}

SCENARIOS['row-arming'] = golden => runRows(golden, {}, async (p, add) => {
  const { w, env, ids } = p;
  Reflect.set(must(w.sessionMap.get(must(ids[3]))), 'archived', 0);
  const row = p.drawerRows([must(ids[0]), must(ids[1]), must(ids[2]), must(ids[3])], [must(ids[3])]);
  must(w.openSessions.get(must(ids[2]))).closed = true;
  must(w.openSessions.get(must(ids[1]))).shadow = {};
  const state = () => ({ draggable: [must(ids[0]), must(ids[1]), must(ids[2]), must(ids[3])].map(id => `${p.short(id)}: ${row(id).draggable}`) });
  add('rows: S4 is a Pinned row (draggable anyway)', state());
  fire(p, row(must(ids[0])), 'mousedown');
  add('a press on an open session\'s row arms it', state());
  fire(p, row(must(ids[0])), 'mouseup');
  add('mouseup puts it back', state());
  fire(p, row(must(ids[0])).querySelector('button'), 'mousedown');
  add('a press on a button in the row: not armed', state());
  fire(p, row(must(ids[0])), 'mousedown', { button: 2 });
  add('a right press: not armed', state());
  fire(p, row(must(ids[2])), 'mousedown');
  fire(p, row(must(ids[1])), 'mousedown');
  add('a closed session\'s row and one in a window of its own: not armed', state());
  fire(p, row(must(ids[3])), 'mousedown');
  fire(p, row(must(ids[3])), 'mouseup');
  add('a Pinned row stays draggable after the press', state());
  fire(p, env.document.body, 'mousedown');
  add('a press elsewhere: nothing');
  fire(p, row(must(ids[0])), 'mousedown');
  fire(p, row(must(ids[0])), 'mousedown');
  fire(p, row(must(ids[0])), 'mouseup');
  add('pressed twice, released once', state());
});

SCENARIOS['drag-into-split'] = golden => runRows(golden, {}, async (p, add) => {
  const { doc, env, ids } = p;
  const row = p.drawerRows([must(ids[0]), must(ids[2]), must(ids[1])]);
  const target = showAlone(p, 0);
  const dt = dataTransfer();
  const hint = () => { const el = doc.getElementById('session-drop-hint'); return el ? { hidden: el.hidden, style: el.getAttribute('style') } : null; };
  const reached = /** @type {string[]} */ ([]);
  for (const type of ['dragenter', 'dragleave', 'dragover', 'drop']) target.addEventListener(type, () => reached.push(type));
  fire(p, row(must(ids[2])), 'mousedown');
  fire(p, row(must(ids[2])), 'dragstart', { dt });
  add('dragstart on S3\'s row: its id and title in the data, a move', { data: dt.data, types: dt.types, effect: dt.effectAllowed, hint: hint() });
  const enter = fire(p, target, 'dragenter', { dt, x: 120, y: 200 });
  add('dragenter over the terminals stops there: a terminal would mark itself as a file drop', { reached: reached.splice(0), prevented: enter.defaultPrevented });
  const over = fire(p, target, 'dragover', { dt, x: 120, y: 200 });
  add('dragover on the left of the session shown alone: the left half is lit', { reached: reached.splice(0), prevented: over.defaultPrevented, effect: dt.dropEffect, hint: hint() });
  fire(p, target, 'dragover', { dt, x: 480, y: 200 });
  add('on the right: the right half', { hint: hint() });
  fire(p, target, 'dragover', { dt, x: 300, y: 60 });
  add('near the top: the upper half', { hint: hint() });
  fire(p, target, 'dragover', { dt, x: 300, y: 340 });
  add('near the bottom: the lower half', { hint: hint() });
  fire(p, target, 'dragover', { dt, x: 900, y: 900 });
  add('outside the pane: no half is lit', { hint: hint() });
  fire(p, target, 'dragover', { dt, x: 120, y: 200 });
  fire(p, doc.getElementById('elsewhere'), 'dragover', { dt, x: 120, y: 200 });
  add('over something that is not the terminals: the hint is hidden', { hint: hint() });
  fire(p, target, 'dragover', { dt, x: 120, y: 200 });
  fire(p, target, 'dragleave', { dt, related: doc.body });
  add('dragleave over the terminals stops there too', { reached: reached.splice(0), hint: hint() });
  fire(p, doc.body, 'dragleave', { dt, related: null });
  add('the pointer leaves the window: no half is lit', { hint: hint() });
  fire(p, target, 'dragover', { dt, x: 120, y: 200 });
  fire(p, doc.body, 'dragleave', { dt, related: target });
  add('dragleave to another element: the hint stays', { hint: hint() });
  fire(p, target, 'dragover', { dt, x: 120, y: 200 });
  const drop = fire(p, target, 'drop', { dt, x: 120, y: 200 });
  await env.settle();
  add('drop on the left: the session is placed beside S1 (placeTileDrop) and shown, the drag is over', { reached: reached.splice(0), prevented: drop.defaultPrevented, layouts: p.layouts(), hint: hint(), draggable: row(must(ids[2])).draggable });
  fire(p, target, 'dragover', { dt, x: 120, y: 200 });
  add('no drag any more: dragover is left alone', { reached: reached.splice(0), hint: hint() });
});

SCENARIOS['drag-cannot-drop'] = golden => runRows(golden, {}, async (p, add) => {
  const { w, doc, env, ids } = p;
  const row = p.drawerRows([must(ids[1]), must(ids[2]), must(ids[3]), must(ids[5])]);
  const target = showAlone(p, 0);
  const hint = () => { const el = doc.getElementById('session-drop-hint'); return el ? { hidden: el.hidden, style: el.getAttribute('style') } : null; };
  const tryDrop = async (/** @type {number} */ i, /** @type {string} */ name) => {
    const dragDt = dataTransfer();
    fire(p, row(must(ids[i])), 'dragstart', { dt: dragDt });
    const over = fire(p, target, 'dragover', { dt: dragDt, x: 120, y: 200 });
    const drop = fire(p, target, 'drop', { dt: dragDt, x: 120, y: 200 });
    await env.settle();
    add(name, { data: dragDt.data, overPrevented: over.defaultPrevented, dropPrevented: drop.defaultPrevented, layouts: p.layouts(), hint: hint() });
  };
  await tryDrop(1, 'a session of another project (S2 onto S1): no hint, nothing placed');
  await tryDrop(3, 'a session of no project (S4)');
  must(w.openSessions.get(must(ids[2]))).closed = true;
  await tryDrop(2, 'a stopped session: no drag starts at all');
  must(w.openSessions.get(must(ids[2]))).closed = false;
  must(w.openSessions.get(must(ids[2]))).shadow = {};
  await tryDrop(2, 'a session in a window of its own');
  must(w.openSessions.get(must(ids[2]))).shadow = null;
  Reflect.set(must(w.sessionMap.get(must(ids[2]))), 'archived', 1);
  await tryDrop(2, 'an archived session');
  Reflect.set(must(w.sessionMap.get(must(ids[2]))), 'archived', 0);
  w.activeSessionId = null;
  await tryDrop(2, 'nothing shown to drop on');
  w.activeSessionId = must(ids[2]);
  await tryDrop(2, 'a session onto itself');
});

SCENARIOS['drag-ends'] = golden => runRows(golden, {}, async (p, add) => {
  const { w, doc, env, ids } = p;
  const row = p.drawerRows([must(ids[0]), must(ids[2])]);
  const target = showAlone(p, 0);
  const hint = () => { const el = doc.getElementById('session-drop-hint'); return el ? el.hidden : null; };
  const dt = dataTransfer();
  fire(p, row(must(ids[2])), 'mousedown');
  fire(p, row(must(ids[2])), 'dragstart', { dt });
  fire(p, target, 'dragover', { dt, x: 120, y: 200 });
  add('a drag over the terminals', { hiddenHint: hint(), draggable: row(must(ids[2])).draggable });
  fire(p, doc.body, 'drop', { dt, x: 5, y: 5 });
  add('dropped anywhere else: the drag ends a tick later, not at once', { hiddenHint: hint(), draggable: row(must(ids[2])).draggable });
  await env.tick(1);
  add('a tick later: over', { hiddenHint: hint(), draggable: row(must(ids[2])).draggable });
  fire(p, row(must(ids[2])), 'mousedown');
  fire(p, row(must(ids[2])), 'dragstart', { dt });
  fire(p, target, 'dragover', { dt, x: 120, y: 200 });
  fire(p, doc.body, 'dragend', { dt });
  add('dragend: over, the hint hidden, the row put back', { hiddenHint: hint(), draggable: row(must(ids[2])).draggable });
  fire(p, doc.body, 'drop', { dt });
  await env.tick(1);
  add('a drop with no drag under way: nothing', { hiddenHint: hint() });
  fire(p, row(must(ids[2])), 'mousedown');
  fire(p, row(must(ids[2])), 'dragstart', { dt });
  fire(p, doc.getElementById('elsewhere'), 'dragover', { dt, x: 1, y: 1 });
  add('over something else with a drag under way: the hint is hidden (and made if it was not there)', { hiddenHint: hint() });
  fire(p, target, 'dragover', { dt: dataTransfer(), x: 120, y: 200 });
  add('a drag with other data over the terminals (a file): not ours, left alone', { hiddenHint: hint() });
  w.endSessionDrag();
  add('endSessionDrag', { hiddenHint: hint() });
});

SCENARIOS['drag-pane-header'] = golden => run(golden, {}, async (p, add) => {
  const { w, doc, ids } = p;
  const header = doc.createElement('div');
  header.className = 'tile-pane-header';
  doc.body.appendChild(header);
  const startOn = (/** @type {string} */ id, /** @type {Element} */ el) => {
    const dt = dataTransfer();
    const event = new w.MouseEvent('dragstart', { bubbles: true, cancelable: true });
    Object.defineProperty(event, 'dataTransfer', { value: dt });
    el.addEventListener('dragstart', e => w.startSessionDrag(e, id), { once: true });
    el.dispatchEvent(event);
    return { prevented: event.defaultPrevented, data: dt.data, effect: dt.effectAllowed };
  };
  add('a pane header of an open session: its id and title, a move', { drag: startOn(must(ids[2]), header) });
  w.endSessionDrag();
  must(w.openSessions.get(must(ids[2]))).closed = true;
  add('a pane header of a stopped session: nothing to drag, the drag is cancelled', { drag: startOn(must(ids[2]), header) });
  add('an unknown id from a pane header', { drag: startOn('nobody', header) });
  add('a drawer\'s row of a stopped session: left alone (it may still reorder its group)', { drag: startOn(must(ids[2]), doc.body) });
  add('no id', { drag: startOn('', header) });
});

SCENARIOS['can-drop'] = golden => run(golden, { sessions: 8 }, async (p, add) => {
  const { w, ids } = p;
  must(w.openSessions.get(must(ids[6]))).closed = true;
  must(w.openSessions.get(must(ids[2]))).shadow = {};
  Reflect.set(must(w.sessionMap.get(must(ids[4]))), 'archived', 1);
  const can = (/** @type {number} */ a, /** @type {number} */ b) => w.canDropSession(must(ids[a]), must(ids[b]));
  add('canDropSession', {
    sameProject: can(0, 4),
    toATargetInAWindow: can(0, 2),
    fromASessionInAWindow: can(2, 0),
    archived: can(4, 0),
    closed: can(6, 0),
    otherProject: can(0, 1),
    noProject: can(3, 0),
    self: can(0, 0),
    unknown: w.canDropSession('zz', must(ids[0])),
    noTarget: w.canDropSession(must(ids[0]), null),
    noId: w.canDropSession(null, must(ids[0])),
  });
});

module.exports = { SCENARIOS, GOLDENS, legacySessionsTab };
