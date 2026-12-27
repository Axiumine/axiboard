// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// @ts-check
'use strict';
// The closed cards of the Session Overview: resume, menus, focus and keys, pruning and unmounting.
// Part of closed-scenarios.js, which says what these scenarios drive and loads it after its own.
const { SCENARIOS, closedOpts, run, closedObserver, seen, observed, previews, drawn, previewApi } = require('./closed-scenarios-base');
const { mouse, key } = require('../r18a/overview-page');
const { saved, must } = require('./common');

// ---- Resume ----

SCENARIOS['resume'] = (golden) => {
  /** @type {Array<(value?: undefined) => void>} */
  const opening = [];
  const resolveNext = () => {
    const resolve = opening.shift();
    if (resolve) resolve();
  };
  return run(golden, closedOpts({ sessions: 3, visibleCount: 10, results: previewApi([]) }), async (page, add) => {
    const { w, doc, env, ids, log } = page;
    w.openSession = (s) => {
      log.push(`openSession ${page.short(s.sessionId)}`);
      return new w.Promise((resolve) => opening.push(resolve));
    };
    w.openSessionOverview();
    await env.settle();
    page.snap();
    const button = (/** @type {string} */ id) => page.card(id).querySelector('.ov-resume-btn');
    button(must(ids[1])).click();
    await env.settle();
    add('Resume: the session is adopted, its button disabled, openSession called');
    button(must(ids[1])).click();
    page.card(must(ids[1])).dispatchEvent(new w.KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true }));
    add('Resume again while it opens, and Enter on the card: nothing more');
    await env.settle();
    resolveNext();
    await env.settle();
    add('opened (the stand-in opens nothing): not adopted any more, the button is back');
    const textarea = doc.createElement('textarea');
    page.card(must(ids[0])).appendChild(textarea);
    page.card(must(ids[0])).dispatchEvent(new w.KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true }));
    await env.settle();
    add('Enter on the card itself resumes it');
    resolveNext();
    await env.settle();
    page.card(must(ids[2])).dispatchEvent(new w.KeyboardEvent('keydown', { key: 'a', bubbles: true, cancelable: true }));
    textarea.dispatchEvent(new w.KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true }));
    add('another key, or Enter from a child: nothing');
    w.closeSessionOverview('page');
    add('the page closed');
  });
};

SCENARIOS['resume-fails'] = (golden) =>
  run(golden, closedOpts({ sessions: 2, visibleCount: 10 }), async (page, add) => {
    const { w, env, ids, log } = page;
    w.openSession = (s) => {
      log.push(`openSession ${page.short(s.sessionId)}`);
      return Promise.reject(new Error('cannot open'));
    };
    w.openSessionOverview();
    await env.settle();
    page.snap();
    page.card(must(ids[0])).querySelector('.ov-resume-btn').click();
    await env.settle();
    add('a session that does not open: warned, not left adopted, the button back', { console: env.console.splice(0) });
  });

SCENARIOS['resume-opens-live'] = (golden) =>
  run(golden, closedOpts({ sessions: 3, visibleCount: 10, results: previewApi([]) }), async (page, add) => {
    const { w, env, ids, log } = page;
    w.openSession = async (session) => {
      log.push(`openSession ${page.short(session.sessionId)}`);
      w.__openTerminal(session.sessionId, session);
      w.activePtyIds.add(session.sessionId);
      w.showSession(session.sessionId);
    };
    w.openSessionOverview();
    await env.settle();
    page.snap();
    page.card(must(ids[1])).querySelector('.ov-resume-btn').click();
    await env.settle();
    await env.tick(50);
    add("Resume: the session opens inside the page, its live card takes the closed card's place", { drawn: drawn(page) });
    page.card(must(ids[2])).dispatchEvent(new w.KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true }));
    await env.settle();
    await env.tick(50);
    add('Enter on another closed card does the same', { drawn: drawn(page) });
  });

