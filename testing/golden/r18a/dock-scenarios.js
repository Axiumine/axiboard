// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// @ts-check
'use strict';
// The Session Overview's dock (sessions docked beside the cards: dock, undock,
// split, resize, Maximize, the pane headers, focus and its keys, the dock saved
// in overview.prefs.v1, a project's own, exits and re-keys), driven through the
// page's globals and the page's own buttons, so the same scenarios run against
// the legacy session-overview-dock.js and its TypeScript replacement
// (test/overview-dock-golden.test.js). The page is the legacy
// session-overview.js (since R18a a converted module too) with the converted modules the dock stands
// on (layout model, split, tiles, the overview model) and stubs for what app.js
// gives. Goldens: testing/golden/r18a/__goldens__/dock-*.json.
const { loadDockPage, legacyDock, GOLDENS, openOverview, savedDock, mouse, pointer, key, rect, card, dockPane, sessionOf, menuLabel } = require('./dock-page');
const { sessionIds } = require('./page-helpers');
const { must } = require('../../must.ts');

/** @type {Record<string, (golden: typeof import('../index')) => Promise<object>>} */
const SCENARIOS = {};

SCENARIOS['opened'] = async (golden) => {
  const page = await loadDockPage(golden, { sessions: 3 });
  const /** @type {object[]} */ steps = [];
  steps.push({ step: 'before the page opens', ...page.snap() });
  openOverview(page);
  steps.push({ step: 'opened, nothing docked', ...page.snap() });
  await page.env.tick(2100);
  steps.push({ step: 'two seconds on: no timer yet', ...page.snap() });
  page.env.close();
  return { steps };
};

for (const count of [1, 2, 3]) {
  SCENARIOS[`dock-${count}`] = async (golden) => {
    const page = await loadDockPage(golden, { sessions: 5 });
    const /** @type {object[]} */ steps = [];
    openOverview(page);
    page.snap();
    for (let i = 0; i < count; i++) {
      // The first by the card's own Split button, the others through the card's menu items.
      if (i === 0) card(page, page.ids[i]).querySelector('.ov-btn-split').click();
      else page.w.overviewSplitMenuItems(sessionOf(page, must(page.ids[i], 'the session')))[0]?.onClick();
      steps.push({ step: `session ${i + 1} docked`, ...page.snap() });
    }
    await page.env.tick(2100);
    steps.push({ step: 'dots and names follow after two seconds', ...page.snap() });
    steps.push({ step: 'docking one already docked', result: page.w.dockInOverview(page.ids[0]), ...page.snap() });
    steps.push({ step: 'docking a closed one', result: page.w.dockInOverview('closed-0000-aaaa-bbbb'), ...page.snap() });
    steps.push({ step: 'docking nothing', result: page.w.dockInOverview(''), ...page.snap() });
    page.env.close();
    return { steps };
  };
}

SCENARIOS['dock-directions'] = async (golden) => {
  const page = await loadDockPage(golden, { sessions: 5 });
  const /** @type {object[]} */ steps = [];
  const { w, doc } = page;
  openOverview(page);
  page.snap();
  // A wide cards area docks beside it; a tall one below.
  w.eval('ovDock').cardsLeaf.getBoundingClientRect = rect(1200, 500);
  w.dockInOverview(page.ids[0]);
  steps.push({ step: 'wide cards area', ...page.snap() });
  w.eval('ovDock').cardsLeaf.getBoundingClientRect = rect(400, 900);
  w.dockInOverview(page.ids[1]);
  steps.push({ step: 'tall cards area', ...page.snap() });
  // A pane's own Split, Split right, Split down.
  dockPane(page, page.ids[0]).getBoundingClientRect = rect(500, 400);
  w.overviewSplitMenuItems(sessionOf(page, page.ids[0]))[0]?.submenu?.[0]?.onClick();
  await page.env.settle();
  steps.push({ step: 'Split of pane 1 (Like this session)', ...page.snap() });
  w.overviewSplitMenuItems(sessionOf(page, page.ids[1]))[1]?.submenu?.[2]?.onClick();
  await page.env.settle();
  steps.push({ step: 'Split right of pane 2 (a claude)', ...page.snap() });
  w.overviewSplitMenuItems(sessionOf(page, page.ids[1]))[2]?.submenu?.[3]?.onClick();
  await page.env.settle();
  steps.push({ step: 'Split down of pane 2 (a terminal)', ...page.snap() });
  doc.querySelector('.ov-dock-pane .tile-btn-split')?.click();
  await page.env.settle();
  steps.push({ step: 'the pane button', ...page.snap() });
  page.env.close();
  return { steps };
};

