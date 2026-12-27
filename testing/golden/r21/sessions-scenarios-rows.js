// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// @ts-check
'use strict';
// The sidebar's sessions: states, filters, order and what is kept, the stars, the handlers of a row.
// Part of sessions-scenarios.js, which says what these scenarios drive and loads them in order.
const { SCENARIOS, run, call, ALPHA, BETA, GAMMA, sess, twoFolders } = require('./sessions-scenarios-base');
const { makeFolder, iso, DAY } = require('./sessions-page');

// ---- states ----

SCENARIOS['states'] = (golden) =>
  run(
    golden,
    {
      folders: [
        makeFolder(ALPHA, [
          sess(ALPHA, 'r1', { modified: iso(1), name: 'Running' }),
          sess(ALPHA, 'r2', { modified: iso(2), name: 'Busy' }),
          sess(ALPHA, 'r3', { modified: iso(3), name: 'Needs you' }),
          sess(ALPHA, 'r4', { modified: iso(4), name: 'Response ready' }),
          sess(ALPHA, 'r5', { modified: iso(5), name: 'Pending' }),
          sess(ALPHA, 'r6', { modified: iso(6), name: 'Pending, exited' }),
          sess(ALPHA, 'r7', { modified: iso(7), name: 'Stopped, needs you' }),
          sess(ALPHA, 'r8', { modified: iso(8), name: 'Archived', archived: 1 }),
          sess(ALPHA, 'r9', { modified: iso(9), name: 'Subagent' }),
          sess(ALPHA, 'r10', { modified: iso(10), name: 'Codex', runtime: 'codex' }),
          sess(ALPHA, 'r11', { modified: iso(11), name: 'OpenCode', runtime: 'opencode' }),
          sess(ALPHA, 'r12', { modified: iso(12), name: 'Terminal', type: 'terminal' }),
          sess(ALPHA, 'r13', { modified: iso(13), name: 'Scheduled', scheduleId: 'sc1' }),
          sess(ALPHA, 'r14', { modified: iso(14), name: 'Launcher' }),
          sess(ALPHA, 'r15', { modified: iso(15), name: 'Dismissible' }),
          sess(ALPHA, 'r16', { modified: iso(16), name: 'Memory hog' }),
        ]),
      ],
      states: { r1: 'running', r2: 'busy', r3: 'attention', r4: 'ready', r5: 'pending', r6: 'pending-exited', r16: 'running' },
      subagents: ['r9'],
      dismissible: ['r15'],
      launches: { r14: 'launched 3' },
      memory: { r16: 1500 * 1048576 },
    },
    async (page, add) => {
      page.w.attentionSessions.add('r7');
      await call(page, 'renderProjects(cachedProjects, true)');
      add('every state class and mark');
    },
  );

SCENARIOS['active-session'] = (golden) =>
  run(golden, { folders: twoFolders(), active: 'b1' }, async (page, add) => {
    await call(page, 'renderProjects(cachedProjects, true)');
    add('the active session has its class');
    page.w.activeSessionId = 'a2';
    await page.refresh();
    add('another one is active');
    page.w.activeSessionId = 'gone';
    await page.refresh();
    add('an active session that is not listed marks nothing');
  });

SCENARIOS['active-in-collapsed-slug'] = (golden) =>
  run(
    golden,
    {
      folders: [makeFolder(ALPHA, [sess(ALPHA, 'g1', { slug: 'plan-x', modified: iso(5) }), sess(ALPHA, 'g2', { slug: 'plan-x', modified: iso(10) }), sess(ALPHA, 'k1', { slug: 'other', modified: iso(15) }), sess(ALPHA, 'k2', { slug: 'other', modified: iso(20) })])],
      active: 'g2',
    },
    async (page, add) => {
      await call(page, 'renderProjects(cachedProjects, true)');
      add('the group with the active session opens by itself, and is remembered');
      await page.env.click('#slug-plan-x .slug-group-header');
      add('collapsed by hand');
      await page.refresh();
      add('the next render opens it again');
    },
  );

SCENARIOS['terminal-focus'] = (golden) =>
  run(golden, { folders: twoFolders(), active: 'a1' }, async (page, add) => {
    page.w.__openTerminal('a1');
    await call(page, 'renderProjects(cachedProjects, true)');
    add('the active session has a terminal: it gets the focus back');
    page.doc.getElementById('elsewhere').focus();
    await page.refresh();
    add('an input has the focus: the terminal does not take it');
    page.doc.getElementById('elsewhere').blur();
    page.w.activeSessionId = 'b1';
    await page.refresh();
    add('the active session has no terminal');
  });

// ---- filters, order and what is kept ----

