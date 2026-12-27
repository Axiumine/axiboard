// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
const srcPaths = require('../testing/paths');
const { test } = require('node:test');
const assert = require('node:assert/strict');
const vm = require('node:vm');
const { installProjectList } = require('../testing/project-list-vm');
const { ICONS } = require(srcPaths.file('src/renderer/ui/icons.ts'));

// The tab labels and openProjectTabWindow are TypeScript now (R20b, views/project-page/project-window.ts): the
// classic script that stands for the deleted ones. They find what the page adds (leaveFilesViewForWindow) on window.
const { rendererScript } = require('../testing/renderer-classic');
const labels = rendererScript({ modules: ['views/project-page/project-window'], names: ['PROJECT_WINDOW_TAB_LABELS', 'openProjectTabWindow'] });

function projectMenu(project, opts) {
  const calls = { selected: [], windows: [], starred: [], left: [] };
  const context = vm.createContext({
    window: {
      api: {
        openProjectWindow: (id, tab) => {
          calls.windows.push([id, tab]);
          return true;
        },
        openPath: () => {},
      },
    },
    selectProject: (id, options) => calls.selected.push([id, options.tab]),
    // Before the window opens: what the page shows of the Files tab.
    leaveFilesViewForWindow: (project) => calls.left.push([project.id, calls.windows.length]),
    newSessionItems: () => [],
    snoozeMenuItems: () => [],
    stopAllMenuItems: () => [],
    starIconSvg: (filled) => `<star:${filled}>`,
    toggleProjectStar: (project) => calls.starred.push(project.id),
  });
  context.window.leaveFilesViewForWindow = context.leaveFilesViewForWindow;
  vm.runInContext(labels, context);
  installProjectList(context);
  return { items: context.projectMenuItems(project, opts), calls };
}

test('the project menu has Files and Git just before Settings', () => {
  const { items } = projectMenu({ id: 'p1', root: '/p', status: 'active' });
  const labelsInOrder = items.filter((i) => i.label).map((i) => i.label);
  const at = labelsInOrder.indexOf('Settings');
  assert.deepEqual([...labelsInOrder.slice(at - 2, at + 2)], ['Files', 'Git', 'Settings', 'Open project folder']);
});

test('Files, Git and Settings open their tab on the project page, or in a window of its own from the button beside them', () => {
  const { items, calls } = projectMenu({ id: 'p1', root: '/p', status: 'active' });
  for (const tab of ['files', 'git', 'settings']) {
    const label = { files: 'Files', git: 'Git', settings: 'Settings' }[tab];
    const item = items.find((i) => i.label === label);
    item.onClick();
    assert.equal(item.side.always, true, `${label}'s window button is always in sight`);
    assert.equal(item.side.icon, ICONS.popOut(12));
    assert.equal(item.side.title, `Open ${label} in a window of its own`);
    item.side.onClick();
  }
  assert.deepEqual(JSON.parse(JSON.stringify(calls)), {
    selected: [
      ['p1', 'files'],
      ['p1', 'git'],
      ['p1', 'settings'],
    ],
    windows: [
      ['p1', 'files'],
      ['p1', 'git'],
      ['p1', 'settings'],
    ],
    starred: [],
    left: [['p1', 0]],
  });
});

test('the menu of the page itself has the three rows too', () => {
  const { items } = projectMenu({ id: 'p1', root: '/p', status: 'active' }, { fromPage: true });
  assert.ok(['Files', 'Git', 'Settings'].every((label) => items.some((i) => i.label === label)));
  assert.equal(
    items.some((i) => i.label === 'Open overview'),
    false,
  );
});

test('the project menu stars a project, or takes its star off', () => {
  const plain = projectMenu({ id: 'p1', root: '/p', status: 'active' });
  const star = plain.items.find((i) => i.label === 'Star project');
  assert.equal(star.icon, '<star:true>');
  star.onClick();
  assert.deepEqual([...plain.calls.starred], ['p1']);
  const starred = projectMenu({ id: 'p2', root: '/p', status: 'active', starred: true });
  assert.ok(starred.items.some((i) => i.label === 'Unstar project'));
  assert.equal(
    starred.items.some((i) => i.label === 'Star project'),
    false,
  );
});
