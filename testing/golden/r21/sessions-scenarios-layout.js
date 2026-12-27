// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// @ts-check
'use strict';
// The sidebar's sessions: folders, flat, worktrees, slug groups, older and show all, search.
// Part of sessions-scenarios.js, which says what these scenarios drive and loads them in order.
const { SCENARIOS, run, call, ALPHA, BETA, GAMMA, sess, twoFolders, manySessions } = require('./sessions-scenarios-base');
const { makeFolder, iso, DAY } = require('./sessions-page');

// ---- layout: folders, flat, worktrees, slug groups ----

SCENARIOS['folders-basic'] = (golden) =>
  run(golden, { folders: twoFolders(), states: { a1: 'running' } }, async (page, add) => {
    await call(page, 'renderProjects(cachedProjects, true)');
    add('folders, resorted');
    await page.refresh();
    add('folders, refreshed (order kept)');
  });

SCENARIOS['folders-empty'] = (golden) =>
  run(golden, { folders: [] }, async (page, add) => {
    await call(page, 'renderProjects([], true)');
    add('no folders');
    await call(page, 'renderProjects(cachedProjects, true)');
    add('still none');
  });

SCENARIOS['folders-root-labels'] = (golden) =>
  run(
    golden,
    {
      folders: twoFolders(),
      rootLabels: { [ALPHA]: 'Shop · repos/alpha' },
      folderModes: { [ALPHA]: 'worktree' },
      schedules: {
        [ALPHA]: [
          { id: 'x1', enabled: true },
          { id: 'x2', enabled: false },
        ],
        [BETA]: [{ id: 'x3', enabled: false }],
      },
      tasks: { [ALPHA]: { running: 2, hasFile: true }, [BETA]: { error: 'Bad task file' } },
    },
    async (page, add) => {
      await call(page, 'renderProjects(cachedProjects, true)');
      add('a folder in a project, a worktree mark, schedules and task badges');
    },
  );

SCENARIOS['folders-no-guards'] = (golden) =>
  run(golden, { folders: twoFolders(), noGuards: true }, async (page, add) => {
    await call(page, 'renderProjects(cachedProjects, true)');
    add('without projectRootLabel, projectFolderMode and projectForSession');
  });

SCENARIOS['flat-basic'] = (golden) =>
  run(
    golden,
    {
      folders: [...twoFolders(), makeFolder(`${ALPHA}/.claude/worktrees/fix`, [sess(`${ALPHA}/.claude/worktrees/fix`, 'w1', { modified: iso(20) })])],
      prefs: { groupByFolders: false },
      rootLabels: { [BETA]: 'Shop · repos/beta' },
      owners: { a1: { name: 'Alpha project' }, b1: { name: 'Beta' } },
    },
    async (page, add) => {
      await call(page, 'renderProjects(cachedProjects, true)');
      add('flat list: each row names its folder (and its project)');
      await page.refresh();
      add('flat list refreshed');
    },
  );

SCENARIOS['worktrees-nested'] = (golden) => {
  const wt1 = `${ALPHA}/.claude/worktrees/fix-login`;
  const wt2 = `${ALPHA}/.claude/worktrees/old-idea/`;
  return run(
    golden,
    {
      folders: [makeFolder(ALPHA, [sess(ALPHA, 'a1', { modified: iso(5) })]), makeFolder(wt1, [sess(wt1, 'w1', { modified: iso(10) }), sess(wt1, 'w2', { modified: iso(40) })]), makeFolder(wt2, [sess(wt2, 'w3', { modified: iso(20 * DAY) })]), makeFolder(BETA, [sess(BETA, 'b1', { modified: iso(30) })])],
      states: { w1: 'running' },
      tasks: { [wt1]: { running: 1, hasFile: true } },
    },
    async (page, add) => {
      await call(page, 'renderProjects(cachedProjects, true)');
      add('worktrees under their parent (the stale one collapsed)');
      await page.refresh();
      add('refreshed');
    },
  );
};

