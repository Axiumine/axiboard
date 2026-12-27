// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// @ts-check
'use strict';
// The Session Overview: showSession while open, what comes and goes, menus, closed cards, saved choices.
// Part of overview-scenarios.js, which says what these scenarios drive and loads them in order.
const { SCENARIOS, run, saved } = require('./overview-scenarios-base');
const { loadOverviewPage, key } = require('./overview-page');

// ---- showSession while open, and the DOMContentLoaded wrapping ----

SCENARIOS['show-session'] = (golden) =>
  run(golden, { sessions: 4, ready: true, state: () => 'running' }, async (page, add) => {
    const { w, env, ids } = page;
    const wrapped = w.showSession;
    add("the page loaded: showSession is the Overview's wrapper", { replaced: String(wrapped.name) });
    w.openSessionOverview();
    page.snap();
    w.projectsUi.selectedProjectId = null;
    w.showSession(ids[1]);
    await env.settle();
    add('showSession while open: the session opens normally (Projects tab, then the original showSession)');
    w.openSessionOverview();
    page.snap();
    w.overviewAdopt(ids[2]);
    w.showSession(ids[2]);
    add('an adopted session stays on the page');
    w.showSession(ids[2]);
    await env.settle();
    add('adopted once: the next one leaves');
    w.openSessionOverview();
    page.snap();
    const entry = w.openSessions.get(ids[3]);
    w.pendingSessions.set(ids[3], { restored: false });
    w.eval('ovState').bornHere.add(entry);
    w.showSession(ids[3]);
    add('a session just started here stays on the page');
    w.closeSessionOverview('page');
    w.activeTab = 'sessions';
    w.showSession(ids[0]);
    await env.settle();
    add('page covered on the Sessions tab: a session shown from elsewhere opens normally');
    w.activeTab = 'projects';
    w.showSession(ids[0]);
    add('on the Projects tab: the original');
    w.showSession(null);
    add('showSession with no session on the Projects tab');
    w.projectsUi.selectedProjectId = 'p1';
    w.projectsUi.remembered.set('p1', ids[0]);
    w.activeTab = 'sessions';
    w.openSessionOverview();
    page.snap();
    w.projectsChangedWhileAway = true;
    w.openSessionNormally(ids[1]);
    await env.settle();
    add('openSessionNormally: the project is selected and remembers the session, the tab catches up on what it missed', { away: w.projectsChangedWhileAway });
    w.activeTab = 'sessions';
    w.openSessionOverview();
    page.snap();
    w.projectsUi.selectedProjectId = 'p2';
    w.projectsUi.remembered.set('p2', ids[2]);
    w.openSessionNormally(ids[3]);
    await env.settle();
    add('the Projects tab shows another session on its way: only the one asked for is shown');
    w.activeTab = 'sessions';
    w.openSessionOverview();
    page.snap();
    w.openSessionNormally('unknown-session');
    add('an unknown session');
    w.activeTab = 'sessions';
    w.openSessionOverview();
    page.snap();
    w.openSessionNormally(null);
    add('no session: the Projects tab');
    w.activeTab = 'projects';
    w.openSessionOverview();
    page.snap();
    w.openSessionNormally(null);
    add('no session, already on the Projects tab: showProjectHome');
  });

SCENARIOS['windows'] = async (golden) => {
  const /** @type {object[]} */ steps = [];
  const /** @type {('project' | 'session')[]} */ kinds = ['project', 'session'];
  for (const kind of kinds) {
    const page = await loadOverviewPage(golden, { sessions: 2, window: kind, ready: false, keepLoad: true });
    try {
      const { w, env, ids } = page;
      const add = (/** @type {string} */ name, /** @type {object} */ extra = {}) => steps.push({ step: `${kind} window: ${name}`, ...extra, ...page.snap() });
      add('loaded: showSession is not replaced', { replaced: String(w.showSession.name) });
      w.openSessionOverview();
      add('openSessionOverview does nothing');
      w.toggleSessionOverview();
      await env.settle();
      add('toggleSessionOverview does nothing');
      w.onAppRestored();
      add('onAppRestored does nothing', { ready: w.eval('sessionOverviewReady') });
      add('unavailable', { unavailable: w.sessionOverviewUnavailable(), owns: w.overviewOwnsSessionsTab() });
      w.showSession(ids[0]);
      add('showSession goes straight through');
      add('prefs are still read at load', { prefs: w.eval('overviewPrefs') !== null });
    } finally {
      page.env.close();
    }
  }
  return { steps };
};

