// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// @ts-check
'use strict';
// The Sessions tab's list (legacy sidebar.js with session-list.js and search-results.js; later the
// TypeScript/React twin under views/sidebar/): the folders, the flat list, worktrees, slug groups,
// the "+ N older" toggles, searches, the session states, the stars, the order kept or resorted,
// every handler of a row and a header, and the state a re-render carries (collapsed headers, an open
// "older" list, a row with an open rename input). Driven through the page's globals and DOM events
// (sessions-page.js), so the same scenarios run before and after the conversion
// (test/sidebar-sessions-golden.test.js). Goldens: testing/golden/r21/__goldens__/sessions-*.json.
//
// Every scenario returns { steps, errors }: a step is { step, html (#sidebar-content, normalized),
// calls (window.api since the step before), log (what the stand-ins were called with), dialogs,
// storage (sessionStorage changes), sortedOrder, searchShown, activeSessionId, focus }. Nothing in
// them is an internal object of the file under test: the DOM, the calls and the log only.
const { loadSessionsPage, legacyMode, makeSession, makeFolder, iso, DAY, GOLDENS } = require('./sessions-page');

/** @type {Record<string, (golden: typeof import('../index')) => Promise<object>>} */
const SCENARIOS = {};

/**
 * Loads the page, runs `body(page, add)` (add(label, more) takes a step) and closes it.
 * @param {typeof import('../index')} golden
 * @param {import('./sessions-page').SessionsPageOptions} opts
 * @param {(page: import('./types').SessionsPage, add: (label: string, more?: { extra?: Record<string, unknown> }) => void) => Promise<void>} body
 */
async function run(golden, opts, body) {
  const page = await loadSessionsPage(golden, opts);
  /** @type {object[]} */
  const steps = [];
  const add = (/** @type {string} */ label, /** @type {{ extra?: Record<string, unknown> }} */ more = {}) => { steps.push(page.snap(label, more)); };
  try {
    await body(page, add);
    return { steps, errors: page.env.errors.map(e => String(e && e.message || e)) };
  } finally {
    page.env.close();
  }
}

/** Runs a page function by its bare name. @param {import('./types').SessionsPage} page @param {string} code */
const call = (page, code) => page.run(code);

// ---- the world ----

const ALPHA = '/Users/demo/code/alpha';
const BETA = '/Users/demo/code/beta';
const GAMMA = '/Users/demo/work/gamma';

/** A session of a folder. @param {string} folder @param {string} id @param {Partial<import('./types').SidebarSession>} [more] */
const sess = (folder, id, more = {}) => makeSession(id, { projectPath: folder, ...more });

/** Two folders with a few sessions each. */
function twoFolders() {
  return [
    makeFolder(ALPHA, [
      sess(ALPHA, 'a1', { modified: iso(5), name: 'Fix the login bug' }),
      sess(ALPHA, 'a2', { modified: iso(60), name: '', aiTitle: 'Plan the release', messageCount: 12 }),
      sess(ALPHA, 'a3', { modified: iso(DAY), name: '', aiTitle: '', summary: 'Refactor the API', messageCount: 0 }),
    ]),
    makeFolder(BETA, [
      sess(BETA, 'b1', { modified: iso(30), runtime: 'codex', name: 'Codex run' }),
      sess(BETA, 'b2', { modified: iso(90), type: 'terminal', name: 'zsh' }),
    ]),
  ];
}

// ---- layout: folders, flat, worktrees, slug groups ----

SCENARIOS['folders-basic'] = golden => run(golden, { folders: twoFolders(), states: { a1: 'running' } }, async (page, add) => {
  await call(page, 'renderProjects(cachedProjects, true)');
  add('folders, resorted');
  await page.refresh();
  add('folders, refreshed (order kept)');
});

SCENARIOS['folders-empty'] = golden => run(golden, { folders: [] }, async (page, add) => {
  await call(page, 'renderProjects([], true)');
  add('no folders');
  await call(page, 'renderProjects(cachedProjects, true)');
  add('still none');
});

SCENARIOS['folders-root-labels'] = golden => run(golden, {
  folders: twoFolders(),
  rootLabels: { [ALPHA]: 'Shop · repos/alpha' },
  folderModes: { [ALPHA]: 'worktree' },
  schedules: { [ALPHA]: [{ id: 'x1', enabled: true }, { id: 'x2', enabled: false }], [BETA]: [{ id: 'x3', enabled: false }] },
  tasks: { [ALPHA]: { running: 2, hasFile: true }, [BETA]: { error: 'Bad task file' } },
}, async (page, add) => {
  await call(page, 'renderProjects(cachedProjects, true)');
  add('a folder in a project, a worktree mark, schedules and task badges');
});

