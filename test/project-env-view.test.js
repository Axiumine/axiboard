// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
const srcPaths = require('../testing/paths');
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

// The Env tab's sidebar: the project folder and each attached folder with its
// local.sh, a + where there is none, a warning where Git would commit it,
// and the rules of what a session loads (env-files-model.js, shared with the phone).

const read = (file) => fs.readFileSync(srcPaths.file(file), 'utf8');
// Arrays made inside the vm context have its prototypes; compare them as plain data.
const plain = (value) => JSON.parse(JSON.stringify(value));

// React now (src/renderer/views/project-env/EnvTab.tsx): envEntries, a Row and the Rules, drawn as
// static markup; filesRoots is still the Files tab's (files-tab.ts), as the page gives it.
function loadTab() {
  const context = vm.createContext({
    pathBasename: (p) => p.split('/').filter(Boolean).pop(),
    folderChipLabel: (project, folder) => folder.path.split('/').filter(Boolean).pop() + (folder.branch ? ` · ${folder.branch}` : ''),
  });
  // The Files tab is TypeScript now (views/project-files/files-tab.ts): filesRoots as the global it was.
  vm.runInContext(require('../testing/project-files-classic').projectFilesScript({ names: ['filesRoots'] }), context);
  const React = require('react');
  const { renderToStaticMarkup } = require('react-dom/server');
  const { envEntries, Row, Rules, envTabPage } = require('../src/renderer/views/project-env/EnvTab.tsx');
  // R23e: the tab imports what it reads; envTabPage is its seam for the page's stand-ins.
  Object.assign(envTabPage, {
    filesRoots: context.filesRoots,
    icons: () => ({ dashboard: () => '<svg data-icon="project"></svg>', folder: () => '<svg data-icon="folder"></svg>', plus: () => '<svg data-icon="plus"></svg>' }),
    shortPathLabel: (p) => p.replace('/home/dev', '~'),
  });
  return {
    envEntries,
    envRowHtml: (entry, selected) => renderToStaticMarkup(React.createElement(Row, { entry, selected })),
    envRulesHtml: () => renderToStaticMarkup(React.createElement(Rules)),
    EnvFilesModel: require('../shared/src/env-files-model.ts'),
  };
}

const project = {
  id: 'p1',
  name: 'Demo',
  root: '/home/dev/Axiboard/demo',
  folders: [
    { path: '/home/dev/code/app', mode: 'in-place' },
    { path: '/home/dev/Axiboard/demo/repos/api', mode: 'worktree', branch: 'demo' },
    { path: '/home/dev/code/"odd" <name>', mode: 'in-place' },
  ],
};
const entries = [
  { path: project.root, kind: 'project', filePath: `${project.root}/local.sh`, exists: true, gitIgnored: null },
  { path: '/home/dev/code/app', kind: 'folder', filePath: '/home/dev/code/app/local.sh', exists: false, gitIgnored: false },
  { path: '/home/dev/Axiboard/demo/repos/api', kind: 'worktree', filePath: '/home/dev/Axiboard/demo/repos/api/local.sh', exists: true, gitIgnored: false },
  { path: '/home/dev/code/"odd" <name>', kind: 'folder', filePath: '/home/dev/code/"odd" <name>/local.sh', exists: true, gitIgnored: true },
];

test("the sidebar lists the project folder, then each attached folder in order, with the Files tab's labels", () => {
  const tab = loadTab();
  const rows = tab.envEntries(project, { entries });
  assert.deepEqual(plain(rows.map((r) => [r.label, r.kind, r.exists])), [
    ['Project', 'project', true],
    ['app', 'folder', false],
    ['api · demo', 'worktree', true],
    ['"odd" <name>', 'folder', true],
  ]);
  assert.deepEqual(plain(tab.envEntries(project, { entries: null })), [], 'nothing before main answers');
  assert.deepEqual(plain(tab.envEntries(project, { entries: entries.slice(0, 1) }).map((r) => r.label)), ['Project'], 'only what main knows');
});