SCENARIOS['undock'] = async (golden) => {
  const page = await loadDockPage(golden, { sessions: 4 });
  const /** @type {object[]} */ steps = [];
  const { w, ids } = page;
  openOverview(page);
  w.dockInOverview(ids[0]);
  w.dockInOverview(ids[1]);
  w.dockInOverview(ids[2]);
  page.snap();
  dockPane(page, ids[2]).querySelector('.tile-btn-remove').click();
  steps.push({ step: 'Remove from split on pane 3: its card is back', ...page.snap() });
  const menu = w.overviewCardMenuItems(sessionOf(page, ids[1]));
  steps.push({ step: 'the menu of docked 2', menu: menu.map((item) => (item.sep ? '-' : item.label)) });
  menu.find((item) => item.label === 'Remove from split')?.onClick();
  steps.push({ step: 'its Remove from split', ...page.snap() });
  steps.push({ step: 'undocking one not docked', result: w.undockFromOverview(ids[3]), ...page.snap() });
  steps.push({ step: 'the dock menu items of a card', items: w.overviewDockMenuItems(sessionOf(page, ids[3])).length, nothing: w.overviewDockMenuItems(null).length });
  w.undockFromOverview(ids[0]);
  steps.push({ step: 'the last one leaves: no dock', saved: savedDock(page) ?? null, ...page.snap() });
  page.env.close();
  return { steps };
};

SCENARIOS['resize'] = async (golden) => {
  const page = await loadDockPage(golden, { sessions: 4 });
  const /** @type {object[]} */ steps = [];
  const { w, doc } = page;
  openOverview(page);
  w.dockInOverview(page.ids[0]);
  w.dockInOverview(page.ids[1]);
  page.snap();
  const root = doc.querySelector('.ov-body > .tile-root');
  root.getBoundingClientRect = rect(1000, 600);
  const [outer, inner] = doc.querySelectorAll('.ov-body .tile-divider');
  pointer(outer, 'pointerdown', w, { clientX: 500, clientY: 300 });
  steps.push({ step: 'press the outer divider', ...page.snap() });
  pointer(outer, 'pointermove', w, { clientX: 700, clientY: 300 });
  steps.push({ step: 'move it to 70%', ...page.snap() });
  pointer(outer, 'pointermove', w, { clientX: 995, clientY: 300 });
  steps.push({ step: 'past the limit', ...page.snap() });
  pointer(outer, 'pointerup', w, { clientX: 995, clientY: 300 });
  steps.push({ step: 'let go: saved', ...page.snap() });
  pointer(inner, 'pointerdown', w, { clientX: 800, clientY: 300 });
  pointer(inner, 'pointermove', w, { clientX: 400, clientY: 300 });
  pointer(inner, 'pointerup', w, { clientX: 400, clientY: 300 });
  steps.push({ step: 'the inner divider', ...page.snap() });
  pointer(inner, 'pointerdown', w, { clientX: 400, clientY: 300, button: 2 });
  steps.push({ step: 'a right press does nothing', ...page.snap() });
  w.saveOverviewDockRatio(['a'], 0.3);
  steps.push({ step: 'a ratio by path', ...page.snap() });
  page.env.close();
  return { steps };
};