SCENARIOS['folders-no-guards'] = golden => run(golden, { folders: twoFolders(), noGuards: true }, async (page, add) => {
  await call(page, 'renderProjects(cachedProjects, true)');
  add('without projectRootLabel, projectFolderMode and projectForSession');
});

SCENARIOS['flat-basic'] = golden => run(golden, {
  folders: [...twoFolders(), makeFolder(`${ALPHA}/.claude/worktrees/fix`, [sess(`${ALPHA}/.claude/worktrees/fix`, 'w1', { modified: iso(20) })])],
  prefs: { groupByFolders: false },
  rootLabels: { [BETA]: 'Shop · repos/beta' },
  owners: { a1: { name: 'Alpha project' }, b1: { name: 'Beta' } },
}, async (page, add) => {
  await call(page, 'renderProjects(cachedProjects, true)');
  add('flat list: each row names its folder (and its project)');
  await page.refresh();
  add('flat list refreshed');
});

SCENARIOS['worktrees-nested'] = golden => {
  const wt1 = `${ALPHA}/.claude/worktrees/fix-login`;
  const wt2 = `${ALPHA}/.claude/worktrees/old-idea/`;
  return run(golden, {
    folders: [
      makeFolder(ALPHA, [sess(ALPHA, 'a1', { modified: iso(5) })]),
      makeFolder(wt1, [sess(wt1, 'w1', { modified: iso(10) }), sess(wt1, 'w2', { modified: iso(40) })]),
      makeFolder(wt2, [sess(wt2, 'w3', { modified: iso(20 * DAY) })]),
      makeFolder(BETA, [sess(BETA, 'b1', { modified: iso(30) })]),
    ],
    states: { w1: 'running' },
    tasks: { [wt1]: { running: 1, hasFile: true } },
  }, async (page, add) => {
    await call(page, 'renderProjects(cachedProjects, true)');
    add('worktrees under their parent (the stale one collapsed)');
    await page.refresh();
    add('refreshed');
  });
};

SCENARIOS['worktree-without-parent'] = golden => {
  const wt = `${GAMMA}/.claude/worktrees/lonely`;
  return run(golden, { folders: [makeFolder(wt, [sess(wt, 'w1')])] }, async (page, add) => {
    await call(page, 'renderProjects(cachedProjects, true)');
    add('a worktree whose parent is not listed is a folder of its own? (it is nested under no one, so it is skipped)');
  });
};

SCENARIOS['slug-groups'] = golden => run(golden, {
  folders: [makeFolder(ALPHA, [
    sess(ALPHA, 'g1', { slug: 'plan-x', modified: iso(5), name: 'Plan X part 1' }),
    sess(ALPHA, 'g2', { slug: 'plan-x', modified: iso(10), name: 'Plan X part 2' }),
    sess(ALPHA, 'g3', { slug: 'plan-x', modified: iso(15), name: 'Plan X part 3' }),
    sess(ALPHA, 'only', { slug: 'single', modified: iso(20), name: 'The only one' }),
    sess(ALPHA, 'p1', { modified: iso(25) }),
    sess(ALPHA, 'h1', { slug: 'hot', modified: iso(30), name: 'Hot 1' }),
    sess(ALPHA, 'h2', { slug: 'hot', modified: iso(35), name: 'Hot 2' }),
    sess(ALPHA, 'h3', { slug: 'hot', modified: iso(40), name: 'Hot 3' }),
  ])],
  states: { h2: 'running' },
  sessionStorage: { expandedSlugs: JSON.stringify(['slug-hot']) },
}, async (page, add) => {
  await call(page, 'renderProjects(cachedProjects, true)');
  add('slug groups: collapsed by default, open when saved, a running one promoted, "+ N more"');
  await page.run('document.querySelector("#slug-plan-x .slug-group-header").click()');
  add('the collapsed group opens on a click of its header');
  await page.run('document.querySelector("#slug-plan-x .slug-group-header").click()');
  add('and closes again');
  await page.run('document.querySelector("#sgm-slug-hot").click()');
  add('"+ N more" opens the group');
});

SCENARIOS['slug-group-flat'] = golden => run(golden, {
  folders: [
    makeFolder(ALPHA, [sess(ALPHA, 'a1', { slug: 'plan-x', modified: iso(5) }), sess(ALPHA, 'a2', { modified: iso(7) })]),
    makeFolder(BETA, [sess(BETA, 'b1', { slug: 'plan-x', modified: iso(9) })]),
  ],
  prefs: { groupByFolders: false },
}, async (page, add) => {
  await call(page, 'renderProjects(cachedProjects, true)');
  add('a slug group in the flat list names the folder of its latest session');
});

