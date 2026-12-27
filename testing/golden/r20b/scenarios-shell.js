// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// @ts-check
'use strict';
// The project page: what it declares, routing and refreshing, the working terminal under its header.
// Part of scenarios.js, which says what these scenarios drive and loads them in order.
const { SCENARIOS, run, alpha, many, q, GLOBAL_NAMES } = require('./scenarios-base');
const { iso } = require('./project-page');
const { must } = require('../../must.ts');

// ---- shell: what the page declares, routing, refreshing ----

SCENARIOS['shell-load'] = (golden) =>
  run(golden, { projects: [alpha()], keepLoad: true }, async (page, add) => {
    add('the page loaded: what the scripts called at load (the window.api listeners)');
    add('the names the other scripts call by bare name', {
      extra: {
        types: Object.fromEntries(GLOBAL_NAMES.map((name) => [name, page.env.eval(`typeof ${name}`)])),
        projectWindow: page.env.eval('PROJECT_WINDOW'),
        runNames: page.env.eval('PROJECT_WINDOW_RUN'),
        bodyClass: page.doc.body.className,
        labels: page.env.eval('PROJECT_WINDOW_TAB_LABELS'),
        order: page.env.eval('PROJECT_WINDOW_TAB_ORDER'),
        ttl: page.env.eval('GIT_STATUS_TTL_MS'),
        viewer: page.env.eval('projectViewer === document.getElementById("project-viewer")'),
        main: page.env.eval('mainEl === document.getElementById("main")'),
      },
    });
    add("the listeners are the page's: both window.api subscriptions have one", {
      extra: { plan: page.env.fake.listeners('onProjectPlanChanged').length, note: page.env.fake.listeners('onProjectNoteChanged').length },
    });
  });

SCENARIOS['shell-hide-chrome'] = (golden) =>
  run(golden, many(), async (page, add) => {
    await page.open('p1');
    add('the project page is shown');
    await page.env.run((w) => w.hideProjectChrome());
    add('hideProjectChrome: the Overview is closed for the page, the viewer hidden');
    await page.env.run((w) => w.enterWorking(page.project('p1'), page.project('p1').sessions[0]));
    page.log.splice(0);
    await page.env.run((w) => w.hideProjectChrome());
    add('hideProjectChrome in the working layout also leaves it (and fires resize)');
    await page.env.tick(20);
    add('the resize fired a frame later');
  });

SCENARIOS['shell-remembered-none'] = (golden) =>
  run(golden, many(), async (page, add) => {
    await page.env.run((w) => w.showRememberedProjectView());
    add('no selected project: every viewer hidden, the placeholder shown');
    await page.env.run((w) => w.showProjectHome());
    add('showProjectHome is the same');
  });

SCENARIOS['shell-remembered-overview'] = (golden) =>
  run(golden, many(), async (page, add) => {
    page.w.projectsUi.selectedProjectId = 'p1';
    await page.env.run((w) => w.showRememberedProjectView());
    add('a selected project on its Overview: the page is drawn');
    page.w.setProjectTab('p1', 'plan');
    await page.env.run((w) => w.showProjectHome());
    add('showProjectHome on its Plan tab');
  });

SCENARIOS['shell-remembered-session'] = (golden) =>
  run(golden, many(), async (page, add) => {
    page.w.projectsUi.selectedProjectId = 'p1';
    page.w.rememberProjectSession('p1', 's1');
    await page.env.run((w) => w.showRememberedProjectView());
    add('the Session tab is remembered with a live session: it is shown again');
    page.w.__stoppedShown = new page.w.Set(['s4']);
    page.w.rememberProjectSession('p1', 's4');
    await page.env.run((w) => w.showRememberedProjectView());
    add('a stopped session shown by its messages comes back as that');
    page.w.rememberProjectSession('p1', 's7');
    await page.env.run((w) => w.showRememberedProjectView());
    add('a session with no terminal left falls back to the Overview');
  });

SCENARIOS['shell-remembered-cards-and-grid'] = (golden) =>
  run(golden, many(), async (page, add) => {
    page.w.projectsUi.selectedProjectId = 'p1';
    page.w.rememberProjectSession('p1', 's1');
    page.w.setSessionsTabMode(page.project('p1'), 'cards');
    page.log.splice(0);
    await page.env.run((w) => w.showRememberedProjectView());
    add('the Sessions tab was left on Cards: its cards come back');
    page.w.gridViewActive = true;
    await page.env.run((w) => w.showRememberedProjectView());
    add('with the grid view on, the Overview is drawn instead');
  });