SCENARIOS['maximize'] = async (golden) => {
  const page = await loadDockPage(golden, { sessions: 4 });
  const /** @type {object[]} */ steps = [];
  const { w, doc, ids } = page;
  openOverview(page);
  w.dockInOverview(ids[0]);
  w.dockInOverview(ids[1]);
  page.snap();
  dockPane(page, ids[0]).querySelector('.tile-btn-max').click();
  steps.push({ step: 'maximize pane 1', ...page.snap() });
  mouse(dockPane(page, ids[0]).querySelector('.tile-pane-header'), 'dblclick', w);
  steps.push({ step: 'double-click its header', ...page.snap() });
  steps.push({ step: 'toggle by the page', result: w.toggleOverviewDockZoom(ids[1]), zoomed: w.overviewDockZoomedId(), ...page.snap() });
  key(doc.body, 'Escape', w);
  steps.push({ step: 'Esc puts it back', ...page.snap() });
  steps.push({ step: 'a card cannot toggle the dock', result: w.toggleOverviewDockZoom(ids[2]), ...page.snap() });
  card(page, ids[2]).querySelector('.ov-btn-max').click();
  steps.push({ step: 'maximize a card: the cards area fills the body', ...page.snap() });
  dockPane(page, ids[1]).querySelector('.tile-btn-max').click();
  steps.push({ step: 'maximize a pane: the card goes back first', ...page.snap() });
  w.undockFromOverview(ids[1]);
  steps.push({ step: 'the maximized pane is removed', zoomed: w.overviewDockZoomedId(), ...page.snap() });
  page.env.close();
  return { steps };
};

SCENARIOS['pane-header-states'] = async (golden) => {
  const page = await loadDockPage(golden, { sessions: 4 });
  const /** @type {object[]} */ steps = [];
  const { w, ids, env } = page;
  openOverview(page);
  w.dockInOverview(ids[0]);
  w.dockInOverview(ids[1]);
  w.dockInOverview(ids[2]);
  steps.push({ step: 'three panes', ...page.snap() });
  w.sessionBusyState.set(ids[1], true);
  w.attentionSessions.add(ids[2]);
  w.sessionMap.get(ids[0]).name = 'Renamed';
  w.ideLostSessions.add(ids[0]);
  w.filePanelState.set(ids[0], { mcpActive: true, explorerVisible: true });
  w.currentPanelSessionId = ids[0];
  steps.push({ step: 'states changed, nothing painted yet', ...page.snap() });
  await env.tick(2100);
  steps.push({ step: 'painted by the timer', ...page.snap() });
  w.sessionBusyState.set(ids[1], false);
  await env.emit('onCliBusyState', ids[1], false);
  await env.tick(1);
  steps.push({ step: 'a busy state: that pane painted', ...page.snap() });
  await env.emit('onCliBusyState', ids[3], true);
  await env.tick(1);
  steps.push({ step: 'a busy state of a card: nothing', ...page.snap() });
  dockPane(page, ids[0]).querySelector('.tile-btn-window').click();
  dockPane(page, ids[0]).querySelector('.tile-btn-files')?.click();
  dockPane(page, ids[0]).querySelector('.tile-btn-commands')?.click();
  dockPane(page, ids[1]).querySelector('.tile-btn-improve')?.click();
  dockPane(page, ids[0]).querySelector('.tile-btn-stop')?.click();
  await env.settle();
  steps.push({ step: 'the pane buttons', ...page.snap() });
  w.paintOverviewDockPanes();
  steps.push({ step: 'painted by hand', ...page.snap() });
  page.env.close();
  return { steps };
};

