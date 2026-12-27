// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Scenarios of the Files tab's goldens (files-tab.drive.ts). The tab itself: its folders, the tree, the header and new entries.
import { ROOT, makeProject } from './files-tab.drive-model';
import { sleepTick } from './files-tab.drive-recorder';
import type { Scenario } from './files-tab.drive-recorder';

export const BROWSE_SCENARIOS: Record<string, Scenario> = {
  // The tab for a project with attached folders, then without.
  'tab-with-folders': {
    run: async (d) => {
      await d.draw();
      d.snap('drawn');
      await d.click('.ws-files-root[data-root="/code/app"]');
      d.snap('attached folder tab');
      await d.click('.ws-files-root[data-root="/code/app.worktrees/feature"]');
      d.snap('empty worktree tab');
      await d.click('.ws-files-root[data-root="/work/demo"]');
      d.snap('project tab again');
      await d.click('.ws-files-root[data-root="/work/demo"]');
      d.snap('same tab clicked again');
    },
  },
  'tab-without-folders': {
    page: { project: makeProject(false) },
    run: async (d) => {
      await d.draw();
      d.snap('drawn');
    },
  },
  'tab-folder-detached': {
    run: async (d) => {
      await d.draw();
      await d.click('.ws-files-root[data-root="/code/app"]');
      d.project.folders = [];
      await d.draw();
      d.snap('its folder was detached: back on the project folder');
    },
  },
  'tab-errors': {
    page: { results: { listProjectDirectory: (root: string, rel: string) => Promise.resolve(rel === '' && root === ROOT ? { ok: false, error: 'Cannot <read> the folder' } : { ok: false }) } },
    run: async (d) => {
      await d.draw();
      d.snap('root error');
      await d.click('.ws-files-root[data-root="/code/app"]');
      d.snap('no reason given');
    },
  },
  // Expand, collapse, icons, opening files and the viewer.
  tree: {
    run: async (d) => {
      await d.draw();
      await d.click(d.row('docs'));
      d.snap('docs expanded');
      await d.click(d.row('src'));
      await d.click(d.row('src/util'));
      d.snap('nested folders expanded');
      await d.click(d.row('src/util'));
      d.snap('src/util collapsed');
      await d.click(d.row('docs/notes.md'));
      d.snap('file opened in the editor');
      await d.click(d.row('docs/notes.md'));
      d.snap('same file clicked again');
      await d.click(d.row('README.md'));
      d.snap('another file');
      await d.click(d.row('logo.png'));
      d.snap('a file with no preview opens in its application');
      await d.click(d.row('sock'));
      d.snap('an entry that is not a file does nothing');
      await d.click(d.row('docs'));
      d.snap('docs collapsed');
      await d.call('markSelectedRow', 'CLAUDE.md');
      d.snap('row marked from outside');
    },
  },
  'open-errors': {
    run: async (d) => {
      await d.draw();
      await d.call('openFileInProjectEditor', d.project, 'missing.md', { root: ROOT });
      d.snap('missing file with no tab open');
      await d.click(d.row('README.md'));
      await d.call('openFileInProjectEditor', d.project, 'missing.md', { root: ROOT });
      d.snap('missing file with a tab open');
      d.view.fake.setResult('getDraft', () => ({ base: 'draft text' }));
      await d.call('openFileInProjectEditor', d.project, 'gone.md', { root: ROOT });
      d.snap('missing file with a draft');
      await d.call('openFileInProjectEditor', d.project, 'plan.md', { root: ROOT });
      d.snap('plan.md is not made when opened: the plan is in the database, not a project file any more');
    },
  },
  // The header: the actions, the views, the "More Actions" menu.
  header: {
    run: async (d) => {
      await d.draw();
      d.snap('explorer header');
      await d.click('[data-act="refresh"]');
      d.snap('refresh');
      await d.click(d.row('src'));
      await d.click('[data-act="collapse"]');
      d.snap('collapse folders');
      await d.click('[data-act="expand-all"]').catch(() => undefined);
      await d.click('[data-act="more"]');
      d.snap('more actions menu');
      await d.menuItem('Expand All');
      d.snap('expand all');
      await d.click('[data-act="more"]');
      await d.menuItem('Collapse All');
      d.snap('collapse all');
      await d.click('[data-act="open"]');
      d.snap('open folder');
      d.view.fake.setResult('openPath', () => Promise.resolve({ error: 'Cannot open <it>' }));
      await d.click('[data-act="open"]');
      d.snap('open folder fails');
      await d.click('.ws-files-view[data-view="search"]');
      d.snap('search view');
      await d.click('.ws-files-view[data-view="search"]');
      d.snap('search view again');
      await d.click('[data-act="more"]');
      d.snap('search more menu');
      await d.menuItem('Clear Search Results');
      await d.click('[data-act="search-refresh"]');
      await d.click('.ws-files-view[data-view="explorer"]');
      d.snap('back to the explorer');
      await d.call('setFilesSideView', d.project, d.view.document.getElementById('ws-body'), 'bogus');
      d.snap('an unknown view is ignored');
    },
  },
  'new-entries': {
    run: async (d) => {
      await d.draw();
      await d.click('[data-act="new-file"]');
      d.snap('new file dialog');
      await d.cancelDialog();
      d.snap('cancelled');
      await d.click('[data-act="new-file"]');
      await d.type('#ws-prompt-input', 'notes2.md');
      await d.confirmDialog();
      await sleepTick(d);
      d.snap('file created at the root and opened');
      await d.click(d.row('docs'));
      await d.click(d.row('docs/notes.md'));
      await d.click('[data-act="new-folder"]');
      await d.type('#ws-prompt-input', 'deep/er');
      await d.confirmDialog();
      await sleepTick(d);
      d.snap('folder created next to the selected file, with a folder on the way');
      await d.click('[data-act="new-file"]');
      await d.type('#ws-prompt-input', 'README.md');
      await d.confirmDialog();
      await sleepTick(d);
      d.snap('creation fails');
      await d.click(d.row('docs'));
      await d.click('[data-act="new-file"]');
      await d.type('#ws-prompt-input', 'in-docs.md');
      await d.confirmDialog();
      await sleepTick(d);
      d.snap('new file in the selected folder');
    },
  },
};
