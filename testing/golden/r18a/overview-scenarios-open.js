// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// @ts-check
'use strict';
// The Session Overview: open, close, toggle, statuses, selection.
// Part of overview-scenarios.js, which says what these scenarios drive and loads them in order.
const { SCENARIOS, run, saved } = require('./overview-scenarios-base');
const { mouse, key } = require('./overview-page');
/** @typedef {Awaited<ReturnType<typeof import('./overview-page').loadOverviewPage>>} OverviewPage */

// ---- Open, close, toggle ----

SCENARIOS['load'] = (golden) =>
  run(golden, { sessions: 2, keepLoad: true }, async (page, add) => {
    add("the page loaded: what the scripts called at load, and the Sessions tab's sidebar");
    add('the globals the other scripts use', {
      names: [
        'openSessionOverview',
        'closeSessionOverview',
        'toggleSessionOverview',
        'refreshSessionOverview',
        'isSessionOverviewOpen',
        'setOverviewPrefs',
        'ensureOverviewPrefs',
        'overviewPrefsKey',
        'overviewProjectScope',
        'overviewAppliedPrefs',
        'overviewLastResults',
        'reopenCoveredOverview',
        'onAppRestored',
        'overviewAdopt',
        'overviewFocus',
        'selectOverviewCard',
        'toggleOverviewMaximize',
        'overviewCardMenuItems',
        'fillOverviewCardHeader',
        'overviewHeaderButton',
        'noteNewTerminals',
        'scheduleOverviewRefresh',
        'overviewFolderOf',
        'overviewFolderLabel',
        'overviewProjectOf',
        'overviewSessions',
        'drawOverviewCards',
        'turnOverviewPage',
        'layoutSessionOverview',
        'openSessionNormally',
        'sessionOverviewUnavailable',
        'overviewOwnsSessionsTab',
        'setOverviewScope',
        'mountSessionOverview',
        'unmountSessionOverview',
        'onOverviewKeydown',
        'navigateOverview',
        'cycleOverview',
        'overviewMaximizedId',
        'overviewHolderOf',
        'overviewCurrentCard',
        'overviewContext',
        'renderSessionOverview',
        'drawOverviewHeader',
        'overviewFilterChips',
        'ensureOverviewGroup',
        'toggleOverviewGroup',
        'ensureOverviewCard',
        'releaseOverviewCard',
        'buildOverviewCard',
        'placeOverviewNode',
        'mergeOverviewPrefs',
        'OV_WORKTREE_PATH',
        'OV_GAP',
        'OV_GROUP_GAP',
        'OV_REFRESH_MS',
        'OV_MIN_CARD_HEIGHT',
        'OV_ICONS',
        'ovState',
        'ovScopes',
        'overviewPrefs',
        'overviewScope',
        'overviewLifecycle',
        'sessionOverviewReady',
      ].map((name) => `${name}: ${page.w.eval('typeof ' + name)}`),
      initial: page.w.eval('JSON.stringify({ prefs: overviewPrefs, scope: overviewScope, lifecycle: overviewLifecycle, ready: sessionOverviewReady, scopes: ovScopes })'),
    });
  });

SCENARIOS['lifecycle-0'] = (golden) =>
  run(golden, { sessions: 0, ready: true }, async (page, add) => {
    const { w, env } = page;
    add('loaded, nothing open');
    w.openSessionOverview();
    await env.settle();
    add('opened with no session');
    w.openSessionOverview();
    add('opened again: nothing changes');
    w.closeSessionOverview('page');
    add('closed by another page (the Sessions tab: covered)');
    w.reopenCoveredOverview();
    add('reopened as covered');
    w.closeSessionOverview('session');
    add('closed for a session');
    w.reopenCoveredOverview();
    add('nothing covered now');
    w.toggleSessionOverview();
    await env.settle();
    add('toggled on: the Sessions tab clicked, the page opens');
    w.toggleSessionOverview();
    await env.settle();
    add('toggled off with no session in focus: the Projects tab');
  });

SCENARIOS['lifecycle-1'] = (golden) =>
  run(golden, { sessions: 1, ready: true }, async (page, add) => {
    const { w, env, ids } = page;
    w.activeSessionId = ids[0];
    w.openSessionOverview();
    add('opened with the session in focus');
    await env.tick(20);
    add('a frame later: its card takes the focus');
    w.closeSessionOverview('page');
    add('closed by another page: terminal back in #terminals');
    w.openSessionOverview();
    await env.tick(20);
    add('opened again');
    w.closeSessionOverview('session');
    add('closed for a session');
    w.activeTab = 'projects';
    w.openSessionOverview();
    add('opened from the Projects tab');
    w.closeSessionOverview('page');
    add('closed from the Projects tab: not covered');
  });