SCENARIOS['slug-group-archive'] = golden => run(golden, {
  folders: [makeFolder(ALPHA, [
    sess(ALPHA, 'g1', { slug: 'plan-x', modified: iso(5) }),
    sess(ALPHA, 'g2', { slug: 'plan-x', modified: iso(10), archived: 1 }),
    sess(ALPHA, 'g3', { slug: 'plan-x', modified: iso(15) }),
  ])],
  states: { g1: 'running' },
}, async (page, add) => {
  await call(page, 'renderProjects(cachedProjects, true)');
  add('a group with a running, an archived and a stopped session');
  await page.env.click('#slug-plan-x .slug-group-archive-btn');
  add('Archive all sessions in group: the running one stops first, archived ones are skipped');
});

// ---- older, more, show all ----

/** Six sessions, the oldest ones past the limit. */
function manySessions(count = 6) {
  return makeFolder(ALPHA, Array.from({ length: count }, (/** @type {unknown} */ _, i) => sess(ALPHA, `m${i + 1}`, { modified: iso(10 + i * 60), name: `Session m${i + 1}` })));
}

SCENARIOS['older-toggle'] = golden => run(golden, { folders: [manySessions()], visibleCount: 2 }, async (page, add) => {
  await call(page, 'renderProjects(cachedProjects, true)');
  add('two shown, "+ 4 older" folded');
  await page.env.click('.sessions-more-toggle');
  add('the toggle opens the older list');
  await page.refresh();
  add('a refresh keeps it open');
  await page.env.click('.sessions-more-toggle');
  add('the toggle closes it again');
  await page.env.click('.sessions-more-toggle');
  add('and opens it once more');
  await call(page, 'renderProjects([], true)');
  add('the folder goes');
  await call(page, 'renderProjects(cachedProjects, true)');
  add('and comes back folded: its state is new');
});

SCENARIOS['older-count-slug'] = golden => run(golden, {
  folders: [makeFolder(ALPHA, [
    sess(ALPHA, 'n1', { modified: iso(5) }),
    sess(ALPHA, 'o1', { slug: 'old', modified: iso(5 * DAY) }),
    sess(ALPHA, 'o2', { slug: 'old', modified: iso(5 * DAY + 5) }),
    sess(ALPHA, 'o3', { slug: 'old', modified: iso(5 * DAY + 10), archived: 1 }),
    sess(ALPHA, 'o4', { modified: iso(6 * DAY) }),
  ])],
  visibleCount: 1,
}, async (page, add) => {
  await call(page, 'renderProjects(cachedProjects, true)');
  add('an older slug group counts its sessions, not the archived one');
  await page.env.click('.sessions-more-toggle');
  add('opened');
});

SCENARIOS['older-archive'] = golden => run(golden, { folders: [manySessions()], visibleCount: 2, states: { m5: 'running' } }, async (page, add) => {
  await call(page, 'renderProjects(cachedProjects, true)');
  await page.env.click('.sessions-older-archive-btn');
  add('Archive all older sessions: confirmed, running one stopped first');
  await page.refresh();
  add('refreshed after the archive');
});

SCENARIOS['older-archive-refused'] = golden => run(golden, { folders: [manySessions()], visibleCount: 2, dialogs: { confirm: false } }, async (page, add) => {
  await call(page, 'renderProjects(cachedProjects, true)');
  await page.env.click('.sessions-older-archive-btn');
  add('the answer is no: nothing is archived, the list stays folded');
});

SCENARIOS['older-archive-none'] = golden => run(golden, {
  folders: [makeFolder(ALPHA, [sess(ALPHA, 'n1', { modified: iso(5) }), sess(ALPHA, 'x1', { modified: iso(5 * DAY), archived: 1 })])],
  visibleCount: 1,
}, async (page, add) => {
  await call(page, 'renderProjects(cachedProjects, true)');
  add('the older list holds only an archived session');
  await page.env.click('.sessions-older-archive-btn');
  add('nothing to archive: no question, no call');
});

SCENARIOS['older-all-stale'] = golden => run(golden, {
  folders: [makeFolder(ALPHA, [sess(ALPHA, 's1', { modified: iso(30 * DAY) }), sess(ALPHA, 's2', { modified: iso(31 * DAY) })])],
}, async (page, add) => {
  await call(page, 'renderProjects(cachedProjects, true)');
  add('only stale sessions: they show, the folder is collapsed, no older list');
});

// ---- search ----