SCENARIOS['shell-leave-views'] = (golden) =>
  run(golden, many(), async (page, add) => {
    await page.open('p1');
    add('the page is shown');
    await page.env.run((w) => w.leaveProjectViews());
    add('leaving: nothing to close, the viewer hidden');
    await page.open('p1');
    page.w.__overviewScope = 'p1';
    page.log.splice(0);
    await page.env.run((w) => w.leaveProjectViews());
    add("with the project's Cards open they are closed for the page");
    await page.env.run((w) => w.enterWorking(page.project('p1'), page.project('p1').sessions[0]));
    page.w.__overviewScope = null;
    page.log.splice(0);
    await page.env.run((w) => w.leaveProjectViews());
    add('leaving from the working layout leaves it too');
  });

// ---- shell: refreshProjectViews ----

SCENARIOS['shell-refresh-other-tab'] = (golden) =>
  run(golden, many({ activeTab: 'stats' }), async (page, add) => {
    page.w.projectsUi.selectedProjectId = 'p1';
    await page.env.run((w) => w.refreshProjectViews());
    add('on another tab only the project list is drawn again');
  });

SCENARIOS['shell-refresh-page'] = (golden) =>
  run(golden, many(), async (page, add) => {
    await page.open('p1', 'settings');
    q(page, '#ws-set-name').focus();
    add('Settings is shown with the name field focused');
    page.project('p1').name = 'Alpha renamed';
    await page.env.run((w) => w.refreshProjectViews());
    add('a project refresh draws the page again and puts the focus back on the field');
    await page.env.run((w) => w.refreshProjectViews({ reason: 'sessions' }));
    add('a sessions refresh only patches the status');
  });

SCENARIOS['shell-refresh-sessions'] = (golden) =>
  run(golden, many(), async (page, add) => {
    await page.open('p1');
    add('the Overview with its cards');
    page.w.__setState('s1', 'attention');
    page.w.__setState('s3', 'running');
    await page.env.run((w) => w.refreshProjectViews({ reason: 'sessions' }));
    add('two sessions changed state: their cards are rebuilt in place, the others left alone');
    page.w.activeTab = 'sessions';
    page.w.__setState('s2', 'ready');
    await page.env.run((w) => w.refreshProjectViews({ reason: 'sessions' }));
    add('the Sessions tab also keeps the project page current');
  });

SCENARIOS['shell-refresh-editing'] = (golden) =>
  run(golden, many(), async (page, add) => {
    await page.open('p1', 'todos');
    await page.env.click('#plan-todo-add');
    add('the todo field is open in the Todos tab and focused');
    await page.env.input('.ws-todo-input', 'half a todo');
    page.w.__setState('s1', 'attention');
    await page.env.run((w) => w.refreshProjectViews());
    add('a refresh while typing a todo only patches the status: the field stays with its text');
    await page.env.keydown('.ws-todo-input', 'Escape');
    await page.env.run((w) => w.refreshProjectViews());
    add('with the field closed the page is drawn again');
  });

SCENARIOS['shell-refresh-no-project'] = (golden) =>
  run(golden, many(), async (page, add) => {
    await page.open('p1');
    page.w.projectsUi.selectedProjectId = null;
    await page.env.run((w) => w.refreshProjectViews());
    add('the viewer is open but nothing is selected: it hides and the placeholder shows');
    page.w.projectsUi.selectedProjectId = 'p2';
    await page.env.run((w) => w.refreshProjectViews());
    add('a hidden viewer is left alone');
  });

SCENARIOS['shell-refresh-working'] = (golden) =>
  run(golden, many(), async (page, add) => {
    page.w.projectsUi.selectedProjectId = 'p1';
    await page.env.run((w) => {
      w.activeSessionId = 's1';
      w.onSessionShown('s1');
    });
    add('the working layout for s1');
    await page.env.run((w) => w.refreshProjectViews({ reason: 'sessions' }));
    add('a sessions refresh in the working layout patches the header and checks the terminal');
    await page.env.run((w) => w.refreshProjectViews());
    add('a project refresh draws the header again');
    page.w.__setState('s1', 'stopped');
    await page.env.run((w) => w.refreshProjectViews({ reason: 'sessions' }));
    add('the session stopped: the header stays, the terminal stays behind its banner');
    page.w.activeSessionId = null;
    page.w.projectsUi.selectedProjectId = null;
    await page.env.run((w) => w.refreshProjectViews());
    add('no session and no selected project: the working layout is left');
  });

