// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// @ts-check
'use strict';
// The Sessions tab: Add to split, Stop N running, sort, the Filter & view popover, the header's buttons.
// Part of sessions-tab-scenarios.js, which says what these scenarios drive and loads them in order.
const { SCENARIOS, run, tab, buttons, headerOrder, focusSession } = require('./sessions-tab-scenarios-base');
const { savedSort, must, two } = require('./common');

// ---- Add to split ----

SCENARIOS['add-to-split'] = (golden) =>
  run(golden, {}, async (p, add) => {
    const { w, doc, ids } = p;
    const [p1] = two(p.projects());
    const titles = () => w.lastMenu.map((i) => i.label);
    focusSession(p, 0);
    w.enterWorking(p1, null);
    p.snap();
    doc.querySelector('.ax-add').click();
    add("+ Add to split: the project's other open sessions, under the button", { titles: titles(), candidates: w.addToSplitCandidates(p1).map((s) => p.short(s.sessionId)) });
    must(w.lastMenu[0]).onClick();
    add('the first one: placed beside the session in focus (placeTileSplit) and shown', { layouts: p.layouts() });
    focusSession(p, 0);
    w.tileState.tree = { split: 'row', ratio: 0.5, a: { session: must(ids[0]) }, b: { session: must(ids[2]) } };
    w.refreshSessionsBar();
    add('S1 and S3 on screen in a layout: they are not offered again', { candidates: w.addToSplitCandidates(p1).map((s) => p.short(s.sessionId)) });
    w.tileState.tree = { split: 'row', ratio: 0.5, a: { session: must(ids[1]) }, b: { session: must(ids[2]) } };
    w.refreshSessionsBar();
    add('a layout that does not hold the session in focus is not the one on screen', { candidates: w.addToSplitCandidates(p1).map((s) => p.short(s.sessionId)) });
    w.tileState.tree = null;
    must(w.openSessions.get(must(ids[2]))).shadow = {};
    w.refreshSessionsBar();
    add('a session in a window of its own is not offered', { candidates: w.addToSplitCandidates(p1).map((s) => p.short(s.sessionId)) });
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

SCENARIOS['stop-running'] = (golden) =>
  run(golden, {}, async (p, add) => {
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

SCENARIOS['cards-controls'] = (golden) =>
  run(golden, {}, async (p, add) => {
    const { w, doc, env } = p;
    const [p1] = two(p.projects());
    w.showProjectCards(p1);
    await env.settle();
    p.snap();
    const select = doc.querySelector('.ax-sort');
    add('the sort choices of the bar (a project\'s: "Folder or project" is its folder alone)', { options: [...select.querySelectorAll('option')].map((o) => `${o.value}: ${o.textContent}`) });
    select.value = 'name';
    select.dispatchEvent(new w.Event('change', { bubbles: true }));
    await env.settle();
    add("a sort chosen: the project's prefs (overview.prefs.project.v1)", { prefs: p.env.localStorage.getItem('overview.prefs.project.v1') });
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

SCENARIOS['cards-controls-saved'] = (golden) =>
  run(
    golden,
    {
      localStorage: { 'overview.prefs.project.v1': JSON.stringify({ sort: { by: 'priority', dir: 'asc' }, filters: { status: 'running' } }) },
    },
    async (p, add) => {
      const { w, env } = p;
      const [p1] = two(p.projects());
      w.showProjectCards(p1);
      await env.settle();
      add("the project's saved prefs on the bar: sort, direction ascending, one filter", { tab: tab(p) });
    },
  );

// ---- Filter & view popover ----

SCENARIOS['view-popover'] = (golden) =>
  run(golden, {}, async (p, add) => {
    const { w, doc, env } = p;
    const [p1] = two(p.projects());
    w.showProjectCards(p1);
    await env.settle();
    p.snap();
    const view = doc.querySelector('.ax-view');
    const pop = () => doc.querySelector('.ax-view-popover');
    view.click();
    add("Filter & view opens the Overview's panel in a popover under the button", { open: !!pop(), popoverHtml: pop() ? p.htmlOf('.ax-view-popover') : null, style: pop() && pop().getAttribute('style') });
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
    doc.body.addEventListener('keydown', () => {
      reached = true;
    });
    doc.body.dispatchEvent(esc);
    add('Esc: closed, the key does not go on (stopPropagation), the button has the focus', { open: !!pop(), reached, focus: doc.activeElement === view });
    doc.body.dispatchEvent(new w.KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }));
    add('Esc with nothing open: left alone');
  });

SCENARIOS['view-popover-timing'] = (golden) =>
  run(golden, {}, async (p, add) => {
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
    add("opened, closed and opened again in one tick: the timers of the first two find another popover and do nothing; the third one's listens", { open: !!pop() });
    view.click();
    await env.tick(1);
    w.projectsUi.working = false;
    w.syncSessionsBar();
    add("the project's page left: the popover closes with the bar", { open: !!pop(), expanded: view.getAttribute('aria-expanded') });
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

SCENARIOS['buttons-in-bar'] = (golden) =>
  run(golden, {}, async (p, add) => {
    const { w, doc } = p;
    const [p1] = two(p.projects());
    w.enterWorking(p1, null);
    add('both in the bar, in order', { buttons: buttons(p), tools: [...doc.querySelectorAll('.ax-session-tools > *')].map((el) => el.id) });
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
    add("a button made after the bar showed (the catalog's) comes in at the next refresh", { tools: [...doc.querySelectorAll('.ax-session-tools > *')].map((el) => el.id) });
    w.projectsUi.working = false;
    w.syncSessionsBar();
    add('and goes back before the stop button (no files button)', { headerOrder: headerOrder(p) });
    w.refreshSessionsBar();
    w.placeSessionsBarButtons(false);
    add('placing twice changes nothing', { headerOrder: headerOrder(p) });
  });

SCENARIOS['buttons-no-header'] = (golden) =>
  run(golden, { headerButtons: false }, async (p, add) => {
    const { w, doc } = p;
    const [p1] = two(p.projects());
    w.enterWorking(p1, null);
    add("a page without the two buttons: the bar's slot stays empty", { tools: doc.querySelectorAll('.ax-session-tools > *').length, headerOrder: headerOrder(p) });
    doc.getElementById('terminal-header-controls').remove();
    w.projectsUi.working = false;
    w.syncSessionsBar();
    add('no #terminal-header-controls: nothing is moved', { tools: doc.querySelectorAll('.ax-session-tools > *').length });
  });
