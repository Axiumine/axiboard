// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// @ts-check
'use strict';
// The project page: its header, the tabs, the Overview tab, tracks and git.
// Part of scenarios.js, which says what these scenarios drive and loads them in order.
const { SCENARIOS, run, planData, filesOf, alpha, single, beta, STATES, many, q, GIT } = require('./scenarios-base');
const { makeProject, iso } = require('./project-page');
const { must } = require('../../must.ts');

// ---- header: the page's header, its chips and buttons ----

SCENARIOS['header-variants'] = golden => run(golden, {
  projects: [
    alpha({ hasNote: true, iconUrl: 'file:///demo/icons/p1.png' }),
    makeProject('p2', { name: 'Beta <b>', root: '/demo/beta', status: 'done', folders: [] }),
    makeProject('p3', { name: 'Gamma', root: '/demo/gamma', snoozedUntil: '2026-02-01T09:00:00.000Z', folders: [{ path: '/demo/gamma-lib', mode: 'in-place' }] }),
  ],
  states: STATES,
}, async (page, add) => {
  await page.open('p1');
  add('a project with a note, an icon and two folders');
  await page.open('p2');
  add('a done project with a name that needs escaping and no folders');
  await page.open('p3');
  add('a snoozed project with one folder');
  page.w.tasksByPath.set('/demo/gamma', { tasks: [{ name: 'dev', run: { running: true } }] });
  await page.open('p3');
  add('with a running task the Tasks button shows its count');
});

SCENARIOS['header-buttons'] = golden => run(golden, many(), async (page, add) => {
  await page.open('p1');
  page.log.splice(0);
  await page.env.click('#ws-new');
  add('New session: the menu for the project, anchored on the button');
  await page.env.click('#ws-more');
  add('the More button shows the project menu as on the page');
  await page.menuClick('Rename Alpha');
  add('an item of the menu runs');
  await page.env.click('#ws-note');
  add('Note opens the project note');
  await page.env.click('#ws-tasks');
  add('Tasks opens the task popover for the project and its folders');
  await page.env.click('#ws-schedules');
  add('Schedules opens the schedule menu');
  await page.env.click('#ws-add-folder');
  add('the folder chip asks for a folder to attach');
  await page.env.click('.ws-chip--folder[data-path="/demo/alpha-app"] .ws-chip-x');
  add('detaching the first folder asks about it');
  await page.env.click('.ws-chip--folder[data-path="/demo/alpha-wt"] .ws-chip-x');
  add('detaching the worktree asks about it');
});

SCENARIOS['header-session-tab'] = golden => run(golden, { projects: [alpha(), beta(), bare2()], states: { s6: 'running' } }, async (page, add) => {
  await page.open('p3');
  add('a project with no open session has no Sessions tab');
  await page.open('p2');
  add('a project with an open session shows the Sessions tab with its state dot');
  page.w.rememberProjectSession('p2', 's6');
  await page.env.run(w => w.renderOverview());
  add('with a session in focus its title is the tab\'s tooltip');
  page.w.__setState('s6', 'attention');
  await page.env.run(w => { w.refreshProjectViews({ reason: 'sessions' }); w.renderOverview(); });
  add('the tab\'s dot follows the state, and so does the card');
});

/** A project with nothing, p3. */
function bare2() { return makeProject('p3', { name: 'Gamma', root: '/demo/gamma' }); }

// ---- tabs: the tab bar and the tabs the page hosts ----

SCENARIOS['tabs-each'] = golden => run(golden, many({ git: { p1: { ok: true, byPath: {} } } }), async (page, add) => {
  await page.open('p1');
  add('Overview');
  for (const tab of ['plan', 'todos', 'files', 'git', 'knowledge', 'env', 'settings', 'overview']) {
    await page.env.click(`.ws-tab[data-tab="${tab}"]`);
    add(`the ${tab} tab: the page header, the tab bar and the hosted view's call`);
  }
});