test('a row: + where the file is missing, a warning where Git would commit it, quotes kept out of attributes', () => {
  const tab = loadTab();
  const [projectRow, missing, unignored, odd] = tab.envEntries(project, { entries }).map((entry, i) => tab.envRowHtml(entry, i === 0));

  assert.match(projectRow, /class="ws-env-row selected"/);
  assert.match(projectRow, /data-icon="project"/);
  assert.ok(!projectRow.includes('ws-env-create'), 'the project has its file: no +');
  assert.ok(!projectRow.includes('ws-env-warn'), 'not in a repository: no warning');

  assert.match(missing, /class="ws-env-row missing"/);
  assert.match(missing, /class="ws-env-create"[^>]*aria-label="Create local\.sh in app"/);
  assert.match(missing, /No local\.sh yet/);
  assert.match(missing, /class="ws-env-open"[^>]*disabled/);
  assert.ok(!missing.includes('ws-env-warn'), 'no file, nothing to commit');

  assert.match(unignored, /Not ignored by Git/);
  assert.match(unignored, /class="ws-env-exclude" data-path="\/home\/dev\/Axiboard\/demo\/repos\/api"/);

  assert.ok(!odd.includes('ws-env-warn'), 'ignored by Git: no warning');
  assert.ok(odd.includes('data-path="/home/dev/code/&quot;odd&quot; &lt;name&gt;"'), 'the path cannot end the attribute');
  assert.ok(odd.includes('&quot;odd&quot; &lt;name&gt;</span>') || odd.includes('"odd" &lt;name&gt;</span>'));
});

test('the rules at the top, and the load order above the editor, are the shared words', () => {
  const tab = loadTab();
  const rules = tab.envRulesHtml();
  assert.equal((rules.match(/<li>/g) || []).length, tab.EnvFilesModel.ENV_RULES.length);
  assert.match(rules, /loads only the project(&#39;|&#x27;|')s file/);
  assert.match(rules, /the folder wins/);
  assert.match(rules, /sessions started after you save/);
  assert.equal(tab.EnvFilesModel.loadOrderText('project'), 'Sessions started here load only this file.');
  assert.equal(tab.EnvFilesModel.loadOrderText('folder'), "Sessions started here load the project's local.sh first, then this one.");
  assert.equal(tab.EnvFilesModel.loadOrderText('worktree'), tab.EnvFilesModel.loadOrderText('folder'));
});

test('the IPC of the tab is in the preload, in main, and Env opens in a window of its own', () => {
  const preload = require('../testing/preload-source').preloadSource();
  // main.js's handlers, in ipc/project-files.ts since WP-24.
  // Prettier may put the channel on the line after the bracket.
  const main = read('src/main/ipc/project-files.ts').replace(/\(\s+/g, '(');
  for (const channel of ['project-env-files', 'create-project-env-file', 'exclude-project-env-file']) {
    assert.ok(preload.includes(`ipcRenderer.invoke('${channel}'`), `preload calls ${channel}`);
    assert.ok(main.includes(`ipcMain.handle('${channel}'`), `main handles ${channel}`);
  }
  // The tab is React now: it imports the shared model and reads the Files tab's roots when it draws.
  const tab = fs.readFileSync(path.join(__dirname, '../src/renderer/views/project-env/EnvTab.tsx'), 'utf8');
  assert.match(tab, /import \* as EnvFilesModel from '[./]+shared\/src\/env-files-model';/);
  assert.match(tab, /envTabPage\.filesRoots\(project\)/);
  // R24: the page's module entry as the classic tag of its bundle, its vendor tags where they were (testing/classic/pages.js).
  const withVendorTags = require('../testing/classic/pages').withVendorTags;
  assert.ok(withVendorTags(read('public/index.html'), 'index').includes('<script src="islands-index.js"></script>'));
});