SCENARIOS['worktree-without-parent'] = (golden) => {
  const wt = `${GAMMA}/.claude/worktrees/lonely`;
  return run(golden, { folders: [makeFolder(wt, [sess(wt, 'w1')])] }, async (page, add) => {
    await call(page, 'renderProjects(cachedProjects, true)');
    add('a worktree whose parent is not listed is a folder of its own? (it is nested under no one, so it is skipped)');
  });
};

SCENARIOS['slug-groups'] = (golden) =>
  run(
    golden,
    {
      folders: [
        makeFolder(ALPHA, [
          sess(ALPHA, 'g1', { slug: 'plan-x', modified: iso(5), name: 'Plan X part 1' }),
          sess(ALPHA, 'g2', { slug: 'plan-x', modified: iso(10), name: 'Plan X part 2' }),
          sess(ALPHA, 'g3', { slug: 'plan-x', modified: iso(15), name: 'Plan X part 3' }),
          sess(ALPHA, 'only', { slug: 'single', modified: iso(20), name: 'The only one' }),
          sess(ALPHA, 'p1', { modified: iso(25) }),
          sess(ALPHA, 'h1', { slug: 'hot', modified: iso(30), name: 'Hot 1' }),
          sess(ALPHA, 'h2', { slug: 'hot', modified: iso(35), name: 'Hot 2' }),
          sess(ALPHA, 'h3', { slug: 'hot', modified: iso(40), name: 'Hot 3' }),
        ]),
      ],
      states: { h2: 'running' },
      sessionStorage: { expandedSlugs: JSON.stringify(['slug-hot']) },
    },
    async (page, add) => {
      await call(page, 'renderProjects(cachedProjects, true)');
      add('slug groups: collapsed by default, open when saved, a running one promoted, "+ N more"');
      await page.run('document.querySelector("#slug-plan-x .slug-group-header").click()');
      add('the collapsed group opens on a click of its header');
      await page.run('document.querySelector("#slug-plan-x .slug-group-header").click()');
      add('and closes again');
      await page.run('document.querySelector("#sgm-slug-hot").click()');
      add('"+ N more" opens the group');
    },
  );

SCENARIOS['slug-group-flat'] = (golden) =>
  run(
    golden,
    {
      folders: [makeFolder(ALPHA, [sess(ALPHA, 'a1', { slug: 'plan-x', modified: iso(5) }), sess(ALPHA, 'a2', { modified: iso(7) })]), makeFolder(BETA, [sess(BETA, 'b1', { slug: 'plan-x', modified: iso(9) })])],
      prefs: { groupByFolders: false },
    },
    async (page, add) => {
      await call(page, 'renderProjects(cachedProjects, true)');
      add('a slug group in the flat list names the folder of its latest session');
    },
  );

SCENARIOS['slug-group-archive'] = (golden) =>
  run(
    golden,
    {
      folders: [makeFolder(ALPHA, [sess(ALPHA, 'g1', { slug: 'plan-x', modified: iso(5) }), sess(ALPHA, 'g2', { slug: 'plan-x', modified: iso(10), archived: 1 }), sess(ALPHA, 'g3', { slug: 'plan-x', modified: iso(15) })])],
      states: { g1: 'running' },
    },
    async (page, add) => {
      await call(page, 'renderProjects(cachedProjects, true)');
      add('a group with a running, an archived and a stopped session');
      await page.env.click('#slug-plan-x .slug-group-archive-btn');
      add('Archive all sessions in group: the running one stops first, archived ones are skipped');
    },
  );

// ---- older, more, show all ----