SCENARIOS['search-matches'] = golden => run(golden, {
  folders: twoFolders(),
  allFolders: [...twoFolders(), makeFolder(GAMMA, [sess(GAMMA, 'c1', { name: 'Unrelated' })])],
  search: ['a1', 'b2'],
  searchProjects: [GAMMA],
  visibleCount: 1,
}, async (page, add) => {
  await page.refresh();
  add('a search: matching sessions only, every one shown, the folder that matched by name collapsed and empty');
  await page.env.click('#si-a1 .session-exclude-btn');
  add('the X leaves a row out of this search');
});

SCENARIOS['search-flat'] = golden => run(golden, {
  folders: twoFolders(), search: ['a1', 'a2', 'b1'], prefs: { groupByFolders: false },
}, async (page, add) => {
  await page.refresh();
  add('a search in the flat list');
});

SCENARIOS['search-ends'] = golden => run(golden, { folders: twoFolders(), search: ['a1'] }, async (page, add) => {
  await page.refresh();
  add('searching');
  page.w.searchMatchIds = null;
  await page.refresh();
  add('the search ended: nothing remembered as shown');
});

// ---- states ----

SCENARIOS['states'] = golden => run(golden, {
  folders: [makeFolder(ALPHA, [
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
  ])],
  states: { r1: 'running', r2: 'busy', r3: 'attention', r4: 'ready', r5: 'pending', r6: 'pending-exited', r16: 'running' },
  subagents: ['r9'],
  dismissible: ['r15'],
  launches: { r14: 'launched 3' },
  memory: { r16: 1500 * 1048576 },
}, async (page, add) => {
  page.w.attentionSessions.add('r7');
  await call(page, 'renderProjects(cachedProjects, true)');
  add('every state class and mark');
});

SCENARIOS['active-session'] = golden => run(golden, { folders: twoFolders(), active: 'b1' }, async (page, add) => {
  await call(page, 'renderProjects(cachedProjects, true)');
  add('the active session has its class');
  page.w.activeSessionId = 'a2';
  await page.refresh();
  add('another one is active');
  page.w.activeSessionId = 'gone';
  await page.refresh();
  add('an active session that is not listed marks nothing');
});

SCENARIOS['active-in-collapsed-slug'] = golden => run(golden, {
  folders: [makeFolder(ALPHA, [
    sess(ALPHA, 'g1', { slug: 'plan-x', modified: iso(5) }), sess(ALPHA, 'g2', { slug: 'plan-x', modified: iso(10) }),
    sess(ALPHA, 'k1', { slug: 'other', modified: iso(15) }), sess(ALPHA, 'k2', { slug: 'other', modified: iso(20) }),
  ])],
  active: 'g2',
}, async (page, add) => {
  await call(page, 'renderProjects(cachedProjects, true)');
  add('the group with the active session opens by itself, and is remembered');
  await page.env.click('#slug-plan-x .slug-group-header');
  add('collapsed by hand');
  await page.refresh();
  add('the next render opens it again');
});

