// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// views/knowledge/links.tsx (legacy project-knowledge-links.js): the Node Knowledge tab reached from the Git
// tab's History menus and Changes heading, only for attached folders.
const { test } = require('node:test');
const assert = require('node:assert/strict');

// The TypeScript module (tsx loads it): views/knowledge/links.tsx.
const links = require('../src/renderer/views/knowledge/links.tsx');
const { knState, knImpactState } = require('../src/renderer/views/knowledge/state.ts');
// The page's calls the module makes (views/knowledge/page-deps.ts) are looked up on the window the test builds.
const { pageDeps } = require('../src/renderer/views/knowledge/page-deps.ts');
const { bindPageDeps } = require('../testing/page-deps.js');

/**
 * The page the module reads at call time: window.findTreeProject finds the project, and showProjectTab
 * is where the tab is asked for, so the call knOpenImpact ends in is recorded there, from the tab's state.
 */
function load(projects) {
  const opened = [];
  globalThis.window = {
    findTreeProject: (id) => projects.find((p) => p.id === id) || null,
    projectTab: () => 'files',
    showProjectTab: (project, tab) => {
      if (tab !== 'knowledge') return;
      const s = knState(project);
      const d = knImpactState(s, s.folder);
      opened.push([project.id, s.folder, d.against, d.ref || null]);
    },
  };
  bindPageDeps(pageDeps, () => globalThis.window);
  return { api: links, opened };
}

test('History offers the impact of a commit or of the uncommitted changes, for attached folders only', () => {
  const project = { id: 'p1', folders: [{ path: '/work/api' }] };
  const { api, opened } = load([project]);
  const [commitItem] = api.knGitMenuItems({ projectId: 'p1', folderPath: '/work/api' }, 'commit', { hash: 'abc123' });
  assert.equal(commitItem.id, 'knowledgeImpact');
  commitItem.onClick();
  const [uncommitted] = api.knGitMenuItems({ projectId: 'p1', folderPath: '/work/api' }, 'uncommitted');
  uncommitted.onClick();
  assert.equal(
    JSON.stringify(opened),
    JSON.stringify([
      ['p1', '/work/api', 'since', 'abc123'],
      ['p1', '/work/api', 'uncommitted', null],
    ]),
  );
  assert.equal(api.knGitMenuItems({ projectId: 'p1', folderPath: '/work/api/nested' }, 'commit', { hash: 'x' }).length, 0, "a repository inside a folder is not one of the tab's");
  assert.equal(api.knGitMenuItems({ projectId: 'gone', folderPath: '/work/api' }, 'uncommitted').length, 0);
});

test("the Changes heading's Impact button is not a list/tree toggle", () => {
  const { api } = load([]);
  assert.doesNotMatch(api.knImpactButtonHtml(), /git-view-btn/);
  assert.match(api.knImpactButtonHtml(), /data-kn-act="git-impact"/);
});
