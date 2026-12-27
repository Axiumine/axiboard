// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// @ts-check
'use strict';
// The Session Overview: Maximize, paging, filters, layout, a project's scope, the refresh timer.
// Part of overview-scenarios.js, which says what these scenarios drive and loads them in order.
const { SCENARIOS, run, saved } = require('./overview-scenarios-base');
const { key } = require('./overview-page');

/**
 * Sets the overview's preferences, waits for the page, and records it.
 * @param {Parameters<Parameters<typeof run>[2]>[0]} page
 * @param {Parameters<Parameters<typeof run>[2]>[1]} add
 */
const setter =
  ({ w, env }, add) =>
  async (/** @type {string} */ name, /** @type {import('./types').OverviewSavedPrefs} */ patch) => {
    w.setOverviewPrefs(patch);
    await env.settle();
    add(name);
  };

// ---- Maximize ----

SCENARIOS['maximize'] = (golden) =>
  run(golden, { sessions: 4, ready: true, state: () => 'running' }, async (page, add) => {
    const { w, doc, env, ids, card } = page;
    w.openSessionOverview();
    page.snap();
    card(ids[1]).querySelector('.ov-btn-max').click();
    add('Maximize on card 2 (the button)');
    add('the page says which', { maximizedId: w.overviewMaximizedId() });
    card(ids[2]).querySelector('.ov-btn-max').click();
    add('Maximize on card 3 while card 2 is maximized');
    card(ids[2]).querySelector('.ov-btn-max').click();
    add('Maximize again restores');
    w.toggleOverviewMaximize(ids[0]);
    add('maximize by the function');
    // Esc: ignored in a terminal, in a text field and with a menu open; works from the body.
    const terminal = card(ids[0]).querySelector('.xterm-helper-textarea');
    const inTerminal = key(terminal, 'Escape', w);
    add("Esc in the terminal is the CLI's", { defaultPrevented: inTerminal.defaultPrevented });
    const inField = key(doc.getElementById('elsewhere'), 'Escape', w);
    add('Esc in a text field is its own', { defaultPrevented: inField.defaultPrevented });
    w.openCtxMenu = {};
    const withMenu = key(doc.body, 'Escape', w);
    add("Esc with a context menu open is the menu's", { defaultPrevented: withMenu.defaultPrevented });
    delete w.openCtxMenu;
    const keys = key(doc.body, 'ArrowRight', w, { metaKey: true });
    add('Cmd+Arrows do nothing while maximized', { defaultPrevented: keys.defaultPrevented });
    const esc = key(doc.body, 'Escape', w);
    await env.settle();
    add('Esc puts the card back', { defaultPrevented: esc.defaultPrevented });
    const none = key(doc.body, 'Escape', w);
    add('Esc with nothing maximized', { defaultPrevented: none.defaultPrevented });
    w.toggleOverviewMaximize(ids[3]);
    w.closeSessionOverview('page');
    add('closed while a card is maximized');
    w.toggleOverviewMaximize(ids[3]);
    add('maximize on a closed page does nothing');
    w.openSessionOverview();
    w.toggleOverviewMaximize('missing');
    add('maximize of an unknown session does nothing');
  });

// ---- Paging ----

SCENARIOS['paging'] = (golden) =>
  run(
    golden,
    {
      sessions: 12,
      ready: true,
      state: () => 'running',
      localStorage: saved({ layout: { mode: 'grid-fit', cols: 2, rows: 2 } }),
    },
    async (page, add) => {
      const { w, doc, env } = page;
      w.openSessionOverview();
      add('page 1 of 3');
      add('turn forward', { returned: w.turnOverviewPage(1) });
      add('turn forward again', { returned: w.turnOverviewPage(1) });
      add('past the last page', { returned: w.turnOverviewPage(1) });
      add('turn back', { returned: w.turnOverviewPage(-1) });
      doc.querySelector('.ov-pager-prev').click();
      add("the pager's previous button");
      doc.querySelector('.ov-pager-prev').click();
      add("the pager's previous button at the first page");
      doc.querySelector('.ov-pager-next').click();
      add("the pager's next button");
      w.setOverviewPrefs({ layout: { cols: 3, rows: 2 } });
      await env.settle();
      add('3 x 2: two pages');
      w.setOverviewPrefs({ layout: { mode: 'grid-down' } });
      add('another layout: no pager, page 0');
      w.setOverviewPrefs({ layout: { mode: 'grid-fit', cols: 8, rows: 6 } });
      add('everything on one page');
    },
  );

// ---- Filters, sort and groups ----

