// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// @ts-check
'use strict';
// The sidebar's sessions: rename, headers, the state that a render carries.
// Part of sessions-scenarios.js, which says what these scenarios drive and loads them in order.
const { SCENARIOS, run, call, ALPHA, BETA, sess, twoFolders, manySessions } = require('./sessions-scenarios-base');
const { makeFolder, iso, DAY } = require('./sessions-page');

// ---- rename ----

SCENARIOS['rename-commit'] = (golden) =>
  run(golden, { folders: twoFolders() }, async (page, add) => {
    await call(page, 'renderProjects(cachedProjects, true)');
    await page.env.dispatch('#si-a1 .session-summary', 'dblclick', {}, 'MouseEvent');
    add('double click: an input with the name, focused');
    await page.env.input('#si-a1 .session-rename-input', '  My new name  ');
    add('typing');
    await page.env.keydown('#si-a1 .session-rename-input', 'Enter');
    add('Enter saves: renameSession, the summary is back');
  });

SCENARIOS['rename-empty-and-fallback'] = (golden) =>
  run(golden, { folders: twoFolders() }, async (page, add) => {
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

SCENARIOS['rename-escape'] = (golden) =>
  run(golden, { folders: twoFolders() }, async (page, add) => {
    await call(page, 'renderProjects(cachedProjects, true)');
    await page.env.dispatch('#si-a1 .session-summary', 'dblclick', {}, 'MouseEvent');
    await page.env.input('#si-a1 .session-rename-input', 'Discarded');
    await page.env.keydown('#si-a1 .session-rename-input', 'Escape');
    add('Escape restores the title and saves nothing');
    await page.env.dispatch('#si-a1 .session-summary', 'dblclick', {}, 'MouseEvent');
    add('and the summary opens the input again');
  });

SCENARIOS['rename-blur'] = (golden) =>
  run(golden, { folders: twoFolders() }, async (page, add) => {
    await call(page, 'renderProjects(cachedProjects, true)');
    await page.env.dispatch('#si-b1 .session-summary', 'dblclick', {}, 'MouseEvent');
    await page.env.input('#si-b1 .session-rename-input', 'Renamed by blur');
    await page.run('document.activeElement.blur()');
    add('losing the focus saves');
    await page.refresh();
    add('the next render shows the cleaned title');
  });

SCENARIOS['rename-row-kept'] = (golden) =>
  run(golden, { folders: twoFolders(), states: { b1: 'running' } }, async (page, add) => {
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

SCENARIOS['folder-header'] = (golden) =>
  run(golden, { folders: twoFolders(), tasks: { [ALPHA]: { hasFile: true } } }, async (page, add) => {
    await call(page, 'renderProjects(cachedProjects, true)');
    await page.env.click(`#ph-project-${ALPHA.replace(/[^a-zA-Z0-9_-]/g, '_')}`);
    add('a click on the header collapses the folder');
    await page.refresh();
    add('a refresh keeps it collapsed');
    await page.env.click(`#ph-project-${ALPHA.replace(/[^a-zA-Z0-9_-]/g, '_')} .project-name`);
    add('a click on its name expands it');
  });

SCENARIOS['folder-buttons'] = (golden) =>
  run(golden, { folders: twoFolders(), tasks: { [ALPHA]: { hasFile: true } } }, async (page, add) => {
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

SCENARIOS['folder-archive-refused'] = (golden) =>
  run(golden, { folders: twoFolders(), dialogs: { confirm: false }, states: { a1: 'running' } }, async (page, add) => {
    await call(page, 'renderProjects(cachedProjects, true)');
    await page.env.click(`#ph-project-${ALPHA.replace(/[^a-zA-Z0-9_-]/g, '_')} .project-archive-btn`);
    add('the answer is no');
  });

SCENARIOS['folder-archive-function'] = (golden) =>
  run(
    golden,
    {
      folders: [makeFolder(ALPHA, [sess(ALPHA, 'a1'), sess(ALPHA, 'a2', { archived: 1 }), sess(ALPHA, 'a3')]), makeFolder(BETA, [sess(BETA, 'b1', { archived: 1 })])],
      states: { a3: 'running' },
    },
    async (page, add) => {
      /** @type {unknown[]} */ const out = [];
      out.push(await page.env.run((win) => win.archiveFolderSessions(ALPHA_PATH)));
      add('every session of the folder from the caches', { extra: { result: out[0] } });
      out.push(await page.env.run((win) => win.archiveFolderSessions(ALPHA_PATH)));
      add('nothing left', { extra: { result: out[1] } });
      out.push(await page.env.run((win) => win.archiveFolderSessions(BETA_PATH)));
      add('only archived ones', { extra: { result: out[2] } });
      out.push(await page.env.run((win) => win.archiveFolderSessions('/nowhere')));
      add('an unknown folder', { extra: { result: out[3] } });
      out.push(
        await page.env.run((win) =>
          win.archiveFolderSessions(BETA_PATH, [
            { sessionId: 'z1', archived: 0 },
            { sessionId: 'z2', archived: 0 },
          ]),
        ),
      );
      add('the sessions given: plural in the question', { extra: { result: out[4] } });
    },
  );
const ALPHA_PATH = ALPHA;
const BETA_PATH = BETA;

SCENARIOS['worktree-header'] = (golden) => {
  const wt = `${ALPHA}/.claude/worktrees/fix-login`;
  const wtId = `ph-project-${wt.replace(/[^a-zA-Z0-9_-]/g, '_')}`;
  return run(
    golden,
    {
      folders: [makeFolder(ALPHA, [sess(ALPHA, 'a1')]), makeFolder(wt, [sess(wt, 'w1', { modified: iso(10) })])],
      tasks: { [wt]: { hasFile: true } },
    },
    async (page, add) => {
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
    },
  );
};

SCENARIOS['worktree-hide-refused'] = (golden) => {
  const wt = `${ALPHA}/.claude/worktrees/fix-login`;
  return run(
    golden,
    {
      folders: [makeFolder(ALPHA, [sess(ALPHA, 'a1')]), makeFolder(wt, [sess(wt, 'w1')])],
      dialogs: { confirm: false },
    },
    async (page, add) => {
      await call(page, 'renderProjects(cachedProjects, true)');
      await page.env.click('.worktree-hide-btn');
      add('the answer is no');
      const out = await page.env.run((win) => win.hideWorktree('/x/y/.claude/worktrees/direct'));
      add('hideWorktree called directly', { extra: { result: out } });
    },
  );
};

// ---- state that a render carries ----

SCENARIOS['state-carried'] = (golden) => {
  const wt = `${ALPHA}/.claude/worktrees/fix-login`;
  const projectHeader = `#ph-project-${ALPHA.replace(/[^a-zA-Z0-9_-]/g, '_')}`;
  return run(
    golden,
    {
      folders: [makeFolder(ALPHA, [...manySessions(6).sessions, sess(ALPHA, 'g1', { slug: 'plan-x', modified: iso(5) }), sess(ALPHA, 'g2', { slug: 'plan-x', modified: iso(6) })]), makeFolder(wt, [sess(wt, 'w1')]), makeFolder(BETA, [sess(BETA, 'b1')])],
      visibleCount: 3,
    },
    async (page, add) => {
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
    },
  );
};

SCENARIOS['state-reset-on-return'] = (golden) =>
  run(golden, { folders: twoFolders(), states: { a1: 'running' } }, async (page, add) => {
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

SCENARIOS['stale-folder-collapsed'] = (golden) =>
  run(
    golden,
    {
      folders: [makeFolder(ALPHA, [sess(ALPHA, 'a1', { modified: iso(10 * DAY) })]), makeFolder(BETA, [sess(BETA, 'b1', { modified: iso(DAY) })])],
    },
    async (page, add) => {
      await call(page, 'renderProjects(cachedProjects, true)');
      add('a folder whose latest session is older than the limit starts collapsed');
      await page.env.click(`#ph-project-${ALPHA.replace(/[^a-zA-Z0-9_-]/g, '_')}`);
      add('and opens on a click');
    },
  );

SCENARIOS['pending-session'] = (golden) =>
  run(
    golden,
    {
      folders: [makeFolder(ALPHA, [sess(ALPHA, 'new1', { modified: iso(0), name: 'Just launched' })])],
      states: { new1: 'pending' },
    },
    async (page, add) => {
      await call(page, 'renderProjects(cachedProjects, true)');
      add('a pending session counts as running');
      page.w.pendingSessions.get('new1').exited = true;
      await page.refresh();
      add('its process died: no longer running');
      const running = await page.env.run((win) => [win.isSessionRunning('new1'), win.isSessionRunning('nothing')]);
      add('isSessionRunning', { extra: { running } });
    },
  );

SCENARIOS['ids-helpers'] = (golden) =>
  run(golden, { folders: [] }, async (page, add) => {
    const out = await page.env.run((win) => ({
      slug: win.slugId('plan x/1.2'),
      folder: win.folderId('/Users/me/my project/a.b'),
    }));
    /** @type {unknown} */ const copy = JSON.parse(JSON.stringify(out));
    add('slugId and folderId', { extra: { out: copy } });
  });