SCENARIOS['focus-and-keys'] = async (golden) => {
  const page = await loadDockPage(golden, { sessions: 4 });
  const /** @type {object[]} */ steps = [];
  const { w, doc, ids } = page;
  openOverview(page);
  w.dockInOverview(ids[0]);
  w.dockInOverview(ids[1]);
  w.dockInOverview(ids[2]);
  page.snap();
  mouse(dockPane(page, ids[1]).querySelector('.tile-pane-body'), 'mousedown', w);
  steps.push({ step: 'press in pane 2', ...page.snap() });
  mouse(dockPane(page, ids[0]).querySelector('.tile-pane-name'), 'mousedown', w);
  steps.push({ step: 'press on header 1', ...page.snap() });
  steps.push({ step: 'the pane of a docked session', same: w.overviewDockPaneOf(ids[0]) === dockPane(page, ids[0]), none: w.overviewDockPaneOf(ids[3]) });
  dockPane(page, ids[2]).querySelector('.xterm-helper-textarea').focus();
  dockPane(page, ids[2])
    .querySelector('.xterm-helper-textarea')
    .dispatchEvent(new w.FocusEvent('focusin', { bubbles: true }));
  steps.push({ step: 'typing in pane 3', ...page.snap() });
  key(doc.body, 'ArrowRight', w, { metaKey: true, altKey: true });
  steps.push({ step: 'Cmd+Alt+Right from the body', ...page.snap() });
  key(dockPane(page, ids[1]).querySelector('.tile-pane-body'), 'ArrowLeft', w, { metaKey: true, altKey: true });
  steps.push({ step: 'Cmd+Alt+Left from pane 2', ...page.snap() });
  key(doc.body, 'ArrowDown', w, { metaKey: true, altKey: true });
  steps.push({ step: 'Cmd+Alt+Down', ...page.snap() });
  key(doc.body, 'ArrowLeft', w, { ctrlKey: true, altKey: true });
  steps.push({ step: 'Ctrl+Alt+Left on a Mac: nothing', ...page.snap() });
  key(doc.getElementById('elsewhere'), 'ArrowLeft', w, { metaKey: true, altKey: true });
  steps.push({ step: 'from a field outside: nothing', ...page.snap() });
  card(page, ids[3])
    .querySelector('.ov-card-header')
    .dispatchEvent(new w.MouseEvent('mousedown', { bubbles: true, cancelable: true, button: 0 }));
  key(doc.body, 'ArrowLeft', w, { metaKey: true, altKey: true });
  steps.push({ step: 'from a card: Cmd+Alt+Left (not a pane)', ...page.snap() });
  w.toggleOverviewDockZoom(ids[0]);
  key(doc.body, 'ArrowRight', w, { metaKey: true, altKey: true });
  steps.push({ step: 'a zoomed pane goes back on a focus key', ...page.snap() });
  page.env.close();
  return { steps };
};

SCENARIOS['menus'] = async (golden) => {
  const page = await loadDockPage(golden, { sessions: 4, running: ['S1-0000-aaaa-bbbb', 'S2-0000-aaaa-bbbb', 'S3-0000-aaaa-bbbb'] });
  const /** @type {object[]} */ steps = [];
  const { w, ids } = page;
  const labels = (/** @type {import('./types').MenuItem[]} */ items) => items.map(menuLabel);
  openOverview(page);
  page.snap();
  steps.push({ step: 'a card (not docked)', items: labels(w.overviewSplitMenuItems(sessionOf(page, ids[0]))) });
  steps.push({ step: 'a closed card', items: labels(w.overviewSplitMenuItems(sessionOf(page, ids[3]))) });
  steps.push({ step: 'no session', items: labels(w.overviewSplitMenuItems(null)), empty: labels(w.overviewSplitMenuItems({})) });
  w.sessionMap.get(ids[1]).archived = true;
  steps.push({ step: 'an archived one', items: labels(w.overviewSplitMenuItems(sessionOf(page, ids[1]))) });
  w.sessionMap.get(ids[1]).archived = false;
  steps.push({ step: 'the whole menu of a card', items: labels(w.overviewCardMenuItems(sessionOf(page, ids[0]))) });
  w.dockInOverview(ids[0]);
  page.snap();
  steps.push({ step: 'a docked pane', items: labels(w.overviewSplitMenuItems(sessionOf(page, ids[0]))), kinds: w.overviewSplitMenuItems(sessionOf(page, ids[0]))[1]?.submenu?.map((i) => (i.sep ? '-' : i.label)) });
  steps.push({ step: 'the whole menu of a docked pane', items: labels(w.overviewCardMenuItems(sessionOf(page, ids[0]))) });
  dockPane(page, ids[0]).querySelector('.tile-btn-more').click();
  steps.push({ step: 'more of the pane', ...page.snap() });
  mouse(dockPane(page, ids[0]).querySelector('.tile-pane-header'), 'contextmenu', w, { clientX: 40, clientY: 50 });
  steps.push({ step: 'right click on its header', ...page.snap() });
  dockPane(page, ids[0]).querySelector('.tile-btn-split').click();
  steps.push({ step: 'the Split button of the pane: its kinds', ...page.snap() });
  w.lastMenu[0]?.onClick();
  await page.env.settle();
  steps.push({ step: 'Like this session', ...page.snap() });
  card(page, ids[1]).querySelector('.ov-btn-more').click();
  steps.push({ step: 'more of a card', ...page.snap() });
  page.env.close();
  return { steps };
};