SCENARIOS['prefs-filters'] = (golden) =>
  run(golden, { sessions: 6, ready: true }, async (page, add) => {
    const { w, doc, env } = page;
    w.openSessionOverview();
    add('no filter');
    const set = setter(page, add);
    await set('status: running', { filters: { status: 'running' } });
    await set('pinned: pinned', { filters: { pinned: 'pinned' } });
    await set('status and pinned: nothing matches', { filters: { status: 'attention', pinned: 'pinned' } });
    await set('a CLI: Codex', { filters: { status: 'all', pinned: 'all', clis: ['codex'] } });
    await set('two CLIs', { filters: { clis: ['claude', 'codex'] } });
    await set('a period', { filters: { clis: [], period: 'day' } });
    await set('a folder', { filters: { period: 'any', place: { kind: 'folder', path: '/demo/alpha' } } });
    await set('a project', { filters: { place: { kind: 'project', id: 'p2' } } });
    doc.querySelector('.ov-filter-chip-clear').click();
    await env.settle();
    add("a chip's × removes its filter");
    await set('include closed', { includeClosed: true });
    await set('show archived', { showArchived: true });
    await set('everything cleared', { includeClosed: false, showArchived: false, filters: { status: 'all', pinned: 'all', clis: [], period: 'any', place: null } });
    await set('an unknown value is normalized', { filters: { status: 'weird' }, layout: { mode: 'nope', cols: 99 } });
  });

SCENARIOS['prefs-sort-group'] = (golden) =>
  run(golden, { sessions: 6, ready: true }, async (page, add) => {
    const { w, doc, env } = page;
    w.openSessionOverview();
    const set = setter(page, add);
    for (const by of ['name', 'status', 'priority', 'activity']) await set(`sort by ${by}`, { sort: { by } });
    await set('sort direction', { sort: { dir: 'asc' } });
    for (const by of ['folder', 'project', 'cli', 'status', 'pinned', 'period', 'launcher']) await set(`group by ${by}`, { group: { by } });
    await set('group by folder again', { group: { by: 'folder' } });
    const header = doc.querySelector('.ov-group-header');
    header.click();
    await env.settle();
    add("a group header's click collapses it");
    header.click();
    await env.settle();
    add('and expands it');
    await set('collapsed by prefs', { group: { collapsed: ['/demo/alpha', '/demo/beta'] } });
    await set('carousels, across', { group: { display: 'carousels', axis: 'across', fit: false, collapsed: [] } });
    await set('carousels, down, fit', { group: { axis: 'down', fit: true } });
    await set('sections again', { group: { display: 'sections', by: 'none' } });
    w.toggleOverviewGroup('__all__');
    await env.settle();
    add('toggling the one group of no grouping');
  });

SCENARIOS['prefs-focus-kept'] = (golden) =>
  run(golden, { sessions: 4, ready: true, state: () => 'running' }, async (page, add) => {
    const { w, env, ids, card } = page;
    w.openSessionOverview();
    const textarea = () => card(ids[1]).querySelector('.xterm-helper-textarea');
    textarea().focus();
    add('the terminal of card 2 has the keys');
    w.setOverviewPrefs({ sort: { by: 'name', dir: 'asc' } });
    await env.settle();
    add('a re-sort moves the cards: the keys stay with the terminal');
    w.setOverviewPrefs({ group: { by: 'folder' } });
    await env.settle();
    add('a regrouping moves the card to another group');
  });

// ---- Layout ----

SCENARIOS['layout'] = (golden) =>
  run(golden, { sessions: 6, ready: true, state: () => 'running' }, async (page, add) => {
    const { w, doc, env } = page;
    w.openSessionOverview();
    const cards = () => doc.querySelector('.ov-cards');
    add('no size yet (jsdom): the layout does nothing', { vars: cards().getAttribute('style') });
    page.geometry.width = 1000;
    page.geometry.height = 800;
    w.layoutSessionOverview();
    add('laid out for 1000 x 800 (Grid fit 2 x 2)', { vars: cards().getAttribute('style') });
    for (const mode of ['grid-down', 'grid-across', 'rows', 'columns', 'grid-fit']) {
      w.setOverviewPrefs({ layout: { mode } });
      await env.settle();
      add(`layout ${mode}`, { vars: cards().getAttribute('style') });
    }
    w.setOverviewPrefs({ group: { by: 'folder' } });
    add('Grid (fit), grouped: rows share what the headers leave', { vars: cards().getAttribute('style') });
    w.setOverviewPrefs({ group: { collapsed: ['/demo/alpha'] } });
    add('with a collapsed group', { vars: cards().getAttribute('style') });
    w.setOverviewPrefs({ layout: { mode: 'grid-across' } });
    add('grouped, across', { vars: cards().getAttribute('style') });
    w.setOverviewPrefs({ group: { display: 'carousels' } });
    add('carousels keep the card size', { vars: cards().getAttribute('style') });
    w.setOverviewPrefs({ layout: { mode: 'grid-fit', cols: 3, rows: 3, cardWidth: 400, cardHeight: 300 }, group: { by: 'none', display: 'sections' } });
    page.geometry.height = 150;
    w.layoutSessionOverview();
    add('a card is never shorter than 120', { vars: cards().getAttribute('style') });
    page.geometry.width = 0;
    w.layoutSessionOverview();
    add('no width: left as it was', { vars: cards().getAttribute('style') });
    // The resize observer: the cards' area (layout) and a card's terminal (fit).
    const observer = env.observers.filter((o) => o.type === 'ResizeObserver').pop();
    page.geometry.width = 700;
    page.geometry.height = 600;
    observer?.observer.callback([{ target: cards(), contentRect: { width: 700, height: 600 } }]);
    add("the resize observer reports the cards' area", { vars: cards().getAttribute('style') });
    const container = doc.querySelector('.ov-card .terminal-container');
    observer?.observer.callback([{ target: container, contentRect: { width: 300, height: 200 } }]);
    add('and a terminal that has a size: fitAndScroll');
    observer?.observer.callback([{ target: container, contentRect: { width: 0, height: 0 } }]);
    add('a terminal with no size: nothing');
  });