SCENARIOS['filters'] = (golden) =>
  run(
    golden,
    {
      folders: [makeFolder(ALPHA, [sess(ALPHA, 'a1', { modified: iso(5) }), sess(ALPHA, 'a2', { modified: iso(10), starred: 1 })]), makeFolder(BETA, [sess(BETA, 'b1', { modified: iso(7) })]), makeFolder(GAMMA, [])],
      states: { a1: 'running', b1: 'attention' },
      prefs: { status: 'running' },
    },
    async (page, add) => {
      await call(page, 'renderProjects(cachedProjects, true)');
      add('status: running (folders with nothing left are skipped)');
      page.w.sessionListPrefs = { ...page.w.sessionListPrefs, status: 'attention' };
      await page.refresh({ resort: true });
      add('status: needs input');
      page.w.sessionListPrefs = { ...page.w.sessionListPrefs, status: 'all', pinned: 'pinned' };
      await page.refresh({ resort: true });
      add('pinned only');
      page.w.sessionListPrefs = { ...page.w.sessionListPrefs, status: 'all', pinned: 'all' };
      await page.refresh({ resort: true });
      add('no filter: an empty folder is kept');
    },
  );

SCENARIOS['order-priority'] = (golden) =>
  run(
    golden,
    {
      folders: [makeFolder(ALPHA, [sess(ALPHA, 'a1', { modified: iso(5) }), sess(ALPHA, 'a2', { modified: iso(10), starred: 1 }), sess(ALPHA, 'a3', { modified: iso(15) }), sess(ALPHA, 'a4', { modified: iso(20), starred: 1 })])],
      states: { a3: 'running', a4: 'running' },
      prefs: { order: 'priority' },
    },
    async (page, add) => {
      await call(page, 'renderProjects(cachedProjects, true)');
      add('running and pinned first');
      page.w.sessionListPrefs = { ...page.w.sessionListPrefs, order: 'recent' };
      await page.refresh();
      add('order changed to recent but kept until a resort');
      await page.refresh({ resort: true });
      add('resorted by time');
    },
  );

SCENARIOS['order-kept-new-row'] = (golden) =>
  run(golden, { folders: twoFolders() }, async (page, add) => {
    await call(page, 'renderProjects(cachedProjects, true)');
    add('first render');
    const alpha = page.w.cachedProjects[0];
    if (!alpha) throw new Error('no project');
    // a3 gets newer: a resort would move it to the top; a new session arrives (older).
    for (const a3 of alpha.sessions.filter((s) => s.sessionId === 'a3')) a3.modified = iso(1);
    const a4 = { sessionId: 'a4', name: 'Brand new', modified: iso(2 * DAY), runtime: 'claude', projectPath: ALPHA, messageCount: 1 };
    alpha.sessions.push(a4);
    page.w.sessionMap.set('a4', a4);
    await page.refresh();
    add('kept: rows stay where they were, the new one goes on top');
    await page.refresh({ resort: true });
    add('resorted: by time');
  });

SCENARIOS['order-folders-kept'] = (golden) =>
  run(golden, { folders: twoFolders() }, async (page, add) => {
    await call(page, 'renderProjects(cachedProjects, true)');
    add('folders in the order of the data');
    page.w.cachedProjects.reverse();
    const extra = makeFolder(GAMMA, [sess(GAMMA, 'c1', { modified: iso(3) })]);
    page.w.cachedProjects.push(extra);
    for (const s of extra.sessions) page.w.sessionMap.set(s.sessionId, s);
    await page.refresh();
    add('the data reversed and a folder added: the saved order holds, the new folder is last');
    await page.refresh({ resort: true });
    add('resorted: the order of the data');
  });

SCENARIOS['order-flat-kept'] = (golden) =>
  run(golden, { folders: twoFolders(), prefs: { groupByFolders: false } }, async (page, add) => {
    await call(page, 'renderProjects(cachedProjects, true)');
    add('flat, resorted');
    for (const b2 of page.w.cachedProjects[1]?.sessions.filter((s) => s.sessionId === 'b2') ?? []) b2.modified = iso(1);
    await page.refresh();
    add('flat, kept');
    await page.refresh({ resort: true });
    add('flat, resorted again');
  });

// ---- the stars ----

SCENARIOS['star-toggle'] = (golden) =>
  run(
    golden,
    {
      folders: twoFolders(),
      results: { toggleStar: (/** @type {string} */ id) => Promise.resolve({ starred: id === 'a1', starTint: 3 }) },
    },
    async (page, add) => {
      await call(page, 'renderProjects(cachedProjects, true)');
      await page.env.click('#si-a1 .session-pin');
      add('pinned: the star is filled, in its own tint, and the row moved (resort)');
      await page.env.click('#si-a2 .session-pin');
      add('toggle answers unstarred');
    },
  );

SCENARIOS['star-legacy-answer'] = (golden) =>
  run(
    golden,
    {
      folders: twoFolders(),
      results: { toggleStar: () => Promise.resolve(true) },
    },
    async (page, add) => {
      await call(page, 'renderProjects(cachedProjects, true)');
      await page.env.click('#si-a2 .session-pin');
      add('an older main answers with the flag alone');
    },
  );