SCENARIOS['tabs-session-tab'] = golden => run(golden, many(), async (page, add) => {
  await page.open('p1');
  await page.env.click('.ws-tab--session');
  add('Sessions with open sessions but none remembered: the split of the tab');
  page.w.rememberProjectSession('p1', 's1');
  page.log.splice(0);
  await page.env.run(w => w.showProjectTab(page.project('p1'), 'session'));
  add('Sessions with a remembered one: it is shown');
  page.w.setSessionsTabMode(page.project('p1'), 'cards');
  await page.env.run(w => w.showProjectTab(page.project('p1'), 'session'));
  add('Sessions left on Cards: the cards');
  page.w.setSessionsTabMode(page.project('p1'), 'terminal');
  must(page.w.projectsUi.navigationByProject.get('p1')).sessionId = null;
  for (const id of ['s1', 's2', 's3', 's4']) { page.w.openSessions.delete(id); }
  await page.env.run(w => w.showProjectTab(page.project('p1'), 'session'));
  add('Sessions with nothing open and nothing remembered, not working: the Overview');
});

SCENARIOS['working-keeps-chat'] = golden => run(golden, many(), async (page, add) => {
  await page.env.run(w => { w.activeSessionId = 's1'; w.onSessionShown('s1'); });
  add('a session shown makes the tab Terminal');
  page.w.setSessionsTabMode(page.project('p1'), 'chat');
  page.log.splice(0);
  await page.env.run(w => { w.activeSessionId = 's3'; w.onSessionShown('s3'); });
  add('a session shown while the tab is Chat keeps Chat: the tab\'s mode is not set again');
  must(page.w.projectsUi.navigationByProject.get('p1')).sessionId = null;
  page.log.splice(0);
  await page.env.run(w => w.showProjectTab(page.project('p1'), 'session'));
  add('Sessions left on Chat with open sessions but none remembered: the Chat shows one (showProjectChat)');
});

SCENARIOS['tabs-session-while-working'] = golden => run(golden, many(), async (page, add) => {
  await page.env.run(w => { w.activeSessionId = 's1'; w.onSessionShown('s1'); });
  add('working');
  must(page.w.projectsUi.navigationByProject.get('p1')).sessionId = null;
  for (const id of ['s1', 's2', 's3', 's4']) { page.w.openSessions.delete(id); }
  await page.env.run(w => w.showProjectTab(page.project('p1'), 'session'));
  add('the Session tab stays on screen for a task log with no session behind it');
  await page.env.run(w => w.showProjectTab(page.project('p1'), 'plan'));
  add('another tab while working goes back to the page: the terminal area is hidden');
});

SCENARIOS['tabs-window-buttons'] = golden => run(golden, many(), async (page, add) => {
  await page.open('p1');
  page.log.splice(0);
  await page.env.click('.ws-tab-window[data-window-tab="plan"]');
  add('the pop-out button of Plan opens it in a window of its own');
  await page.env.click('.ws-tab-window[data-window-tab="files"]');
  add('Files first leaves the Files view for the window');
  await page.env.click('.ws-tab-window[data-window-tab="settings"]');
  add('Settings');
});

SCENARIOS['tabs-overflow'] = golden => run(golden, many({ tabsOverflow: true }), async (page, add) => {
  await page.open('p1');
  const scroll = () => ({ scrollLeft: q(page, '.ws-tabs').scrollLeft, classes: q(page, '.ws-tabs').className, boxes: page.doc.querySelectorAll('.tabs-scroll').length, arrows: page.doc.querySelectorAll('.tabs-arrow').length });
  add('the bar is wider than its box: the fade on the right', { extra: scroll() });
  await page.env.click('.ws-tab[data-tab="settings"]');
  add('the last tab opened: the bar scrolls it into sight', { extra: scroll() });
  await page.env.run(w => w.refreshProjectViews());
  add('the page drawn again keeps where the bar was scrolled to', { extra: scroll() });
  q(page, '.ws-tabs').scrollLeft = 0;
  await page.env.dispatch('.ws-tabs', 'scroll');
  add('a scroll back to the start updates the fades', { extra: scroll() });
  await page.env.dispatch('.ws-tabs', 'wheel', { deltaY: 40, deltaX: 0 }, 'WheelEvent');
  add('a vertical wheel turns sideways', { extra: scroll() });
  await page.env.dispatch('.ws-tabs', 'wheel', { deltaY: 10, deltaX: 40 }, 'WheelEvent');
  add('a sideways swipe is left to the bar', { extra: scroll() });
  await page.env.click('.tabs-arrow--right');
  add('the right arrow scrolls by 60% of the width', { extra: scroll() });
  await page.env.click('.tabs-arrow--left');
  add('the left arrow', { extra: scroll() });
  page.geometry.tabsWidth = 1200;
  await page.resize('.ws-tabs');
  add('a wider window: the observer syncs the fades', { extra: scroll() });
});