SCENARIOS['lifecycle-3'] = (golden) =>
  run(golden, { sessions: 3, ready: true }, async (page, add) => {
    const { w, env, ids } = page;
    add('before');
    w.openSessionOverview();
    add('opened');
    w.activeSessionId = ids[1];
    w.toggleSessionOverview();
    await env.settle();
    add('toggled off with a session in focus: it opens in its project (Projects tab, session shown)');
    w.toggleSessionOverview();
    await env.settle();
    add('toggled on from the Projects tab');
    w.closeSessionOverview('page');
    w.closeSessionOverview('page');
    add('closed twice');
    w.refreshSessionOverview();
    add('refresh while closed does nothing');
    add('last results while closed', { results: w.overviewLastResults() });
  });

SCENARIOS['lifecycle-12'] = (golden) =>
  run(golden, { sessions: 12, ready: true }, async (page, add) => {
    const { w, env, ids } = page;
    w.activeSessionId = ids[7];
    w.openSessionOverview();
    add('opened with 12 sessions: 4 a page, the page of the session in focus');
    await env.tick(20);
    add('a frame later');
    w.closeSessionOverview('page');
    add('closed: every terminal back');
    w.activeSessionId = ids[0];
    w.openSessionOverview();
    add('opened again on the first page');
    w.closeSessionOverview('session');
  });

// ---- Statuses ----

SCENARIOS['statuses'] = (golden) =>
  run(
    golden,
    {
      sessions: 6,
      ready: true,
      state: (i) => {
        const /** @type {import('./types').SessionState[]} */ states = ['running', 'busy', 'attention', 'ready', 'stopped', 'closed'];
        return states[i] ?? 'closed';
      },
      localStorage: saved({ includeClosed: true, layout: { mode: 'grid-down', cols: 3, rows: 2 } }),
    },
    async (page, add) => {
      const { w, env, ids } = page;
      w.openSessionOverview();
      add('running, busy, needs input, response ready, stopped (exit banner) and closed');
      add('the model counts', { results: w.overviewLastResults() });
      w.__setState(ids[0], 'stopped');
      w.refreshSessionOverview();
      add('the first one stopped');
      w.__setState(ids[4], 'busy');
      w.refreshSessionOverview({ resort: true });
      add('the stopped one runs again, re-sorted');
      for (const status of ['running', 'attention', 'stopped', 'all']) {
        w.setOverviewPrefs({ filters: { status } });
        await env.settle();
        add(`status filter ${status}`);
      }
      w.setOverviewPrefs({ includeClosed: false });
      add('closed sessions left out');
    },
  );

// ---- Selection ----

SCENARIOS['select-click'] = (golden) =>
  run(golden, { sessions: 4, ready: true }, async (page, add) => {
    const { w, doc, env, ids, card } = page;
    w.openSessionOverview();
    page.snap();
    const header = (/** @type {string} */ id) => card(id).querySelector('.ov-card-header');
    mouse(header(ids[1]), 'mousedown', w);
    await env.settle();
    add('press on the header of card 2: it takes the session in focus');
    mouse(card(ids[2]).querySelector('.grid-card-footer'), 'mousedown', w);
    add('press on the footer of card 3');
    mouse(header(ids[3]), 'mousedown', w, { button: 2 });
    add('a right button press does nothing');
    mouse(card(ids[3]).querySelector('.ov-btn-max'), 'mousedown', w);
    add('a press on a button does nothing');
    const textarea = card(ids[0]).querySelector('.xterm-helper-textarea');
    textarea.focus();
    await env.settle();
    add('typing into the terminal of card 1 makes it the session in focus');
    mouse(header(ids[2]), 'dblclick', w);
    await env.settle();
    add('double click on the header of card 3 opens the session normally');
    w.openSessionOverview();
    w.activeSessionId = null;
    header(ids[1]).dispatchEvent(new w.MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: 12, clientY: 34 }));
    add('right click on a header: the card menu at the pointer');
    card(ids[1]).querySelector('.ov-btn-more').click();
    add('the card ⋯ opens the same menu under the button');
    card(ids[0]).querySelector('.grid-card-stop-btn').click();
    card(ids[0]).querySelector('.ov-btn-window').click();
    card(ids[3]).querySelector('.ov-btn-split').click();
    add('Stop and Open in new window (card 1), Split (card 4: docked)');
    card(ids[0]).querySelector('.grid-card-commands-btn').click();
    card(ids[1]).querySelector('.grid-card-improve-btn').click();
    add('Commands (card 1) and Improve prompt (card 2)');
    card(ids[0]).querySelector('.grid-card-commands-btn').click();
    add('Commands again');
    w.selectOverviewCard(ids[2], { focusTerminal: false });
    add('selected without the terminal');
    w.selectOverviewCard('nope');
    add('selecting an unknown session does nothing', { doc: !!doc });
  });