SCENARIOS['older-toggle'] = (golden) =>
  run(golden, { folders: [manySessions()], visibleCount: 2 }, async (page, add) => {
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

SCENARIOS['older-count-slug'] = (golden) =>
  run(
    golden,
    {
      folders: [
        makeFolder(ALPHA, [sess(ALPHA, 'n1', { modified: iso(5) }), sess(ALPHA, 'o1', { slug: 'old', modified: iso(5 * DAY) }), sess(ALPHA, 'o2', { slug: 'old', modified: iso(5 * DAY + 5) }), sess(ALPHA, 'o3', { slug: 'old', modified: iso(5 * DAY + 10), archived: 1 }), sess(ALPHA, 'o4', { modified: iso(6 * DAY) })]),
      ],
      visibleCount: 1,
    },
    async (page, add) => {
      await call(page, 'renderProjects(cachedProjects, true)');
      add('an older slug group counts its sessions, not the archived one');
      await page.env.click('.sessions-more-toggle');
      add('opened');
    },
  );

SCENARIOS['older-archive'] = (golden) =>
  run(golden, { folders: [manySessions()], visibleCount: 2, states: { m5: 'running' } }, async (page, add) => {
    await call(page, 'renderProjects(cachedProjects, true)');
    await page.env.click('.sessions-older-archive-btn');
    add('Archive all older sessions: confirmed, running one stopped first');
    await page.refresh();
    add('refreshed after the archive');
  });

SCENARIOS['older-archive-refused'] = (golden) =>
  run(golden, { folders: [manySessions()], visibleCount: 2, dialogs: { confirm: false } }, async (page, add) => {
    await call(page, 'renderProjects(cachedProjects, true)');
    await page.env.click('.sessions-older-archive-btn');
    add('the answer is no: nothing is archived, the list stays folded');
  });

SCENARIOS['older-archive-none'] = (golden) =>
  run(
    golden,
    {
      folders: [makeFolder(ALPHA, [sess(ALPHA, 'n1', { modified: iso(5) }), sess(ALPHA, 'x1', { modified: iso(5 * DAY), archived: 1 })])],
      visibleCount: 1,
    },
    async (page, add) => {
      await call(page, 'renderProjects(cachedProjects, true)');
      add('the older list holds only an archived session');
      await page.env.click('.sessions-older-archive-btn');
      add('nothing to archive: no question, no call');
    },
  );

SCENARIOS['older-all-stale'] = (golden) =>
  run(
    golden,
    {
      folders: [makeFolder(ALPHA, [sess(ALPHA, 's1', { modified: iso(30 * DAY) }), sess(ALPHA, 's2', { modified: iso(31 * DAY) })])],
    },
    async (page, add) => {
      await call(page, 'renderProjects(cachedProjects, true)');
      add('only stale sessions: they show, the folder is collapsed, no older list');
    },
  );

// ---- search ----

SCENARIOS['search-matches'] = (golden) =>
  run(
    golden,
    {
      folders: twoFolders(),
      allFolders: [...twoFolders(), makeFolder(GAMMA, [sess(GAMMA, 'c1', { name: 'Unrelated' })])],
      search: ['a1', 'b2'],
      searchProjects: [GAMMA],
      visibleCount: 1,
    },
    async (page, add) => {
      await page.refresh();
      add('a search: matching sessions only, every one shown, the folder that matched by name collapsed and empty');
      await page.env.click('#si-a1 .session-exclude-btn');
      add('the X leaves a row out of this search');
    },
  );

SCENARIOS['search-flat'] = (golden) =>
  run(
    golden,
    {
      folders: twoFolders(),
      search: ['a1', 'a2', 'b1'],
      prefs: { groupByFolders: false },
    },
    async (page, add) => {
      await page.refresh();
      add('a search in the flat list');
    },
  );

SCENARIOS['search-ends'] = (golden) =>
  run(golden, { folders: twoFolders(), search: ['a1'] }, async (page, add) => {
    await page.refresh();
    add('searching');
    page.w.searchMatchIds = null;
    await page.refresh();
    add('the search ended: nothing remembered as shown');
  });