SCENARIOS['tabs-no-overflow'] = golden => run(golden, many(), async (page, add) => {
  await page.open('p1');
  add('a bar that fits has no fades', { extra: { classes: q(page, '.ws-tabs').className, arrows: page.doc.querySelectorAll('.tabs-arrow').length } });
});

// ---- overview: the Overview tab's page ----

SCENARIOS['overview-no-project'] = golden => run(golden, many(), async (page, add) => {
  await page.env.run(w => w.showProjectOverview());
  add('no selected project: nothing changes');
  await page.env.run(w => w.renderOverview());
  add('renderOverview with nothing selected draws nothing');
});

SCENARIOS['overview-one-session'] = golden => run(golden, { projects: [single()], states: { s1: 'busy' }, files: { p1: filesOf() }, plan: { p1: planData('/demo/alpha') } }, async (page, add) => {
  await page.open('p1');
  add('one session: its row on the General card');
  await page.env.click('.tcard .pane-session');
  add('a click on the row');
});

SCENARIOS['overview-many-sessions'] = golden => run(golden, many(), async (page, add) => {
  await page.open('p1');
  add('tracks as cards: General, Backend, Docs, and the done one collapsed');
  await page.env.run(w => w.showProjectOverview());
  add('shown again: the page is the same');
});

SCENARIOS['overview-done-track'] = golden => run(golden, many(), async (page, add) => {
  await page.open('p1');
  await page.env.click('.tcard--done .tcard-h');
  add('a click on the done track\'s heading opens it', { extra: { open: Object.keys(page.w.projectsUi.doneCardsOpen) } });
  await page.env.click('.tcard--done .tcard-h');
  add('and closes it again');
  await page.env.click('.tcard--done .tcard-new');
  add('its New session button keeps its own job (the card stays closed)');
});

SCENARIOS['overview-visible-count'] = golden => run(golden, many({ visibleCount: 1 }), async (page, add) => {
  await page.open('p1');
  add('only one row per card, "+ N more" in the foot');
  await page.env.click('.tcard[data-track-key="general"] .tcard-more-sessions');
  add('the more button shows the track in the sidebar\'s drawer');
});

SCENARIOS['overview-archived'] = golden => run(golden, many(), async (page, add) => {
  await page.open('p1');
  add('General has an archived session: a closed "1 archived" button');
  await page.env.click('.tcard[data-track-key="general"] .tcard-archived');
  add('opened: the archived list under the foot, the choice saved, the page drawn again');
  await page.env.click('.tcard[data-track-key="general"] .tcard-archived');
  add('closed again');
});

SCENARIOS['overview-working-page'] = golden => run(golden, many(), async (page, add) => {
  await page.env.run(w => { w.activeSessionId = 's1'; w.onSessionShown('s1'); });
  add('the page header and tabs over the terminal: the Session tab is active and its body empty');
  await page.env.click('.ws-tab[data-tab="settings"]');
  add('another tab leaves the terminal');
  await page.env.run(w => w.renderOverview());
  add('renderOverview again');
});

SCENARIOS['overview-tab-meta'] = golden => run(golden, many(), async (page, add) => {
  await page.open('p1');
  add('the Plan and Todos tabs count phases done and open todos once the files are read');
  page.w.projectsUi.files.clear();
  await page.env.run(w => w.renderPlanMeta(page.project('p1')));
  add('renderPlanMeta with nothing read: both empty');
});