// ---- onAppRestored ----

SCENARIOS['app-restored'] = (golden) =>
  run(golden, { sessions: 3, ready: false, state: () => 'running' }, async (page, add) => {
    const { w, env, ids } = page;
    add('loaded, the start is not over');
    w.activeTab = 'sessions';
    w.openSessionOverview();
    add('opened before the start is over (the tab would not)', { ready: w.eval('sessionOverviewReady'), owns: w.overviewOwnsSessionsTab() });
    w.closeSessionOverview('session');
    w.onAppRestored();
    await env.settle();
    add('onAppRestored on the Sessions tab opens the page');
    w.closeSessionOverview('session');
    w.activeTab = 'projects';
    w.onAppRestored();
    add('on the Projects tab it only marks the start as over');
    w.activeTab = 'sessions';
    w.activeTaskView = { id: 'task' };
    w.onAppRestored();
    add("a task's log on screen: the page stays closed");
    delete w.activeTaskView;
    w.activeSessionId = 'S9-0000-aaaa-bbbb';
    w.onAppRestored();
    await env.settle();
    add('the active session is still resuming: adopted, and its showSession stays on the page', { adopted: [...w.eval('ovState').adopted] });
    w.closeSessionOverview('session');
    w.activeSessionId = ids[0];
    w.onAppRestored();
    add('the active session is open: not adopted');
    w.closeSessionOverview('page');
    add('covered');
    add('owns the tab', { owns: w.overviewOwnsSessionsTab() });
    w.activeTaskView = { id: 'task' };
    add("reopen while a task's log is on screen", { reopened: w.reopenCoveredOverview() });
  });

// ---- Terminals and sessions coming and going ----

SCENARIOS['new-terminal'] = (golden) =>
  run(golden, { sessions: 3, ready: true, state: () => 'running' }, async (page, add) => {
    const { w, env, doc } = page;
    w.openSessionOverview();
    page.snap();
    // A session launched now: pending, no PTY yet; its terminal is added to #terminals.
    const id = 'N1-0000-aaaa-bbbb';
    const session = w.__makeSession(20, { sessionId: id, name: 'Just started', modified: new Date(Date.UTC(2025, 11, 1)).toISOString() });
    w.pendingSessions.set(id, { restored: false });
    w.__openTerminal(id, session);
    w.activePtyIds.add(id);
    w.__syncFolders();
    await env.settle();
    add('a new terminal while open: its card is on top');
    w.showSession(id);
    add('showSession of it stays on the page');
    // A restored one: pending and restored: not new.
    const old = 'N2-0000-aaaa-bbbb';
    w.pendingSessions.set(old, { restored: true });
    w.__openTerminal(old, w.__makeSession(21, { sessionId: old, name: 'Restored', modified: new Date(Date.UTC(2025, 11, 2)).toISOString() }));
    w.activePtyIds.add(old);
    w.__syncFolders();
    await env.settle();
    add("a restored terminal: not new, in the sort's place");
    // One with a PTY already (resumed).
    const resumed = 'N3-0000-aaaa-bbbb';
    w.pendingSessions.set(resumed, { restored: false });
    w.activePtyIds.add(resumed);
    w.__openTerminal(resumed, w.__makeSession(22, { sessionId: resumed, name: 'Resumed', modified: new Date(Date.UTC(2025, 11, 3)).toISOString() }));
    w.__syncFolders();
    await env.settle();
    add('a terminal whose PTY is running already: not new');
    // A node that is no terminal.
    doc.getElementById('terminals').appendChild(doc.createElement('div'));
    await env.settle();
    add('another kind of node: no render');
    // While searching: a new session joins the results.
    w.setOverviewSearch({ query: 'find', ids: new w.Set([w.__makeSession(0).sessionId]) });
    await env.settle();
    const fresh = 'N4-0000-aaaa-bbbb';
    w.pendingSessions.set(fresh, { restored: false });
    w.__openTerminal(fresh, w.__makeSession(23, { sessionId: fresh, name: 'Started during a search', modified: new Date(Date.UTC(2025, 11, 4)).toISOString() }));
    w.__syncFolders();
    await env.settle();
    w.showSession(fresh);
    await env.settle(); // shown, as a launch from the page is once its terminal is open
    add('started during a search: it joins the results', { search: [...(w.eval('overviewSearch')?.ids ?? [])].sort() });
  });