SCENARIOS['new-split-session'] = async (golden) => {
  const page = await loadDockPage(golden, { sessions: 3 });
  const /** @type {object[]} */ steps = [];
  const { w, ids } = page;
  openOverview(page);
  page.snap();
  const items = w.overviewSplitMenuItems(sessionOf(page, ids[0]));
  const kinds = items[1]?.submenu;
  kinds?.[0]?.onClick();
  await page.env.settle();
  steps.push({ step: 'New split session, like this one: docked beside the cards', ...page.snap() });
  kinds?.[5]?.onClick();
  await page.env.settle();
  steps.push({ step: 'a terminal', ...page.snap() });
  kinds?.[3]?.onClick();
  await page.env.settle();
  steps.push({ step: 'a codex', ...page.snap() });
  steps.push({
    step: 'a split of a session that left',
    placed: (() => {
      w.placeInOverviewDock(ids[1])('N9-0000-aaaa-bbbb');
      return true;
    })(),
    ...page.snap(),
  });
  const place = w.placeInOverviewDock(ids[0], 'down');
  place(ids[2]);
  steps.push({ step: 'placing a session already docked, and one that is not open', ...page.snap() });
  place('');
  place(undefined);
  steps.push({ step: 'placing nothing', ...page.snap() });
  page.env.close();
  return { steps };
};

SCENARIOS['saved-dock-and-prune'] = async (golden) => {
  const ids = sessionIds(5);
  const tree = { split: 'row', ratio: 0.4, a: { session: ids[0] }, b: { split: 'col', ratio: 0.5, a: { session: ids[1] }, b: { cards: true } } };
  const page = await loadDockPage(golden, {
    sessions: 5,
    running: [ids[0], ids[2], ids[3], ids[4]],
    localStorage: { 'overview.prefs.v1': JSON.stringify({ dock: tree, layout: { mode: 'grid-fit', cols: 2, rows: 2 } }) },
  });
  const /** @type {object[]} */ steps = [];
  const { w, env } = page;
  openOverview(page);
  steps.push({ step: 'opened with a saved dock: 2 is not open, so it left', ...page.snap() });
  w.openSessions.delete(ids[0]);
  w.activePtyIds.delete(ids[0]);
  page.doc.querySelector(`.terminal-container[data-session-id="${ids[0]}"]`).remove();
  w.refreshSessionOverview();
  steps.push({ step: 'session 1 stopped: its pane left', ...page.snap() });
  // A session resuming for the page stays docked while its terminal is on its way.
  w.dockInOverview(ids[2]);
  w.openSessions.delete(ids[2]);
  w.overviewAdopt(ids[2]);
  w.refreshSessionOverview();
  steps.push({ step: 'a docked one resuming (adopted) stays', ...page.snap() });
  w.openSessions.set(ids[2], { session: w.sessionMap.get(ids[2]), element: page.doc.querySelector(`.terminal-container[data-session-id="${ids[2]}"]`), closed: false, terminal: { focus() {} } });
  w.refreshSessionOverview();
  steps.push({ step: 'its terminal is back', ...page.snap() });
  steps.push({ step: 'the dock value and tree', value: w.overviewDockValue(), dock: w.overviewDock(), docked: [w.isOverviewDocked(ids[2]), w.isOverviewDocked(ids[3]), w.isOverviewDocked(''), w.isOverviewDocked(undefined)] });
  steps.push({ step: 'saveOverviewDock(null)', result: w.saveOverviewDock(null), ...page.snap() });
  steps.push({ step: 'saveOverviewDock of junk', result: w.saveOverviewDock({ nonsense: true }), ...page.snap() });
  env.close();
  return { steps };
};