// ---- track: track cards and the sidebar drawer ----

SCENARIOS['track-cards'] = golden => run(golden, many({ visibleCount: 10 }), async (page, add) => {
  const project = page.project('p1');
  /** @type {Record<string, unknown>} */
  const cards = {};
  for (const [key, track] of /** @type {Array<[string, import('./types').Track | null | undefined]>} */ ([['general', null], ['backend', project.tracks[0]], ['docs', project.tracks[1]], ['done', project.tracks[2]]])) {
    const card = await page.env.run(w => w.buildTrackCard(project, track));
    cards[`${key}Html`] = page.nodeHtml(card);
  }
  add('buildTrackCard for General, a track with sessions and a CLI, an empty track and a done one', { extra: cards });
});

SCENARIOS['track-cwd-labels'] = golden => run(golden, {
  projects: [alpha({ defaultCwd: '/demo/alpha-app', tracks: [
    { id: 'a', name: 'Inside', cwd: '/demo/alpha/server/api', cli: null, status: 'active', sessions: [] },
    { id: 'b', name: 'Root', cwd: '/demo/alpha', cli: null, status: 'active', sessions: [] },
    { id: 'c', name: 'Outside', cwd: '/demo/other/place', cli: 'opencode', status: 'active', sessions: [] },
  ] })],
}, async (page, add) => {
  const project = page.project('p1');
  /** @type {Record<string, unknown>} */
  const cards = {};
  for (const track of project.tracks) cards[`${track.id}Html`] = page.nodeHtml(await page.env.run(w => w.buildTrackCard(project, track)));
  cards.generalHtml = page.nodeHtml(await page.env.run(w => w.buildTrackCard(project, null)));
  add('the folder a card names: inside the project, the project folder, outside; General with a default folder', { extra: cards });
});

SCENARIOS['track-buttons'] = golden => run(golden, many(), async (page, add) => {
  await page.open('p1');
  page.log.splice(0);
  await page.env.click('.tcard[data-track-key="t1"] .tcard-new');
  add('a card\'s New session button launches from the track');
  await page.env.click('.tcard[data-track-key="general"] .tcard-new');
  add('General\'s');
  await page.env.click('.tcard[data-track-key="t1"] .tcard-more');
  add('the track menu on the dots button');
  await page.menuClick('Rename track');
  add('a track menu item');
  await page.env.dispatch('.tcard[data-track-key="t2"]', 'contextmenu', { clientX: 120, clientY: 80 }, 'MouseEvent');
  add('right-click on a track card: the same menu at the pointer');
  await page.env.dispatch('.tcard[data-track-key="general"]', 'contextmenu', { clientX: 5, clientY: 6 }, 'MouseEvent');
  add('General has no menu of its own');
});

SCENARIOS['track-sessions-of-track'] = golden => run(golden, many(), async (page, add) => {
  const project = page.project('p1');
  const ids = (/** @type {import('./types').Session[]} */ list) => list.map(s => s.sessionId);
  const general = ids(await page.env.run(w => w.sessionsOfTrack(project, 'general')));
  const none = ids(await page.env.run(w => w.sessionsOfTrack(project, null)));
  const backend = ids(await page.env.run(w => w.sessionsOfTrack(project, 't1')));
  const missing = await page.env.run(w => w.sessionsOfTrack(project, 'nope')).then(l => ids(l));
  add('sessions of a track: newest first, archived left out', { extra: { general, none, backend, missing } });
});

SCENARIOS['track-show-in-drawer'] = golden => run(golden, many(), async (page, add) => {
  await page.env.run(w => w.showTrackInDrawer(page.project('p1'), 't1'));
  add('the track\'s list opens in the project\'s drawer, grouped by track', { selectors: { html: '#main', projectsHtml: '#projects-content' } });
  await page.env.run(w => w.showTrackInDrawer(page.project('p1'), 'general'));
  add('General\'s list', { selectors: { html: '#main', projectsHtml: '#projects-content' } });
  await page.env.run(w => w.showTrackInDrawer(page.project('p1'), 'missing'));
  add('a track that is not there: the drawer itself', { selectors: { html: '#main', projectsHtml: '#projects-content' } });
});