SCENARIOS['session-closed'] = (golden) =>
  run(golden, { sessions: 4, ready: true, state: () => 'running' }, async (page, add) => {
    const { w, env, ids, card } = page;
    w.openSessionOverview();
    w.toggleOverviewMaximize(ids[1]);
    page.snap();
    // destroySession: the card goes with the session, then the app forgets it.
    const gone = card(ids[1]);
    w.gridCards.delete(ids[1]);
    w.openSessions.get(ids[1]).element.remove();
    w.openSessions.delete(ids[1]);
    w.activePtyIds.delete(ids[1]);
    gone.remove();
    await env.settle();
    await env.tick(20);
    add('a maximized session closes: its card leaves, the page is drawn again');
    // The process exited: the terminal stays with its banner, no longer running.
    w.__setState(ids[2], 'stopped');
    w.refreshSessionOverview();
    add('a session that exited keeps its card, no longer running');
    // The session ends and its terminal is removed from the page only.
    w.openSessions.get(ids[3]).element.remove();
    w.openSessions.delete(ids[3]);
    w.activePtyIds.delete(ids[3]);
    w.refreshSessionOverview();
    add('a terminal gone from its card: no card for the session any more');
    w.openSessions.clear();
    w.refreshSessionOverview();
    add('no open session left');
  });

SCENARIOS['rekey'] = (golden) =>
  run(golden, { sessions: 3, ready: true, state: () => 'running' }, async (page, add) => {
    const { w, env, ids, card } = page;
    w.openSessionOverview();
    w.activeSessionId = ids[0];
    w.toggleOverviewMaximize(ids[0]);
    page.snap();
    // Codex's real id arrives: the entry keeps its terminal and card under the new id.
    const entry = w.openSessions.get(ids[0]);
    const realId = 'R1-0000-aaaa-bbbb';
    const session = { ...entry.session, sessionId: realId };
    entry.session = session;
    w.openSessions.delete(ids[0]);
    w.openSessions.set(realId, entry);
    w.sessionMap.delete(ids[0]);
    w.sessionMap.set(realId, session);
    w.activePtyIds.delete(ids[0]);
    w.activePtyIds.add(realId);
    w.activeSessionId = realId;
    w.__syncFolders();
    w.refreshSessionOverview();
    add('a session re-keyed: its card keeps its entry under the new id', { oldCard: !!card(ids[0]), newCard: !!card(realId) });
    add('the maximized entry is the same', { maximizedId: w.overviewMaximizedId() });
    w.selectOverviewCard(realId);
    add('selecting it by the new id');
    env.fake.emit('onSessionDetected', ids[1], 'R2-0000-aaaa-bbbb');
    await env.settle();
    add('the window.api re-key event reaches the listeners of the family');
  });

// ---- Menus and header buttons ----