// ---- A project's scope ----

SCENARIOS['project-scope'] = (golden) =>
  run(golden, { sessions: 6, ready: true, state: () => 'running' }, async (page, add) => {
    const { w, doc, env, ids, card } = page;
    // Two sessions are in /demo/alpha (project p1), one in /demo/beta (p2); the rest elsewhere or in a worktree of alpha.
    w.leaveProjectCards = (/** @type {string} */ projectId, /** @type {string} */ id) => page.log.push(`leaveProjectCards ${projectId} ${id ? id.split('-')[0] : id}`);
    w.activeSessionId = ids[0];
    w.openSessionOverview({ projectId: 'p1' });
    await env.tick(20);
    add("a project's Cards (p1): its sessions only, under its header");
    w.openSessionOverview({ projectId: 'p1' });
    add('opened again: nothing changes');
    w.setOverviewPrefs({ group: { by: 'folder' }, filters: { place: { kind: 'folder', path: '/demo/beta' } } });
    await env.settle();
    add("a project's prefs have no project filter or grouping; a folder of another project filters nothing");
    card(ids[2])
      .querySelector('.ov-card-header')
      .dispatchEvent(new w.MouseEvent('mousedown', { bubbles: true, cancelable: true, button: 0 }));
    add('selecting a card remembers it for the project');
    add('the card menu in a project', { menu: w.overviewCardMenuItems(w.sessionMap.get(ids[0])).map((i) => (i.sep ? '-' : i.label)) });
    w.setOverviewPrefs({ group: { by: 'none' } });
    w.showSession(ids[2]);
    add('showSession of a session with a card here focuses it');
    w.showSession(ids[1]);
    await env.settle();
    add("showSession of a session with no card here: back to the tab's Split");
    w.openSessionNormally(ids[0]);
    add('openSessionNormally in a project');
    w.openSessionOverview({ projectId: 'p2' });
    await env.settle();
    add('another project: the page closes and opens for p2, the search is its own');
    w.openSessionOverview();
    await env.settle();
    add("every session's page: the project's scope is closed first");
    w.closeSessionOverview('page');
    add('closed');
    add('the scope is back to every session', { scope: w.eval('overviewScope'), key: w.eval('ovScopes.key'), stored: env.localStorage.getItem('overview.prefs.project.v1') });
    w.setOverviewSearch({ query: 'one', ids: new w.Set([ids[0]]) });
    w.openSessionOverview({ projectId: 'p1' });
    add("the page's search waits while a project's page is open", { search: w.eval('overviewSearch')?.query ?? null });
    w.setOverviewSearch({ query: 'two', ids: new w.Set([ids[1]]) });
    w.closeSessionOverview('page');
    add('and comes back when it closes', { search: w.eval('overviewSearch')?.query ?? null, doc: !!doc });
  });

// ---- The refresh timer ----

SCENARIOS['refresh-timer'] = (golden) =>
  run(golden, { sessions: 3, ready: true, state: () => 'running' }, async (page, add) => {
    const { w, env, ids } = page;
    w.openSessionOverview();
    add('opened: a 30 s timer runs');
    await env.tick(29000);
    add('29 s: nothing yet');
    w.sessionMap.get(ids[0]).name = 'Renamed';
    w.__setState(ids[1], 'busy');
    await env.tick(1000);
    add('30 s: the cards are drawn again with what changed');
    await env.tick(30000);
    add('60 s');
    w.closeSessionOverview('page');
    await env.tick(90000);
    add('closed: the timer is gone');
  });