SCENARIOS['track-group-index'] = golden => run(golden, many(), async (page, add) => {
  page.w.projectsUi.groupMode = 'track';
  const project = page.project('p1');
  /** @type {Record<string, number>} */
  const at = {};
  for (const key of ['t1', 't2', 't3', 'general', 'missing']) at[key] = await page.env.run(w => w.trackGroupIndex(project, key));
  add('where a track\'s group sits in the Track view', { extra: { at } });
});

SCENARIOS['track-reveal-session'] = golden => run(golden, many(), async (page, add) => {
  const reveal = (/** @type {string} */ id) => page.env.run(w => w.revealSessionInProjects(id));
  await page.env.run(w => w.refreshProjectDrawer('p1'));
  page.log.splice(0);
  const known = await reveal('s3');
  add('a session of a project: the drawer opens, its row is found and scrolled to', { extra: { known }, selectors: { html: '#main', projectsHtml: '#projects-content' } });
  const unknown = await reveal('nope');
  add('an unknown session', { extra: { unknown } });
  page.w.sessionMap.set('x1', { sessionId: 'x1', name: 'Loose', projectPath: '/demo/elsewhere', modified: iso(2) });
  const loose = await reveal('x1');
  add('a session outside every project: the No project drawer and its folder open', { extra: { loose } });
  page.w.projectsUi.groupMode = 'track';
  page.w.visibleSessionCount = 1;
  const past = await reveal('s2');
  add('past the visible count the group\'s list opens too', { extra: { past } });
});

// ---- git: the folders' branch and state ----

SCENARIOS['git-chips'] = golden => run(golden, many({ git: { p1: GIT } }), async (page, add) => {
  await page.open('p1');
  add('the folder chips show each folder\'s branch', { selectors: { html: '.ws-chips' } });
  await page.env.click('.ws-tab[data-tab="settings"]');
  add('the Settings rows: branch and where the folder came from', { selectors: { html: '#ws-set-folders' } });
});

SCENARIOS['git-apply-status'] = golden => run(golden, many({ git: { p1: { ok: false } } }), async (page, add) => {
  await page.open('p1');
  add('git not readable yet: the chips show only the folder names', { selectors: { html: '.ws-chips' } });
  page.env.fake.setResult('getProjectGitStatus', () => Promise.resolve(GIT));
  const changed = await page.env.run(w => w.loadProjectGit(page.project('p1'), { force: true }));
  await page.env.run(w => w.applyGitStatus(page.project('p1')));
  add('forced load with a result, then applyGitStatus: chips patched in place', { extra: { changed }, selectors: { html: '.ws-chips' } });
  await page.env.click('.ws-tab[data-tab="settings"]');
  page.env.fake.setResult('getProjectGitStatus', () => Promise.resolve({ ok: true, byPath: { '/demo/alpha-app': { git: false }, '/demo/alpha-wt': { git: true, branch: 'feature-y', dirty: false } } }));
  const again = await page.env.run(w => w.loadProjectGit(page.project('p1'), { force: true }));
  await page.env.run(w => w.applyGitStatus(page.project('p1')));
  add('on Settings a changed result patches the rows', { extra: { changed: again }, selectors: { html: '#ws-set-folders', chipsHtml: '.ws-chips' } });
});

