// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// @ts-check
'use strict';
// The folders' branch and state on the project page. Part of scenarios-header.js, which loads it last.
const { SCENARIOS, run, many, GIT } = require('./scenarios-base');
const { must } = require('../../must.ts');

// ---- git: the folders' branch and state ----

SCENARIOS['git-chips'] = (golden) =>
  run(golden, many({ git: { p1: GIT } }), async (page, add) => {
    await page.open('p1');
    add("the folder chips show each folder's branch", { selectors: { html: '.ws-chips' } });
    await page.env.click('.ws-tab[data-tab="settings"]');
    add('the Settings rows: branch and where the folder came from', { selectors: { html: '#ws-set-folders' } });
  });

SCENARIOS['git-apply-status'] = (golden) =>
  run(golden, many({ git: { p1: { ok: false } } }), async (page, add) => {
    await page.open('p1');
    add('git not readable yet: the chips show only the folder names', { selectors: { html: '.ws-chips' } });
    page.env.fake.setResult('getProjectGitStatus', () => Promise.resolve(GIT));
    const changed = await page.env.run((w) => w.loadProjectGit(page.project('p1'), { force: true }));
    await page.env.run((w) => w.applyGitStatus(page.project('p1')));
    add('forced load with a result, then applyGitStatus: chips patched in place', { extra: { changed }, selectors: { html: '.ws-chips' } });
    await page.env.click('.ws-tab[data-tab="settings"]');
    page.env.fake.setResult('getProjectGitStatus', () => Promise.resolve({ ok: true, byPath: { '/demo/alpha-app': { git: false }, '/demo/alpha-wt': { git: true, branch: 'feature-y', dirty: false } } }));
    const again = await page.env.run((w) => w.loadProjectGit(page.project('p1'), { force: true }));
    await page.env.run((w) => w.applyGitStatus(page.project('p1')));
    add('on Settings a changed result patches the rows', { extra: { changed: again }, selectors: { html: '#ws-set-folders', chipsHtml: '.ws-chips' } });
  });

SCENARIOS['git-ttl'] = (golden) =>
  run(golden, many({ git: { p1: GIT } }), async (page, add) => {
    const project = page.project('p1');
    const load = (/** @type {{ force?: boolean, refit?: boolean } | undefined} */ options = undefined) => page.env.run((w) => w.loadProjectGit(project, options));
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

SCENARIOS['git-errors'] = (golden) =>
  run(golden, many({ results: { getProjectGitStatus: () => Promise.reject(new Error('git is gone')) } }), async (page, add) => {
    const project = page.project('p1');
    const rejected = await page.env.run((w) => w.loadProjectGit(project));
    add('a rejected call is swallowed: no change', { extra: { changed: rejected } });
    page.env.fake.setResult('getProjectGitStatus', () => Promise.resolve({ ok: false, error: 'not a repository' }));
    const notOk = await page.env.run((w) => w.loadProjectGit(project, { force: true }));
    add('an answer that is not ok: no change', { extra: { changed: notOk } });
    page.env.fake.setResult('getProjectGitStatus', () => Promise.resolve(undefined));
    const nothing = await page.env.run((w) => w.loadProjectGit(project, { force: true }));
    add('no answer at all: no change', { extra: { changed: nothing } });
    await page.open('p1');
    add('a page drawn meanwhile shows the folder names only', { selectors: { html: '.ws-chips' } });
  });

SCENARIOS['git-text-helpers'] = (golden) =>
  run(
    golden,
    many({
      git: {
        p1: {
          ok: true,
          byPath: {
            '/demo/alpha-app': { git: true, branch: 'main', dirty: true },
            '/demo/alpha-wt': { git: true, branch: 'feature-x', dirty: false },
            '/demo/plain': { git: false },
          },
        },
      },
    }),
    async (page, add) => {
      const project = page.project('p1');
      await page.env.run((w) => w.loadProjectGit(project));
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
        values[name] = await page.env.run((w) => ({
          git: w.folderGit(project, folder),
          branch: w.folderBranch(project, folder),
          chip: w.folderChipLabel(project, folder),
          chipHtml: w.folderChipLabelHtml(project, folder),
          settings: w.folderSettingsText(project, folder),
        }));
      }
      const chip = await page.env.run((w) => w.folderChipHtml(project, { path: '/demo/a&b', mode: 'worktree', branch: 'x<y' }));
      add('the folder texts for in-place and worktree folders, with and without git state', { extra: { values, chipHtml: chip } });
    },
  );

SCENARIOS['git-detach-buttons'] = (golden) =>
  run(golden, many(), async (page, add) => {
    const project = page.project('p1');
    const root = page.doc.createElement('div');
    root.innerHTML = '<div class="row" data-path="/demo/alpha-app"><button class="x">x</button></div><div class="row" data-path="/demo/unknown"><button class="x">x</button></div>';
    page.doc.body.appendChild(root);
    await page.env.run((w) => w.bindDetachButtons(project, root, '.x'));
    await page.env.click(must(root.querySelectorAll('.x')[0]));
    add('a button asks to detach the folder its row names');
    await page.env.click(must(root.querySelectorAll('.x')[1]));
    add('a row for a path the project does not have asks nothing');
  });
