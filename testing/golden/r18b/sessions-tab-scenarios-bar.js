// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// @ts-check
'use strict';
// The Sessions tab: load, windows, the tab's state, the bar, switching.
// Part of sessions-tab-scenarios.js, which says what these scenarios drive and loads them in order.
const { SCENARIOS, BAR, run, tab, buttons, headerOrder, SEG, focusSession } = require('./sessions-tab-scenarios-base');
const { must, two } = require('./common');
const { loadSessionsTabPage } = require('./sessions-tab-page');

// ---- Load, windows, the tab's state ----

SCENARIOS['load'] = (golden) =>
  run(golden, { sessions: 2, keepLoad: true }, async (p, add) => {
    const { w, doc } = p;
    add('the bar is built at load: the first child of #terminal-area, not shown yet (no project working)', { first: doc.getElementById('terminal-area').firstElementChild.id, tab: tab(p), headerOrder: headerOrder(p) });
    add('the globals the other scripts use', {
      types: [
        'sessionsTabMode',
        'setSessionsTabMode',
        'projectOpenSessions',
        'projectHasOpenSessions',
        'projectCardsOpen',
        'showProjectCards',
        'showProjectTerminal',
        'showProjectChat',
        'leaveProjectCards',
        'buildSessionsBar',
        'sessionsBarProject',
        'placeSessionsBarButtons',
        'syncSessionsBar',
        'refreshSessionsBar',
        'sessionsViewChoicesOn',
        'addToSplitCandidates',
        'showAddToSplitMenu',
        'projectRunningSessions',
        'stopProjectSessions',
        'toggleSessionsViewPopover',
        'closeSessionsViewPopover',
        'canDropSession',
        'startSessionDrag',
        'sessionDropHint',
        'hideSessionDropHint',
        'sessionDropAt',
        'endSessionDrag',
        'armSessionRowDrag',
        'disarmSessionRowDrag',
        'onSessionRowDragStart',
        'sessionsTabUnavailable',
      ].map((name) => `${name}: ${w.eval('typeof ' + name)}`),
    });
  });

SCENARIOS['windows'] = async (golden) => {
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
      add('mode and open sessions are still answered', { mode: w.sessionsTabMode('p1'), open: w.projectOpenSessions(two(p.projects())[0]).map((s) => p.short(s.sessionId)), has: w.projectHasOpenSessions(two(p.projects())[0]) });
    } finally {
      p.env.close();
    }
  }
  return { steps };
};