SCENARIOS['star-helpers'] = (golden) =>
  run(golden, { folders: twoFolders() }, async (page, add) => {
    const out = await page.env.run((win) => ({
      outline: win.starIconSvg(false),
      filled: win.starIconSvg(true, 20),
      none: win.sessionStarColor({ starred: 0, sessionId: 'a1' }),
      tinted: win.sessionStarColor({ starred: 1, starTint: 2, sessionId: 'a1' }),
      hashed: win.sessionStarColor({ starred: 1, starTint: null, sessionId: 'a1' }),
      missing: win.sessionStarColor(null),
    }));
    /** @type {unknown} */ const helpers = JSON.parse(JSON.stringify(out));
    add('starIconSvg and sessionStarColor', { extra: { helpers } });
  });

// ---- the handlers of a row ----

SCENARIOS['row-click'] = (golden) =>
  run(golden, { folders: twoFolders() }, async (page, add) => {
    await call(page, 'renderProjects(cachedProjects, true)');
    await page.env.click('#si-a1');
    add('a click on a row selects the session');
    await page.env.click('#si-a1 .session-time');
    add('a click inside the row too');
    await page.env.click('#si-a1 .session-stop-btn');
    add('a click on a button does not select');
  });

SCENARIOS['row-stop-dismiss'] = (golden) =>
  run(golden, { folders: twoFolders(), states: { a1: 'running' }, dismissible: ['b1'] }, async (page, add) => {
    await call(page, 'renderProjects(cachedProjects, true)');
    await page.env.click('#si-a1 .session-stop-btn');
    add('stop asks for a confirmation');
    await page.env.click('#si-b1 .session-stop-btn');
    add('a session that never started is dismissed');
  });

SCENARIOS['row-unread'] = (golden) =>
  run(golden, { folders: twoFolders(), states: { a1: 'ready' } }, async (page, add) => {
    await call(page, 'renderProjects(cachedProjects, true)');
    await page.env.click('#si-a1 .session-unread-btn');
    add('read: cleared, the sidebar refreshed');
    await page.env.click('#si-a2 .session-unread-btn');
    add('unread: marked, the sidebar refreshed');
  });

SCENARIOS['row-archive'] = (golden) =>
  run(golden, { folders: twoFolders(), states: { a1: 'running' } }, async (page, add) => {
    await call(page, 'renderProjects(cachedProjects, true)');
    await page.env.click('#si-a1 .session-archive-btn');
    add('archive a running session: stopped, archived, history forgotten');
    await page.env.click('#si-a2 .session-archive-btn');
    add('archive a stopped session');
    await call(page, 'sessionMap.get("a2").archived = 1; refreshSidebar()');
    await page.env.click('#si-a2 .session-archive-btn');
    add('unarchive');
  });

SCENARIOS['row-fork'] = (golden) =>
  run(golden, { folders: twoFolders() }, async (page, add) => {
    await call(page, 'renderProjects(cachedProjects, true)');
    await page.env.click('#si-a1 .session-fork-btn');
    add('fork finds the folder of the session');
    await call(page, 'cachedProjects.length = 0; cachedAllProjects.length = 0');
    await page.env.click('#si-a1 .session-fork-btn');
    add('with no folder holding it, nothing happens');
  });

SCENARIOS['row-buttons-by-type'] = (golden) =>
  run(
    golden,
    {
      folders: [makeFolder(ALPHA, [sess(ALPHA, 't1', { type: 'terminal', modified: iso(1) }), sess(ALPHA, 'o1', { runtime: 'opencode', modified: iso(2) }), sess(ALPHA, 'c1', { runtime: 'codex', modified: iso(3) })])],
    },
    async (page, add) => {
      await call(page, 'renderProjects(cachedProjects, true)');
      add('a terminal has no archive or fork; OpenCode cannot fork');
    },
  );

SCENARIOS['row-more-menu'] = (golden) =>
  run(
    golden,
    {
      folders: twoFolders(),
      states: { a1: 'running' },
      dismissible: ['b1'],
      launchItems: { a2: ['Launched by Orchestrator', 'Launched 2 sessions'] },
    },
    async (page, add) => {
      await call(page, 'renderProjects(cachedProjects, true)');
      await page.env.click('#si-a1 .session-more-btn');
      add('menu of a running Claude session');
      await page.env.click('#si-a2 .session-more-btn');
      add('menu of a stopped session with launch items');
      await page.menuClick('Resume with config…');
      add('Resume with config');
      await page.menuClick('View messages');
      add('View messages');
      await page.menuClick('Move to project…');
      add('Move to project');
      await page.menuClick('Copy session ID');
      add('Copy session ID');
      await page.env.click('#si-b1 .session-more-btn');
      add('menu of a session that never started');
      await page.menuClick('Dismiss session');
      add('Dismiss session');
      await page.env.click('#si-b2 .session-more-btn');
      add('menu of a terminal');
    },
  );

SCENARIOS['row-more-rename'] = (golden) =>
  run(golden, { folders: twoFolders() }, async (page, add) => {
    await call(page, 'renderProjects(cachedProjects, true)');
    await page.env.click('#si-a1 .session-more-btn');
    await page.menuClick('Rename session');
    add('Rename session in the menu opens the input');
  });