SCENARIOS['card-menu'] = (golden) =>
  run(golden, { sessions: 3, ready: true, state: () => 'running' }, async (page, add) => {
    const { w, env, ids } = page;
    const labels = (/** @type {import('./types').MenuItem[]} */ items) => items.map((i) => (i.sep ? '-' : i.label));
    w.openSessionOverview();
    const session = w.sessionMap.get(ids[0]);
    add('the menu of a card', { labels: labels(w.overviewCardMenuItems(session)) });
    add('no session', { labels: labels(w.overviewCardMenuItems(null)), none: labels(w.overviewCardMenuItems({})) });
    w.setOverviewSearch({ query: 'x', ids: new w.Set([ids[0], ids[1]]) });
    await env.settle();
    add('during a search: Leave out of this search', { labels: labels(w.overviewCardMenuItems(session)) });
    const items = w.overviewCardMenuItems(session);
    items[0]?.onClick();
    await env.settle();
    add('Open in project');
    w.openSessionOverview();
    page.snap();
    w.overviewCardMenuItems(session)
      .find((i) => i.label === 'Maximize')
      ?.onClick();
    add('Maximize from the menu');
    w.overviewCardMenuItems(session)
      .find((i) => i.label === 'Leave out of this search')
      ?.onClick();
    await env.settle();
    add('Leave out of this search from the menu');
    w.overviewCardMenuItems(session)
      .find((i) => i.label === 'Open in new window')
      ?.onClick();
    add("Open in new window (the session windows' item)");
    w.dockInOverview(ids[2]);
    add("a docked session's menu", { labels: labels(w.overviewCardMenuItems(w.sessionMap.get(ids[2]))) });
  });

SCENARIOS['header'] = (golden) =>
  run(golden, { sessions: 3, ready: true, state: () => 'running' }, async (page, add) => {
    const { w, doc, env } = page;
    w.openSessionOverview();
    add('the header: title, count, chips, pager, New session and the hand tool');
    doc.querySelector('.ov-new-btn').click();
    await env.settle();
    add("+ New session opens the panel's menu under the button");
    doc.querySelector('.ov-pan-btn').click();
    add('the hand tool on');
    doc.querySelector('.ov-pan-btn').click();
    add('the hand tool off');
    w.setOverviewPrefs({ filters: { status: 'running', clis: ['claude', 'codex'] } });
    add('two filters: two chips');
    w.setOverviewPrefs({ filters: { status: 'all', clis: [] } });
    add('no chips');
    w.setOverviewPrefs({ layout: { mode: 'grid-down' } });
    add('a new layout: the hand tool is reset');
    add('the saved choices', { filtersActive: w.overviewFiltersActive(w.overviewAppliedPrefs()) });
  });

// ---- Closed cards, search, dock ----

SCENARIOS['closed-cards'] = (golden) =>
  run(
    golden,
    {
      sessions: 9,
      ready: true,
      visibleCount: 2,
      state: (i) => (i < 2 ? 'running' : 'closed'),
      localStorage: saved({ includeClosed: true, layout: { mode: 'grid-down' } }),
      results: { getSessionPreviews: () => Promise.resolve({}) },
    },
    async (page, add) => {
      const { w, env, ids } = page;
      w.openSessionOverview();
      add('live cards and closed ones, with "+ N older"');
      const older = w.document.querySelector('.ov-older-card');
      if (older) older.click();
      await env.settle();
      add('"+ N older" shows them all');
      w.overviewFocus(ids[5]);
      add('overviewFocus of a closed session takes its card');
      const closed = w.document.querySelector('.ov-card.closed');
      closed.dispatchEvent(new w.KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true }));
      await env.settle();
      add('Enter on a closed card resumes it (adopted)');
      w.openSessions.set('x', null);
      w.openSessions.delete('x');
      w.setOverviewPrefs({ includeClosed: false });
      add('closed cards off');
      w.setOverviewSearch({ query: 'sess', ids: new w.Set([ids[0], ids[6]]) });
      await env.settle();
      add('a search lists closed ones too');
      w.setOverviewSearch({ query: 'nothing', ids: new w.Set() });
      await env.settle();
      add('a search with no result');
    },
  );

SCENARIOS['dock-beside'] = (golden) =>
  run(golden, { sessions: 4, ready: true, state: () => 'running' }, async (page, add) => {
    const { w, env, ids, card } = page;
    w.openSessionOverview();
    page.snap();
    card(ids[0]).querySelector('.ov-btn-split').click();
    await env.settle();
    add("a card's Split docks it beside the cards: the header counts it too");
    w.activeSessionId = null;
    w.overviewFocus(ids[0]);
    add('overviewFocus of a docked session focuses its pane');
    w.toggleOverviewMaximize(ids[0]);
    add('Maximize on the docked pane');
    const esc = key(w.document.body, 'Escape', w);
    add('Esc puts it back', { defaultPrevented: esc.defaultPrevented });
    w.toggleOverviewMaximize(ids[1]);
    add('Maximize on a card beside the dock');
    w.toggleOverviewMaximize(ids[1]);
    w.closeSessionOverview('page');
    add('closed with a dock: every terminal back');
    w.openSessionOverview();
    add('opened again: the dock is saved');
    w.__setState(ids[0], 'stopped');
    w.openSessions.get(ids[0]).element.remove();
    w.openSessions.delete(ids[0]);
    w.refreshSessionOverview();
    add('a docked session that closed leaves the dock');
  });