SCENARIOS['resume-closed-page'] = (golden) =>
  run(golden, closedOpts({ sessions: 2, visibleCount: 10 }), async (page, add) => {
    const { w, env, ids, log } = page;
    w.openSessionOverview();
    await env.settle();
    const card = page.card(must(ids[0]));
    const button = card.querySelector('.ov-resume-btn');
    w.closeSessionOverview('page');
    button.click();
    await env.settle();
    add('a card of a page that closed: Resume does nothing', { log: log.slice() });
  });

// ---- Menus ----

SCENARIOS['menus'] = (golden) =>
  run(golden, closedOpts({ sessions: 3, visibleCount: 10, results: previewApi([]) }), async (page, add) => {
    const { w, env, ids } = page;
    w.openSessionOverview();
    await env.settle();
    page.snap();
    const labels = (/** @type {import('./types').MenuItem[]} */ items) => items.map((i) => (i.sep ? '-' : i.label));
    page.card(must(ids[1])).querySelector('.ov-btn-more').click();
    add("⋯: Resume, a separator, the session's own items but the splits", { labels: labels(w.lastMenu) });
    page.card(must(ids[1])).dispatchEvent(new w.MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: 15, clientY: 25 }));
    add('right click: the same menu at the pointer', { labels: labels(w.lastMenu) });
    must(w.lastMenu[0]).onClick();
    await env.settle();
    add("the menu's Resume");
    w.setOverviewSearch({ query: 'x', ids: new w.Set(ids) });
    await env.settle();
    page.card(must(ids[2])).querySelector('.ov-btn-more').click();
    add('during a search: "Leave out of this search" last', { labels: labels(w.lastMenu) });
    w.sessionMap.delete(must(ids[0]));
    page.card(must(ids[0])).querySelector('.ov-btn-more').click();
    add("a session the app forgot: the menu is of the card's session", { labels: labels(w.lastMenu) });
  });

SCENARIOS['earlier'] = (golden) =>
  run(golden, closedOpts({ sessions: 5, visibleCount: 10, results: previewApi([]) }), async (page, add) => {
    const { w, env, ids, log } = page;
    // Sessions 1, 2, 3 are one conversation (a slug); 4 and 5 are their own.
    for (const i of [0, 1, 2]) must(w.sessionMap.get(must(ids[i]))).slug = 'refactor-the-list';
    w.openSessionOverview();
    await env.settle();
    add('one card for the three sessions of a slug: "+2 earlier"', { drawn: drawn(page) });
    const labels = (/** @type {import('./types').MenuItem[]} */ items) =>
      items.map((i) => {
        if (i.sep) return '-';
        const hint = i.hint ? ` (${i.hint})` : '';
        return `${i.label}${hint}`;
      });
    page.card(must(ids[0])).querySelector('.ov-earlier-btn').click();
    add('"+2 earlier": the earlier ones, newest first, each with its date', { labels: labels(w.lastMenu) });
    must(w.lastMenu[0]).onClick();
    await env.settle();
    add('an earlier session resumed here', { log: log.slice() });
    w.setOverviewSearch({ query: 'x', ids: new w.Set([must(ids[0]), must(ids[1]), must(ids[2])]) });
    await env.settle();
    page.card(must(ids[0])).querySelector('.ov-btn-more').click();
    add('a search: leaving the card out leaves out its earlier sessions too', { labels: labels(w.lastMenu) });
    must(w.lastMenu.find((i) => i.label === 'Leave out of this search')).onClick();
    await env.settle();
    add('left out', { drawn: drawn(page) });
  });

// ---- Focus and keys ----