/** A grid of cards at known places: `cols` columns (the page's getBoundingClientRect stand-in). */
function arrange(/** @type {OverviewPage} */ page, /** @type {number} */ cols) {
  page.geometry.cols = cols;
}

SCENARIOS['select-keys'] = (golden) =>
  run(
    golden,
    {
      sessions: 6,
      ready: true,
      state: () => 'running',
      localStorage: saved({ layout: { mode: 'grid-down', cols: 3, rows: 2 } }),
    },
    async (page, add) => {
      const { w, doc, env, ids } = page;
      arrange(page, 3);
      w.activeSessionId = ids[0];
      w.openSessionOverview();
      await env.tick(20);
      page.snap();
      const meta = { metaKey: true };
      const press = async (/** @type {string} */ name, /** @type {string} */ keyName, /** @type {KeyboardEventInit} */ mods, /** @type {EventTarget} */ target = doc.body) => {
        const event = key(target, keyName, w, mods);
        await env.settle();
        add(name, { defaultPrevented: event.defaultPrevented });
      };
      await press('Cmd+Right', 'ArrowRight', meta);
      await press('Cmd+Down', 'ArrowDown', meta);
      await press('Cmd+Left', 'ArrowLeft', meta);
      await press('Cmd+Up', 'ArrowUp', meta);
      await press('Cmd+Up at the top: nothing further', 'ArrowUp', meta);
      await press('Cmd+Shift+] cycles on', 'BracketRight', { ...meta, shiftKey: true, code: 'BracketRight' });
      await press('Cmd+Shift+] again', 'BracketRight', { ...meta, shiftKey: true, code: 'BracketRight' });
      await press('Cmd+Shift+[ cycles back', 'BracketLeft', { ...meta, shiftKey: true, code: 'BracketLeft' });
      await press('Ctrl+Right is not the Mac modifier', 'ArrowRight', { ctrlKey: true });
      await press('Cmd+Alt+Right is left alone', 'ArrowRight', { metaKey: true, altKey: true });
      await press('Arrow alone is left alone', 'ArrowRight', {});
      await press('Cmd+Right in a text field keeps its cursor', 'ArrowRight', meta, doc.getElementById('elsewhere'));
      await press('Cmd+Right in a terminal moves the cards', 'ArrowRight', meta, doc.querySelector('.ov-card .xterm-helper-textarea'));
      w.activeSessionId = null;
      w.document.activeElement?.blur?.();
      await press('Cmd+Right with no card in focus goes to the first', 'ArrowRight', meta);
      // The last card, then past the end with the keys.
      w.overviewFocus(ids[5]);
      await press('Cmd+Shift+] from the last card wraps to the first', 'BracketRight', { ...meta, shiftKey: true, code: 'BracketRight' });
      w.overviewFocus(ids[0]);
      await press('Cmd+Shift+[ from the first wraps to the last', 'BracketLeft', { ...meta, shiftKey: true, code: 'BracketLeft' });
      w.closeSessionOverview('page');
      await press('keys do nothing once the page is closed', 'ArrowRight', meta);
    },
  );

SCENARIOS['select-keys-pages'] = (golden) =>
  run(
    golden,
    {
      sessions: 5,
      ready: true,
      state: () => 'running',
      localStorage: saved({ layout: { mode: 'grid-fit', cols: 2, rows: 2 } }),
    },
    async (page, add) => {
      const { w, doc, env, ids } = page;
      arrange(page, 2);
      w.activeSessionId = ids[3];
      w.openSessionOverview();
      await env.tick(20);
      add('opened on the page of card 4 (the last of page 1)');
      const meta = { metaKey: true };
      key(doc.body, 'ArrowRight', w, meta);
      await env.settle();
      add('Cmd+Right past the edge: the next page, its first card');
      key(doc.body, 'ArrowLeft', w, meta);
      await env.settle();
      add('Cmd+Left from the first card of page 2: the previous page, its last card');
      w.overviewFocus(ids[4]);
      add('overviewFocus turns to the page of a card');
      key(doc.body, 'ArrowDown', w, meta);
      await env.settle();
      add('Cmd+Down past the last page: nothing');
    },
  );