// ---- Saved choices ----

SCENARIOS['saved-prefs'] = async (golden) => {
  /** @type {object[]} */
  const steps = [];
  /** @type {Record<string, Record<string, string>>} */
  const cases = {
    'saved layout, group and filters': saved({
      layout: { mode: 'rows', cols: 3, rows: 1, cardWidth: 400, cardHeight: 300 },
      group: { by: 'project', collapsed: ['p1'] },
      filters: { status: 'running' },
      sort: { by: 'name', dir: 'asc' },
    }),
    'junk in the saved choices': { 'overview.prefs.v1': '{not json' },
    "the old Sessions tab's choices carried over": { 'sessions.status': 'running', 'sessions.pinned': 'pinned', 'sessions.order': 'priority', 'sessions.groupByFolders': 'true' },
    "a project's own choices are separate": { 'overview.prefs.project.v1': JSON.stringify({ layout: { mode: 'columns' }, group: { by: 'project' }, filters: { place: { kind: 'folder', path: '/x' } } }) },
  };
  for (const [name, localStorage] of Object.entries(cases)) {
    const page = await loadOverviewPage(golden, { sessions: 3, ready: true, state: () => 'running', localStorage });
    try {
      const { w, env } = page;
      const add = (/** @type {string} */ step, /** @type {object} */ extra = {}) => steps.push({ step: `${name}: ${step}`, ...extra, ...page.snap() });
      add('loaded', { prefs: JSON.stringify(w.eval('overviewPrefs')) });
      w.openSessionOverview();
      add('opened');
      w.closeSessionOverview('page');
      w.openSessionOverview({ projectId: 'p1' });
      await env.settle();
      add("a project's page", { prefs: JSON.stringify(w.eval('overviewPrefs')) });
    } finally {
      page.env.close();
    }
  }
  return { steps };
};

// ---- Hooks other scripts call ----

SCENARIOS['hooks'] = (golden) =>
  run(golden, { sessions: 3, ready: true, state: () => 'running' }, async (page, add) => {
    const { w, env } = page;
    w.openSessionOverview();
    page.snap();
    w.toggleGridView();
    await env.settle();
    add('toggleGridView (grid-view) toggles the page: the focused session opens normally');
    w.toggleGridView();
    await env.settle();
    add('and toggles it on again');
    w.openSessionOverview();
    page.snap();
    w.closeSessionOverview('page');
    add('a viewer closing the page covers it on the Sessions tab', { covered: w.eval('ovState').covered });
    add('reopenCoveredOverview (Settings closed)', { reopened: w.reopenCoveredOverview() });
    add('the model and the panel read these', {
      open: w.isSessionOverviewOpen(),
      key: w.overviewPrefsKey(),
      scope: w.overviewProjectScope(),
      ensured: !!w.ensureOverviewPrefs(),
      applied: JSON.stringify(w.overviewAppliedPrefs().filters),
      folder: w.overviewFolderOf({ projectPath: '/demo/alpha/.claude/worktrees/spike' }),
      folderLabel: w.overviewFolderLabel(''),
      project: w.overviewProjectOf(w.sessionMap.get(page.ids[0])),
      sessions: w.overviewSessions().map((s) => page.short(s.sessionId)),
    });
    add('merging prefs', { merged: JSON.stringify(w.mergeOverviewPrefs({ a: { x: 1 }, dock: { t: 1 }, list: [1] }, { a: { y: 2 }, dock: { t: 2 }, list: [2], b: 3 })) });
  });