SCENARIOS['bad-saved-dock'] = async (golden) => {
  const /** @type {object[]} */ results = [];
  for (const [name, dock] of Object.entries({ string: 'x', number: 5, array: [1], 'no session': { split: 'row', ratio: 0.5, a: { cards: true }, b: { cards: true } }, 'project map': { projects: { p1: { session: 'S1-0000-aaaa-bbbb' } } } })) {
    const page = await loadDockPage(golden, { sessions: 2, localStorage: { 'overview.prefs.v1': JSON.stringify({ dock }) } });
    openOverview(page);
    results.push({ name, ...page.snap() });
    page.env.close();
  }
  return { results };
};

SCENARIOS['rekey'] = async (golden) => {
  const page = await loadDockPage(golden, { sessions: 4 });
  const /** @type {object[]} */ steps = [];
  const { w, ids, env } = page;
  openOverview(page);
  w.dockInOverview(ids[0]);
  w.dockInOverview(ids[1]);
  dockPane(page, ids[1]).querySelector('.tile-btn-max').click();
  page.snap();
  // Codex's real id arrives for the maximized pane.
  const real = 'R2-1111-cccc-dddd';
  w.sessionMap.set(real, { ...w.sessionMap.get(ids[1]), sessionId: real });
  w.openSessions.set(real, w.openSessions.get(ids[1]));
  await env.emit('onSessionDetected', ids[1], real);
  steps.push({ step: 'detected, right away', ...page.snap() });
  await env.tick(1);
  steps.push({ step: 'a tick later: the page is drawn again', ...page.snap() });
  w.openSessions.delete(ids[1]);
  w.sessionMap.delete(ids[1]);
  await env.tick(40);
  steps.push({ step: 'after the refresh', ...page.snap() });
  // A fork's new id for a card (not docked): nothing.
  await env.emit('onSessionForked', ids[3], 'F4-2222-eeee-ffff');
  await env.tick(1);
  steps.push({ step: 'a card forked: nothing for the dock', ...page.snap() });
  await env.emit('onSessionForked', ids[0], 'F1-3333-eeee-ffff');
  steps.push({ step: 'a docked session forked', ...page.snap() });
  await env.emit('onSessionDetected', ids[0], ids[0]);
  await env.emit('onSessionDetected', real, '');
  await env.emit('onSessionDetected', real, null);
  steps.push({ step: 'no change, no new id', ...page.snap() });
  steps.push({ step: 'rekey by hand', result: w.rekeyOverviewDock('F1-3333-eeee-ffff', 'G1-4444-eeee-ffff'), ...page.snap() });
  page.env.close();
  return { steps };
};