// ---- working: the terminal under the project's header ----

SCENARIOS['working-enter'] = (golden) =>
  run(golden, many(), async (page, add) => {
    await page.env.run((w) => {
      w.activeSessionId = 's3';
      w.onSessionShown('s3');
    });
    add('showSession(s3) ends in onSessionShown: the project of the session is selected, its Backend track too');
    await page.env.tick(20);
    add('a frame later the window gets a resize');
    await page.env.run((w) => w.onSessionShown('s1'));
    add('another session of the project: already working, so no resize');
    await page.env.tick(20);
    add('...and nothing a frame later');
  });

SCENARIOS['working-on-session-shown-guards'] = (golden) =>
  run(golden, many(), async (page, add) => {
    page.w.activeTab = 'stats';
    await page.env.run((w) => w.onSessionShown('s1'));
    add('on another tab nothing happens');
    page.w.activeTab = 'sessions';
    page.w.gridViewActive = true;
    await page.env.run((w) => w.onSessionShown('s1'));
    add('the grid view on: working is left');
    page.w.gridViewActive = false;
    page.w.sessionMap.set('x1', { sessionId: 'x1', projectPath: '/demo/elsewhere', modified: iso(1) });
    await page.env.run((w) => w.onSessionShown('x1'));
    add('a session outside every project: working is left');
    await page.env.run((w) => w.onSessionShown('s1'));
    add("the Sessions tab shows a project's session under its page too");
  });

SCENARIOS['working-messages'] = (golden) =>
  run(golden, many(), async (page, add) => {
    page.w.activeTab = 'stats';
    await page.env.run((w) => w.onMessagesShown(page.project('p1').sessions[0]));
    add('on another tab nothing happens');
    page.w.activeTab = 'projects';
    await page.env.run((w) => w.onMessagesShown(must(page.project('p1').tracks[0]).sessions[1]));
    add('messages of a stopped session use the working layout');
    await page.env.run((w) => w.onMessagesShown({ sessionId: 'x2', projectPath: '/demo/elsewhere' }));
    add('a session of no project changes nothing');
  });

SCENARIOS['working-task-log'] = (golden) =>
  run(golden, many(), async (page, add) => {
    await page.env.run((w) => w.onTaskLogShown());
    add('no selected project: nothing');
    page.w.projectsUi.selectedProjectId = 'p2';
    page.w.activeTab = 'stats';
    await page.env.run((w) => w.onTaskLogShown());
    add('on another tab: nothing');
    page.w.activeTab = 'projects';
    await page.env.run((w) => w.onTaskLogShown());
    add('a task log opens on the Session tab with no session behind it');
  });

SCENARIOS['working-header-height'] = (golden) =>
  run(golden, many(), async (page, add) => {
    await page.env.run((w) => {
      w.activeSessionId = 's1';
      w.onSessionShown('s1');
    });
    add('working, the header has no height yet', { extra: { measured: page.env.eval('workingHeaderHeight') } });
    page.geometry.header = 132;
    const first = await page.env.run((w) => w.syncWorkingHeaderHeight());
    add('measured 132: --ws-head-h is set', { extra: { returned: first, measured: page.env.eval('workingHeaderHeight') } });
    const second = await page.env.run((w) => w.syncWorkingHeaderHeight());
    add('the same height again changes nothing', { extra: { returned: second } });
    page.geometry.header = 150.4;
    await page.resize('#project-viewer');
    add('the header grew: the observer sets the variable and refits the terminal (resize)');
    await page.env.tick(20);
    page.geometry.header = 0;
    const none = await page.env.run((w) => w.syncWorkingHeaderHeight());
    add('a height of 0 is ignored', { extra: { returned: none } });
    await page.env.run((w) => w.leaveWorking());
    page.geometry.header = 99;
    const off = await page.env.run((w) => w.syncWorkingHeaderHeight());
    add('not working: nothing is measured', { extra: { returned: off } });
  });