SCENARIOS['mode'] = (golden) =>
  run(golden, { sessions: 2 }, async (p, add) => {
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

SCENARIOS['open-sessions'] = (golden) =>
  run(golden, { sessions: 8, state: (/** @type {number} */ i) => (i === 2 ? 'stopped' : 'running') }, async (p, add) => {
    const { w, ids } = p;
    const [p1, p2] = two(p.projects());
    const list = (/** @type {import('./types').PageProject | null} */ project) => w.projectOpenSessions(project).map((s) => p.short(s.sessionId));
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

SCENARIOS['empty-project'] = (golden) =>
  run(golden, { sessions: 0 }, async (p, add) => {
    const { w, doc, env } = p;
    const [p1] = two(p.projects());
    w.enterWorking(p1, null);
    add('a project with no session: Split, Add to split disabled, no Stop', { tab: tab(p), has: w.projectHasOpenSessions(p1) });
    w.showProjectTerminal(p1);
    add("Terminal with nothing to show: the project's Overview tab", { tab: tab(p) });
    doc.querySelector(SEG('cards')).click();
    await env.settle();
    add('Cards: the Overview of a project with no session', { tab: tab(p) });
    doc.querySelector('.ax-resort').click();
    await env.settle();
    add('Re-sort with no card', { tab: tab(p) });
    w.leaveProjectCards('p1', null);
    add('leaving the Cards with no session: Terminal, which has nothing to show', { tab: tab(p) });
  });

SCENARIOS['bar-split'] = (golden) =>
  run(golden, {}, async (p, add) => {
    const { w, ids } = p;
    const [p1] = two(p.projects());
    add('built, no project working: the markup, the buttons in the header', { tab: tab(p), buttons: buttons(p) });
    focusSession(p, 0);
    w.enterWorking(p1, null);
    add("a project working, Split: Add to split is enabled (the project has other open sessions), the header's buttons are in the bar", { tab: tab(p), buttons: buttons(p), headerOrder: headerOrder(p) });
    w.activeSessionId = must(ids[1]);
    w.refreshSessionsBar();
    add("the session in focus is another project's: nothing to add", { tab: tab(p) });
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
    add("the project's page left: the header's buttons are back, in their order", { tab: tab(p), buttons: buttons(p), headerOrder: headerOrder(p) });
    w.refreshSessionsBar();
    add('refreshSessionsBar with no project working does nothing', { tab: tab(p), buttons: buttons(p) });
  });

SCENARIOS['bar-cards'] = (golden) =>
  run(golden, {}, async (p, add) => {
    const { w, doc, env } = p;
    const [p1] = two(p.projects());
    w.showProjectCards(p1);
    await env.settle();
    add("Cards: hideAllViewers, the project's page, the Overview of the project, the bar for Cards", { tab: tab(p), mode: w.sessionsTabMode('p1') });
    const prefs = (/** @type {import('../r18a/types').OverviewSavedPrefs} */ patch) => {
      w.setOverviewPrefs(patch);
      w.refreshSessionsBar();
    };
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

SCENARIOS['badge-count'] = (golden) =>
  run(golden, { sessions: 1 }, async (p, add) => {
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

SCENARIOS['switch-cards-split'] = (golden) =>
  run(golden, {}, async (p, add) => {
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

SCENARIOS['switch-chat'] = (golden) =>
  run(golden, {}, async (p, add) => {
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
      mountChatHost: (el) => {
        host.push(`mounted on #${el.id}`);
        return {
          setSession: (id) => {
            host.push(`setSession ${id ? p.short(id) : 'null'}`);
          },
          dispose: () => {
            host.push('disposed');
          },
        };
      },
    });
    const view = () => ({ ...tab(p), host: host.splice(0), chatShown: area.classList.contains('sessions-chat'), barClass: doc.querySelector(BAR).className, focus: p.short(w.activeSessionId) });
    const chatButton = () => {
      const b = doc.querySelector(SEG('chat'));
      return { disabled: b.hasAttribute('disabled'), title: b.title };
    };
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
    add("the project's page left: #terminal-area is not the chat's any more", { view: view() });
    w.projectsUi.working = true;
    for (const id of [must(ids[0]), must(ids[2]), must(ids[4]), must(ids[6])]) must(w.sessionMap.get(id)).type = 'terminal';
    w.showProjectChat(p1);
    add("only plain terminal sessions are open: no chat to show, the project's Overview tab, the mode is Terminal", { view: view() });
  });

SCENARIOS['show-split'] = (golden) =>
  run(golden, {}, async (p, add) => {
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
    add("a session asked for that is another project's: not taken", { tab: tab(p) });
    p.config.remembered = must(ids[1]);
    w.activeSessionId = must(ids[3]);
    w.showProjectTerminal(p1);
    add('remembered and in focus not of this project: the first open one', { tab: tab(p) });
    w.setSessionsTabMode(p1, 'cards');
    w.showProjectTerminal(p1);
    add('the mode is Terminal from now on', { tab: tab(p) });
    for (const id of [must(ids[0]), must(ids[2]), must(ids[4]), must(ids[6])]) w.__setState(id, 'stopped');
    w.showProjectTerminal(p1);
    add("no open session: the project's Overview tab", { tab: tab(p) });
    w.showProjectTerminal(null);
    add('no project', { tab: tab(p) });
  });

SCENARIOS['show-cards'] = (golden) =>
  run(golden, {}, async (p, add) => {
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

SCENARIOS['leave-cards'] = (golden) =>
  run(golden, {}, async (p, add) => {
    const { w, env, ids } = p;
    const [p1] = two(p.projects());
    const open = async () => {
      w.showProjectCards(p1);
      await env.settle();
      p.snap();
    };
    await open();
    w.leaveProjectCards('p1', must(ids[2]));
    add('Show in Split of a session of the project: the Cards close, the tab is Terminal, the session shows', { tab: tab(p) });
    await open();
    w.leaveProjectCards('p1', must(ids[1]));
    add('a session of another project: the Cards close and it shows in its own page; this project keeps its Cards for later', { tab: tab(p), mode: w.sessionsTabMode('p1') });
    await open();
    w.leaveProjectCards('p1', null);
    add("no session: the project's Terminal", { tab: tab(p) });
    await open();
    w.leaveProjectCards('p1', 'unknown-session');
    add('a session nobody knows: shown as asked', { tab: tab(p) });
    await open();
    w.leaveProjectCards('nobody', null);
    add('a project the tree does not have', { tab: tab(p) });
  });