SCENARIOS['close-and-reopen'] = async (golden) => {
  const page = await loadDockPage(golden, { sessions: 4 });
  const /** @type {object[]} */ steps = [];
  const { w, ids, env } = page;
  openOverview(page);
  w.dockInOverview(ids[0]);
  w.dockInOverview(ids[1]);
  await env.tick(2100);
  steps.push({ step: 'two docked, the timer on', ...page.snap() });
  w.closeSessionOverview('page');
  steps.push({ step: 'closed: the terminals are back in #terminals', ...page.snap() });
  key(page.doc.body, 'ArrowRight', w, { metaKey: true, altKey: true });
  await env.tick(5000);
  steps.push({ step: 'no timer, no key', ...page.snap() });
  openOverview(page);
  steps.push({ step: 'reopened: the saved dock is drawn', ...page.snap() });
  w.unmountOverviewDock();
  steps.push({ step: 'unmounted by hand', ...page.snap() });
  steps.push({ step: 'drawing and painting while unmounted', draw: w.drawOverviewDock(), paint: w.paintOverviewDock(), zoom: w.toggleOverviewDockZoom(ids[0]), zoomed: w.overviewDockZoomedId() });
  page.env.close();
  return { steps };
};

SCENARIOS['terminal-removed'] = async (golden) => {
  const page = await loadDockPage(golden, { sessions: 3 });
  const /** @type {object[]} */ steps = [];
  const { w, ids, env } = page;
  openOverview(page);
  w.dockInOverview(ids[0]);
  w.dockInOverview(ids[1]);
  page.snap();
  // destroySession: the terminal leaves its pane and the session leaves the page.
  const entry = w.openSessions.get(ids[0]);
  w.openSessions.delete(ids[0]);
  w.activePtyIds.delete(ids[0]);
  entry.element.remove();
  await env.settle();
  steps.push({ step: 'the terminal left its pane', ...page.snap() });
  await env.tick(40);
  steps.push({ step: 'the page was drawn again', ...page.snap() });
  // Terminals moved by the page itself are not news.
  w.dockInOverview(ids[2]);
  await env.settle();
  await env.tick(40);
  steps.push({ step: "a move of the page's own", ...page.snap() });
  page.env.close();
  return { steps };
};

SCENARIOS['project-cards'] = async (golden) => {
  const page = await loadDockPage(golden, { sessions: 4 });
  const /** @type {object[]} */ steps = [];
  const { w, ids, env } = page;
  const project = { id: 'p1', name: 'Demo' };
  w.projectForSession = () => ({ project });
  w.openSessionOverview({ projectId: 'p1' });
  steps.push({ step: "a project's cards", ...page.snap() });
  w.dockInOverview(ids[0]);
  w.dockInOverview(ids[1]);
  steps.push({ step: 'two docked in the project', scope: w.overviewProjectScope(), value: w.overviewDockValue(), ...page.snap() });
  steps.push({ step: 'the saved shape', saved: savedDock(page) ?? null, project: savedDock(page, 'overview.prefs.project.v1') ?? null });
  w.undockFromOverview(ids[0]);
  w.undockFromOverview(ids[1]);
  steps.push({ step: 'all removed: no dock', ...page.snap() });
  w.dockInOverview(ids[2]);
  w.closeSessionOverview('page');
  w.openSessionOverview();
  steps.push({ step: "the page's own scope: no dock there", ...page.snap() });
  w.dockInOverview(ids[3]);
  steps.push({ step: 'docked on the page', saved: savedDock(page) ?? null, ...page.snap() });
  env.close();
  return { steps };
};

SCENARIOS['unavailable'] = async (golden) => {
  const page = await loadDockPage(golden, { sessions: 3, extra: { PROJECT_WINDOW: { id: 'p1' } } });
  const /** @type {object[]} */ steps = [];
  const { w, ids, env } = page;
  w.openSessionOverview();
  steps.push({ step: 'a project window: the page does not open', ...page.snap() });
  w.dockInOverview(ids[0]);
  steps.push({ step: 'docking without the page', ...page.snap() });
  await env.emit('onSessionDetected', ids[0], 'R1-1111-cccc-dddd');
  await env.emit('onSessionForked', ids[0], 'F1-1111-cccc-dddd');
  await env.emit('onCliBusyState', ids[0], true);
  await env.tick(1);
  steps.push({ step: 'events are not followed', ...page.snap() });
  env.close();
  return { steps };
};

module.exports = { SCENARIOS, GOLDENS, loadDockPage, legacyDock };