SCENARIOS['git-ttl'] = golden => run(golden, many({ git: { p1: GIT } }), async (page, add) => {
  const project = page.project('p1');
  const load = (/** @type {{ force?: boolean, refit?: boolean } | undefined} */ options = undefined) => page.env.run(w => w.loadProjectGit(project, options));
  const first = await load();
  add('the first load asks main and reports a change', { extra: { changed: first }, selectors: { html: '.ws-chips' } });
  const second = await load();
  add('within 30 seconds nothing is asked', { extra: { changed: second } });
  await page.env.tick(29000);
  const third = await load();
  add('at 29 s still fresh', { extra: { changed: third } });
  await page.env.tick(2000);
  const fourth = await load();
  add('past 30 s it asks again and finds nothing new', { extra: { changed: fourth } });
  const forced = await load({ force: true });
  add('force asks anyway', { extra: { changed: forced } });
  project.folders.push({ path: '/demo/alpha-extra', mode: 'in-place' });
  const covers = await load();
  add('a folder the cache does not cover makes it ask again', { extra: { changed: covers } });
  page.env.fake.setResult('getProjectGitStatus', () => Promise.resolve({ ok: true, byPath: { ...GIT.byPath, '/demo/alpha-extra': { git: true, branch: 'dev', dirty: false } } }));
  const forced2 = await load({ force: true });
  add('with the new folder in the answer a change is reported', { extra: { changed: forced2 } });
});

SCENARIOS['git-errors'] = golden => run(golden, many({ results: { getProjectGitStatus: () => Promise.reject(new Error('git is gone')) } }), async (page, add) => {
  const project = page.project('p1');
  const rejected = await page.env.run(w => w.loadProjectGit(project));
  add('a rejected call is swallowed: no change', { extra: { changed: rejected } });
  page.env.fake.setResult('getProjectGitStatus', () => Promise.resolve({ ok: false, error: 'not a repository' }));
  const notOk = await page.env.run(w => w.loadProjectGit(project, { force: true }));
  add('an answer that is not ok: no change', { extra: { changed: notOk } });
  page.env.fake.setResult('getProjectGitStatus', () => Promise.resolve(undefined));
  const nothing = await page.env.run(w => w.loadProjectGit(project, { force: true }));
  add('no answer at all: no change', { extra: { changed: nothing } });
  await page.open('p1');
  add('a page drawn meanwhile shows the folder names only', { selectors: { html: '.ws-chips' } });
});

SCENARIOS['git-text-helpers'] = golden => run(golden, many({ git: { p1: { ok: true, byPath: {
  '/demo/alpha-app': { git: true, branch: 'main', dirty: true },
  '/demo/alpha-wt': { git: true, branch: 'feature-x', dirty: false },
  '/demo/plain': { git: false },
} } } }), async (page, add) => {
  const project = page.project('p1');
  await page.env.run(w => w.loadProjectGit(project));
  const folders = [
    { path: '/demo/alpha-app', mode: 'in-place' },
    { path: '/demo/alpha-wt', mode: 'worktree', branch: 'feature-x', sourcePath: '/demo/alpha-app' },
    { path: '/demo/plain', mode: 'in-place' },
    { path: '/demo/unread', mode: 'in-place' },
    { path: '/demo/unread-wt', mode: 'worktree' },
  ];
  /** @type {Record<string, unknown>} */
  const values = {};
  for (const folder of folders) {
    const name = folder.path.split('/').pop() || '';
    values[name] = await page.env.run(w => ({
      git: w.folderGit(project, folder), branch: w.folderBranch(project, folder), chip: w.folderChipLabel(project, folder),
      chipHtml: w.folderChipLabelHtml(project, folder), settings: w.folderSettingsText(project, folder),
    }));
  }
  const chip = await page.env.run(w => w.folderChipHtml(project, { path: '/demo/a&b', mode: 'worktree', branch: 'x<y' }));
  add('the folder texts for in-place and worktree folders, with and without git state', { extra: { values, chipHtml: chip } });
});

SCENARIOS['git-detach-buttons'] = golden => run(golden, many(), async (page, add) => {
  const project = page.project('p1');
  const root = page.doc.createElement('div');
  root.innerHTML = '<div class="row" data-path="/demo/alpha-app"><button class="x">x</button></div><div class="row" data-path="/demo/unknown"><button class="x">x</button></div>';
  page.doc.body.appendChild(root);
  await page.env.run(w => w.bindDetachButtons(project, root, '.x'));
  await page.env.click(must(root.querySelectorAll('.x')[0]));
  add('a button asks to detach the folder its row names');
  await page.env.click(must(root.querySelectorAll('.x')[1]));
  add('a row for a path the project does not have asks nothing');
});