SCENARIOS['focus-keys'] = (golden) =>
  run(
    golden,
    closedOpts({
      sessions: 6,
      visibleCount: 10,
      state: (/** @type {number} */ i) => (i < 2 ? 'running' : 'closed'),
      results: previewApi([]),
      localStorage: saved({ includeClosed: true, layout: { mode: 'grid-down', cols: 3, rows: 2 } }),
    }),
    async (page, add) => {
      const { w, doc, env, ids } = page;
      page.geometry.cols = 3;
      w.activeSessionId = must(ids[0]);
      w.openSessionOverview();
      await env.tick(20);
      page.snap();
      w.overviewFocus(must(ids[3]));
      add('overviewFocus of a closed session: its card has the keyboard focus (the live cards stop looking focused)');
      w.overviewFocus('nobody');
      add('overviewFocus of an unknown session');
      const meta = { metaKey: true };
      const press = async (/** @type {string} */ name, /** @type {string} */ keyName, /** @type {KeyboardEventInit} */ mods) => {
        /** @type {KeyboardEvent} */ const event = key(doc.body, keyName, w, mods);
        await env.settle();
        add(name, { defaultPrevented: event.defaultPrevented });
      };
      await press('Cmd+Right moves on to the next closed card', 'ArrowRight', meta);
      await press('Cmd+Down', 'ArrowDown', meta);
      await press('Cmd+Left', 'ArrowLeft', meta);
      await press('Cmd+Shift+] cycles', 'BracketRight', { ...meta, shiftKey: true, code: 'BracketRight' });
      mouse(page.card(must(ids[4])), 'mousedown', w);
      page.card(must(ids[4])).focus();
      add('a click focuses the card: the live cards stop looking focused');
      w.closeSessionOverview('page');
      add('closed: no card to focus');
    },
  );

SCENARIOS['focus-closed-card-gone'] = (golden) =>
  run(golden, closedOpts({ sessions: 3, visibleCount: 10 }), async (page, add) => {
    const { w, env, ids } = page;
    w.openSessionOverview();
    await env.settle();
    page.snap();
    w.overviewFocus(must(ids[1]));
    add('a closed card focused');
    w.setOverviewPrefs({ includeClosed: false });
    await env.settle();
    w.overviewFocus(must(ids[1]));
    add('Include closed off: nothing to focus', { drawn: drawn(page) });
  });

// ---- Pruning and unmounting ----

SCENARIOS['prune'] = (golden) =>
  run(golden, closedOpts({ sessions: 6, visibleCount: 3, results: previewApi([]) }), async (page, add) => {
    const { w, env, ids } = page;
    w.openSessionOverview();
    await env.settle();
    seen(page, ids.slice(0, 3));
    await env.tick(60);
    add('three closed cards and "+ 3 older"', { drawn: drawn(page), previews: previews(page) });
    const gone = page.card(must(ids[1]));
    w.sessionMap.delete(must(ids[1]));
    const second = must(w.cachedAllProjects.find((f) => f.sessions.some((s) => s.sessionId === must(ids[1]))));
    second.sessions = second.sessions.filter((s) => s.sessionId !== must(ids[1]));
    w.refreshSessionOverview();
    await env.settle();
    add('a closed session the app forgot: its card is pruned, another comes up', { drawn: drawn(page) });
    observed(page, [gone]);
    add('the observer still names the pruned card: nothing happens');
    w.setOverviewPrefs({ filters: { status: 'running' } });
    await env.settle();
    add('a filter that hides every closed session: all pruned, with the "+ N older" card', { drawn: drawn(page) });
  });

SCENARIOS['unmount'] = (golden) =>
  run(golden, closedOpts({ sessions: 4, visibleCount: 10, results: previewApi([]) }), async (page, add) => {
    const { w, doc, env, ids } = page;
    w.openSessionOverview();
    await env.settle();
    const first = closedObserver(page);
    seen(page, ids);
    add('before the preview delay is over', { drawn: drawn(page) });
    w.closeSessionOverview('page');
    await env.tick(1000);
    add('closed before the delay: no call is made', { drawn: drawn(page), cards: doc.querySelectorAll('.ov-card').length });
    w.openSessionOverview();
    await env.settle();
    const second = closedObserver(page);
    add('opened again: a new observer', { sameObserver: first === second, drawn: drawn(page) });
    seen(page, ids);
    await env.tick(60);
    add('asked now', { previews: previews(page) });
    w.closeSessionOverview('page');
    w.closeSessionOverview('page');
    add('closed twice', { drawn: drawn(page) });
  });