SCENARIOS['working-leave'] = (golden) =>
  run(golden, many(), async (page, add) => {
    await page.env.run((w) => w.leaveWorking());
    add('not working: leaving does nothing');
    await page.env.run((w) => {
      w.activeSessionId = 's1';
      w.onSessionShown('s1');
    });
    await page.env.tick(20);
    page.log.splice(0);
    await page.env.run((w) => w.leaveWorking());
    add('leaving: the class goes, the Sessions bar syncs, a resize follows');
    await page.env.tick(20);
    add('the resize a frame later');
  });

SCENARIOS['working-ensure-visible'] = (golden) =>
  run(golden, many(), async (page, add) => {
    const ensure = (/** @type {{ force?: boolean, refit?: boolean } | undefined} */ options = undefined) => page.env.run((w) => w.ensureWorkingTerminalVisible(page.project('p1'), options));
    await ensure();
    add('not working: nothing');
    page.w.projectsUi.selectedProjectId = 'p1';
    await page.env.run((w) => {
      w.activeSessionId = 's1';
      w.onSessionShown('s1');
    });
    q(page, '.terminal-container').classList.remove('visible');
    page.log.splice(0);
    await ensure();
    add('a healthy working layout with the terminal hidden: it is marked visible and fitted');
    await ensure();
    add('nothing to repair and no refit: no fit');
    await ensure({ refit: true });
    add('refit asked: fitted');
    q(page, '#main').classList.remove('project-working');
    q(page, '#project-viewer').style.display = 'none';
    q(page, '#terminal-area').style.display = 'none';
    q(page, '#terminal-header').style.display = 'none';
    q(page, '#placeholder').style.display = '';
    await ensure();
    add('everything lost: class, viewer, terminal area and header are brought back');
    page.w.__overviewOpen = true;
    q(page, '#main').classList.remove('project-working');
    await ensure();
    add('with the Overview open nothing is touched');
    page.w.__overviewOpen = false;
    q(page, '#jsonl-viewer').style.display = '';
    await ensure();
    add('the transcript showing: nothing is touched');
    q(page, '#jsonl-viewer').style.display = 'none';
    page.w.activeTaskView = { id: 'task' };
    await ensure();
    add('a task view: nothing is touched');
    page.w.activeTaskView = null;
    page.w.activeSessionId = 's6';
    await ensure();
    add('a session of another project: nothing is touched');
    page.w.activeSessionId = 'missing';
    await ensure();
    add('a session with no terminal: nothing is touched');
    page.w.activeSessionId = null;
    await ensure();
    add('no active session: nothing');
  });

SCENARIOS['working-apply-session-status'] = (golden) =>
  run(golden, many(), async (page, add) => {
    page.w.tasksByPath.set('/demo/alpha', {
      tasks: [
        { name: 'build', run: { running: true } },
        { name: 'lint', run: null },
      ],
    });
    page.w.tasksByPath.set('/demo/alpha-app', { tasks: [{ name: 'serve', run: { running: true } }] });
    await page.open('p1');
    add('the Overview with two running tasks on the Tasks button');
    page.w.tasksByPath.delete('/demo/alpha-app');
    page.w.__setState('s2', 'attention');
    await page.env.run((w) => w.applySessionStatus(page.project('p1')));
    add('one task left: the badge says 1; the card of the session that moved is rebuilt');
    page.w.tasksByPath.clear();
    await page.env.run((w) => w.applySessionStatus(page.project('p1')));
    add('no task: the badge hides');
    await page.env.run((w) => w.cardSessionKey(page.project('p1').sessions));
    await page.open('p1', 'git');
    page.w.__gitView = 'worktrees';
    page.log.splice(0);
    await page.env.run((w) => w.applySessionStatus(page.project('p1')));
    add('the Git tab on Worktrees: the worktrees count their sessions');
    page.w.__gitView = 'changes';
    await page.env.run((w) => w.applySessionStatus(page.project('p1')));
    add('the Git tab on another view: nothing');
    await page.open('p1', 'plan');
    page.w.__setState('s1', 'ready');
    await page.env.run((w) => w.applySessionStatus(page.project('p1')));
    add('only the Overview tab has cards to patch');
  });

SCENARIOS['working-card-session-key'] = (golden) =>
  run(golden, many(), async (page, add) => {
    const key = await page.env.run((w) => w.cardSessionKey(page.project('p1').sessions));
    const empty = await page.env.run((w) => w.cardSessionKey([]));
    add('the key of a list of sessions and states', { extra: { key, empty } });
  });