SCENARIOS['terminal-focus'] = golden => run(golden, { folders: twoFolders(), active: 'a1' }, async (page, add) => {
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

SCENARIOS['filters'] = golden => run(golden, {
  folders: [
    makeFolder(ALPHA, [sess(ALPHA, 'a1', { modified: iso(5) }), sess(ALPHA, 'a2', { modified: iso(10), starred: 1 })]),
    makeFolder(BETA, [sess(BETA, 'b1', { modified: iso(7) })]),
    makeFolder(GAMMA, []),
  ],
  states: { a1: 'running', b1: 'attention' },
  prefs: { status: 'running' },
}, async (page, add) => {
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
});

SCENARIOS['order-priority'] = golden => run(golden, {
  folders: [makeFolder(ALPHA, [
    sess(ALPHA, 'a1', { modified: iso(5) }), sess(ALPHA, 'a2', { modified: iso(10), starred: 1 }),
    sess(ALPHA, 'a3', { modified: iso(15) }), sess(ALPHA, 'a4', { modified: iso(20), starred: 1 }),
  ])],
  states: { a3: 'running', a4: 'running' },
  prefs: { order: 'priority' },
}, async (page, add) => {
  await call(page, 'renderProjects(cachedProjects, true)');
  add('running and pinned first');
  page.w.sessionListPrefs = { ...page.w.sessionListPrefs, order: 'recent' };
  await page.refresh();
  add('order changed to recent but kept until a resort');
  await page.refresh({ resort: true });
  add('resorted by time');
});

SCENARIOS['order-kept-new-row'] = golden => run(golden, { folders: twoFolders() }, async (page, add) => {
  await call(page, 'renderProjects(cachedProjects, true)');
  add('first render');
  const alpha = page.w.cachedProjects[0]; if (!alpha) throw new Error('no project');
  // a3 gets newer: a resort would move it to the top; a new session arrives (older).
  for (const a3 of alpha.sessions.filter(s => s.sessionId === 'a3')) a3.modified = iso(1);
  const a4 = { sessionId: 'a4', name: 'Brand new', modified: iso(2 * DAY), runtime: 'claude', projectPath: ALPHA, messageCount: 1 };
  alpha.sessions.push(a4); page.w.sessionMap.set('a4', a4);
  await page.refresh();
  add('kept: rows stay where they were, the new one goes on top');
  await page.refresh({ resort: true });
  add('resorted: by time');
});

SCENARIOS['order-folders-kept'] = golden => run(golden, { folders: twoFolders() }, async (page, add) => {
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

SCENARIOS['order-flat-kept'] = golden => run(golden, { folders: twoFolders(), prefs: { groupByFolders: false } }, async (page, add) => {
  await call(page, 'renderProjects(cachedProjects, true)');
  add('flat, resorted');
  for (const b2 of page.w.cachedProjects[1]?.sessions.filter(s => s.sessionId === 'b2') ?? []) b2.modified = iso(1);
  await page.refresh();
  add('flat, kept');
  await page.refresh({ resort: true });
  add('flat, resorted again');
});

// ---- the stars ----

SCENARIOS['star-toggle'] = golden => run(golden, {
  folders: twoFolders(),
  results: { toggleStar: (/** @type {string} */ id) => Promise.resolve({ starred: id === 'a1', starTint: 3 }) },
}, async (page, add) => {
  await call(page, 'renderProjects(cachedProjects, true)');
  await page.env.click('#si-a1 .session-pin');
  add('pinned: the star is filled, in its own tint, and the row moved (resort)');
  await page.env.click('#si-a2 .session-pin');
  add('toggle answers unstarred');
});

SCENARIOS['star-legacy-answer'] = golden => run(golden, {
  folders: twoFolders(), results: { toggleStar: () => Promise.resolve(true) },
}, async (page, add) => {
  await call(page, 'renderProjects(cachedProjects, true)');
  await page.env.click('#si-a2 .session-pin');
  add('an older main answers with the flag alone');
});

SCENARIOS['star-helpers'] = golden => run(golden, { folders: twoFolders() }, async (page, add) => {
  const out = await page.env.run(win => ({
    outline: win.starIconSvg(false), filled: win.starIconSvg(true, 20),
    none: win.sessionStarColor({ starred: 0, sessionId: 'a1' }),
    tinted: win.sessionStarColor({ starred: 1, starTint: 2, sessionId: 'a1' }),
    hashed: win.sessionStarColor({ starred: 1, starTint: null, sessionId: 'a1' }),
    missing: win.sessionStarColor(null),
  }));
  /** @type {unknown} */ const helpers = JSON.parse(JSON.stringify(out)); add('starIconSvg and sessionStarColor', { extra: { helpers } });
});

// ---- the handlers of a row ----

SCENARIOS['row-click'] = golden => run(golden, { folders: twoFolders() }, async (page, add) => {
  await call(page, 'renderProjects(cachedProjects, true)');
  await page.env.click('#si-a1');
  add('a click on a row selects the session');
  await page.env.click('#si-a1 .session-time');
  add('a click inside the row too');
  await page.env.click('#si-a1 .session-stop-btn');
  add('a click on a button does not select');
});

SCENARIOS['row-stop-dismiss'] = golden => run(golden, { folders: twoFolders(), states: { a1: 'running' }, dismissible: ['b1'] }, async (page, add) => {
  await call(page, 'renderProjects(cachedProjects, true)');
  await page.env.click('#si-a1 .session-stop-btn');
  add('stop asks for a confirmation');
  await page.env.click('#si-b1 .session-stop-btn');
  add('a session that never started is dismissed');
});

SCENARIOS['row-unread'] = golden => run(golden, { folders: twoFolders(), states: { a1: 'ready' } }, async (page, add) => {
  await call(page, 'renderProjects(cachedProjects, true)');
  await page.env.click('#si-a1 .session-unread-btn');
  add('read: cleared, the sidebar refreshed');
  await page.env.click('#si-a2 .session-unread-btn');
  add('unread: marked, the sidebar refreshed');
});

SCENARIOS['row-archive'] = golden => run(golden, { folders: twoFolders(), states: { a1: 'running' } }, async (page, add) => {
  await call(page, 'renderProjects(cachedProjects, true)');
  await page.env.click('#si-a1 .session-archive-btn');
  add('archive a running session: stopped, archived, history forgotten');
  await page.env.click('#si-a2 .session-archive-btn');
  add('archive a stopped session');
  await call(page, 'sessionMap.get("a2").archived = 1; refreshSidebar()');
  await page.env.click('#si-a2 .session-archive-btn');
  add('unarchive');
});

SCENARIOS['row-fork'] = golden => run(golden, { folders: twoFolders() }, async (page, add) => {
  await call(page, 'renderProjects(cachedProjects, true)');
  await page.env.click('#si-a1 .session-fork-btn');
  add('fork finds the folder of the session');
  await call(page, 'cachedProjects.length = 0; cachedAllProjects.length = 0');
  await page.env.click('#si-a1 .session-fork-btn');
  add('with no folder holding it, nothing happens');
});

SCENARIOS['row-buttons-by-type'] = golden => run(golden, {
  folders: [makeFolder(ALPHA, [
    sess(ALPHA, 't1', { type: 'terminal', modified: iso(1) }),
    sess(ALPHA, 'o1', { runtime: 'opencode', modified: iso(2) }),
    sess(ALPHA, 'c1', { runtime: 'codex', modified: iso(3) }),
  ])],
}, async (page, add) => {
  await call(page, 'renderProjects(cachedProjects, true)');
  add('a terminal has no archive or fork; OpenCode cannot fork');
});

SCENARIOS['row-more-menu'] = golden => run(golden, {
  folders: twoFolders(), states: { a1: 'running' }, dismissible: ['b1'],
  launchItems: { a2: ['Launched by Orchestrator', 'Launched 2 sessions'] },
}, async (page, add) => {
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
});

SCENARIOS['row-more-rename'] = golden => run(golden, { folders: twoFolders() }, async (page, add) => {
  await call(page, 'renderProjects(cachedProjects, true)');
  await page.env.click('#si-a1 .session-more-btn');
  await page.menuClick('Rename session');
  add('Rename session in the menu opens the input');
});

// ---- rename ----

SCENARIOS['rename-commit'] = golden => run(golden, { folders: twoFolders() }, async (page, add) => {
  await call(page, 'renderProjects(cachedProjects, true)');
  await page.env.dispatch('#si-a1 .session-summary', 'dblclick', {}, 'MouseEvent');
  add('double click: an input with the name, focused');
  await page.env.input('#si-a1 .session-rename-input', '  My new name  ');
  add('typing');
  await page.env.keydown('#si-a1 .session-rename-input', 'Enter');
  add('Enter saves: renameSession, the summary is back');
});

SCENARIOS['rename-empty-and-fallback'] = golden => run(golden, { folders: twoFolders() }, async (page, add) => {
  await call(page, 'renderProjects(cachedProjects, true)');
  await page.env.dispatch('#si-a2 .session-summary', 'dblclick', {}, 'MouseEvent');
  await page.env.input('#si-a2 .session-rename-input', 'Plan the release');
  await page.env.keydown('#si-a2 .session-rename-input', 'Enter');
  add('the same as the automatic title: the name is cleared');
  await page.env.dispatch('#si-a1 .session-summary', 'dblclick', {}, 'MouseEvent');
  await page.env.input('#si-a1 .session-rename-input', '   ');
  await page.run('document.activeElement.blur()');
  add('blank: cleared, saved on blur');
});

SCENARIOS['rename-escape'] = golden => run(golden, { folders: twoFolders() }, async (page, add) => {
  await call(page, 'renderProjects(cachedProjects, true)');
  await page.env.dispatch('#si-a1 .session-summary', 'dblclick', {}, 'MouseEvent');
  await page.env.input('#si-a1 .session-rename-input', 'Discarded');
  await page.env.keydown('#si-a1 .session-rename-input', 'Escape');
  add('Escape restores the title and saves nothing');
  await page.env.dispatch('#si-a1 .session-summary', 'dblclick', {}, 'MouseEvent');
  add('and the summary opens the input again');
});

SCENARIOS['rename-blur'] = golden => run(golden, { folders: twoFolders() }, async (page, add) => {
  await call(page, 'renderProjects(cachedProjects, true)');
  await page.env.dispatch('#si-b1 .session-summary', 'dblclick', {}, 'MouseEvent');
  await page.env.input('#si-b1 .session-rename-input', 'Renamed by blur');
  await page.run('document.activeElement.blur()');
  add('losing the focus saves');
  await page.refresh();
  add('the next render shows the cleaned title');
});

SCENARIOS['rename-row-kept'] = golden => run(golden, { folders: twoFolders(), states: { b1: 'running' } }, async (page, add) => {
  await call(page, 'renderProjects(cachedProjects, true)');
  await page.env.dispatch('#si-a1 .session-summary', 'dblclick', {}, 'MouseEvent');
  await page.env.input('#si-a1 .session-rename-input', 'Typing...');
  page.w.activePtyIds.add('a1');
  page.w.sessionMap.get('a1').name = 'Changed elsewhere';
  page.w.sessionMap.get('b1').name = 'Other row changed';
  await page.refresh();
  add('a render while renaming: the row with the input is not replaced, the others are');
  await page.env.keydown('#si-a1 .session-rename-input', 'Enter');
  add('saved after the render');
});

// ---- headers ----

SCENARIOS['folder-header'] = golden => run(golden, { folders: twoFolders(), tasks: { [ALPHA]: { hasFile: true } } }, async (page, add) => {
  await call(page, 'renderProjects(cachedProjects, true)');
  await page.env.click(`#ph-project-${ALPHA.replace(/[^a-zA-Z0-9_-]/g, '_')}`);
  add('a click on the header collapses the folder');
  await page.refresh();
  add('a refresh keeps it collapsed');
  await page.env.click(`#ph-project-${ALPHA.replace(/[^a-zA-Z0-9_-]/g, '_')} .project-name`);
  add('a click on its name expands it');
});

SCENARIOS['folder-buttons'] = golden => run(golden, { folders: twoFolders(), tasks: { [ALPHA]: { hasFile: true } } }, async (page, add) => {
  await call(page, 'renderProjects(cachedProjects, true)');
  const header = `#ph-project-${ALPHA.replace(/[^a-zA-Z0-9_-]/g, '_')}`;
  await page.env.click(`${header} .project-new-btn`);
  add('New session');
  await page.env.click(`${header} .project-task-btn`);
  add('the task button');
  await page.env.click(`${header} .project-schedule-btn`);
  add('the schedule button');
  await page.env.click(`${header} .project-settings-btn`);
  add('Folder settings');
  await page.env.click(`${header} .project-archive-btn`);
  add('Archive all sessions: asks, then archives each session the folder shows');
});

SCENARIOS['folder-archive-refused'] = golden => run(golden, { folders: twoFolders(), dialogs: { confirm: false }, states: { a1: 'running' } }, async (page, add) => {
  await call(page, 'renderProjects(cachedProjects, true)');
  await page.env.click(`#ph-project-${ALPHA.replace(/[^a-zA-Z0-9_-]/g, '_')} .project-archive-btn`);
  add('the answer is no');
});

SCENARIOS['folder-archive-function'] = golden => run(golden, {
  folders: [makeFolder(ALPHA, [sess(ALPHA, 'a1'), sess(ALPHA, 'a2', { archived: 1 }), sess(ALPHA, 'a3')]), makeFolder(BETA, [sess(BETA, 'b1', { archived: 1 })])],
  states: { a3: 'running' },
}, async (page, add) => {
  /** @type {unknown[]} */ const out = [];
  out.push(await page.env.run(win => win.archiveFolderSessions(ALPHA_PATH)));
  add('every session of the folder from the caches', { extra: { result: out[0] } });
  out.push(await page.env.run(win => win.archiveFolderSessions(ALPHA_PATH)));
  add('nothing left', { extra: { result: out[1] } });
  out.push(await page.env.run(win => win.archiveFolderSessions(BETA_PATH)));
  add('only archived ones', { extra: { result: out[2] } });
  out.push(await page.env.run(win => win.archiveFolderSessions('/nowhere')));
  add('an unknown folder', { extra: { result: out[3] } });
  out.push(await page.env.run(win => win.archiveFolderSessions(BETA_PATH, [{ sessionId: 'z1', archived: 0 }, { sessionId: 'z2', archived: 0 }])));
  add('the sessions given: plural in the question', { extra: { result: out[4] } });
});
const ALPHA_PATH = ALPHA;
const BETA_PATH = BETA;

SCENARIOS['worktree-header'] = golden => {
  const wt = `${ALPHA}/.claude/worktrees/fix-login`;
  const wtId = `ph-project-${wt.replace(/[^a-zA-Z0-9_-]/g, '_')}`;
  return run(golden, {
    folders: [makeFolder(ALPHA, [sess(ALPHA, 'a1')]), makeFolder(wt, [sess(wt, 'w1', { modified: iso(10) })])],
    tasks: { [wt]: { hasFile: true } },
  }, async (page, add) => {
    await call(page, 'renderProjects(cachedProjects, true)');
    await page.env.click(`#${wtId}`);
    add('a click on the worktree header collapses it');
    await page.refresh();
    add('kept collapsed by a refresh');
    await page.env.click(`#${wtId} .worktree-new-btn`);
    add('New session in worktree');
    await page.env.click(`#${wtId} .worktree-task-btn`);
    add('the worktree task button');
    await page.env.click(`#${wtId} .worktree-hide-btn`);
    add('Hide worktree: confirmed, removed from the app');
  });
};

SCENARIOS['worktree-hide-refused'] = golden => {
  const wt = `${ALPHA}/.claude/worktrees/fix-login`;
  return run(golden, {
    folders: [makeFolder(ALPHA, [sess(ALPHA, 'a1')]), makeFolder(wt, [sess(wt, 'w1')])], dialogs: { confirm: false },
  }, async (page, add) => {
    await call(page, 'renderProjects(cachedProjects, true)');
    await page.env.click('.worktree-hide-btn');
    add('the answer is no');
    const out = await page.env.run(win => win.hideWorktree('/x/y/.claude/worktrees/direct'));
    add('hideWorktree called directly', { extra: { result: out } });
  });
};

// ---- state that a render carries ----

SCENARIOS['state-carried'] = golden => {
  const wt = `${ALPHA}/.claude/worktrees/fix-login`;
  const projectHeader = `#ph-project-${ALPHA.replace(/[^a-zA-Z0-9_-]/g, '_')}`;
  return run(golden, {
    folders: [
      makeFolder(ALPHA, [...manySessions(6).sessions, sess(ALPHA, 'g1', { slug: 'plan-x', modified: iso(5) }), sess(ALPHA, 'g2', { slug: 'plan-x', modified: iso(6) })]),
      makeFolder(wt, [sess(wt, 'w1')]),
      makeFolder(BETA, [sess(BETA, 'b1')]),
    ],
    visibleCount: 3,
  }, async (page, add) => {
    await call(page, 'renderProjects(cachedProjects, true)');
    add('first render');
    await page.env.click(`${projectHeader}`);
    await page.env.click(`#ph-project-${wt.replace(/[^a-zA-Z0-9_-]/g, '_')}`);
    await page.env.click(`#slug-plan-x .slug-group-header`);
    await page.env.click(`${projectHeader} + .project-sessions .sessions-more-toggle`);
    add('the folder and the worktree collapsed, the slug group opened, the older list opened');
    await page.refresh();
    add('a render keeps all four');
    await page.refresh({ resort: true });
    add('a resort too');
  });
};

SCENARIOS['state-reset-on-return'] = golden => run(golden, { folders: twoFolders(), states: { a1: 'running' } }, async (page, add) => {
  await call(page, 'renderProjects(cachedProjects, true)');
  await page.env.click(`#ph-project-${BETA.replace(/[^a-zA-Z0-9_-]/g, '_')}`);
  add('Beta collapsed');
  page.w.sessionListPrefs = { ...page.w.sessionListPrefs, status: 'running' };
  await page.refresh({ resort: true });
  add('filtered: Beta is not listed');
  page.w.sessionListPrefs = { ...page.w.sessionListPrefs, status: 'all' };
  await page.refresh({ resort: true });
  add('back: Beta is open again');
});

SCENARIOS['stale-folder-collapsed'] = golden => run(golden, {
  folders: [makeFolder(ALPHA, [sess(ALPHA, 'a1', { modified: iso(10 * DAY) })]), makeFolder(BETA, [sess(BETA, 'b1', { modified: iso(DAY) })])],
}, async (page, add) => {
  await call(page, 'renderProjects(cachedProjects, true)');
  add('a folder whose latest session is older than the limit starts collapsed');
  await page.env.click(`#ph-project-${ALPHA.replace(/[^a-zA-Z0-9_-]/g, '_')}`);
  add('and opens on a click');
});

SCENARIOS['pending-session'] = golden => run(golden, {
  folders: [makeFolder(ALPHA, [sess(ALPHA, 'new1', { modified: iso(0), name: 'Just launched' })])],
  states: { new1: 'pending' },
}, async (page, add) => {
  await call(page, 'renderProjects(cachedProjects, true)');
  add('a pending session counts as running');
  page.w.pendingSessions.get('new1').exited = true;
  await page.refresh();
  add('its process died: no longer running');
  const running = await page.env.run(win => [win.isSessionRunning('new1'), win.isSessionRunning('nothing')]);
  add('isSessionRunning', { extra: { running } });
});

SCENARIOS['ids-helpers'] = golden => run(golden, { folders: [] }, async (page, add) => {
  const out = await page.env.run(win => ({
    slug: win.slugId('plan x/1.2'), folder: win.folderId('/Users/me/my project/a.b'),
  }));
  /** @type {unknown} */ const copy = JSON.parse(JSON.stringify(out)); add('slugId and folderId', { extra: { out: copy } });
});

module.exports = { SCENARIOS, GOLDENS, legacyMode, legacyProjectPage: legacyMode };
