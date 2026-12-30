// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The scenarios the sidebar's Files tab (legacy/files-view.js over files-list.js)
// and the project note panel (legacy/note-panel.js) are captured and compared
// with: made-up demo files and the steps to drive them, written once against
// an abstract Driver. The legacy captures (files.capture.test.ts,
// note.capture.test.ts) run them on the legacy scripts and write the goldens;
// the TypeScript twins (src/renderer/views/files/*.golden.test.tsx) run the
// same steps and must match them.
/// <reference lib="dom" />

import type { Scenario } from './files-page';
import { filesApi, SELECT, LIST, shopAgents, apiClaude, row, shopClaude, todo, post, file, T } from './files-data';
export { NOW, PAGE_STUBS, pageHtml, playScenario, PAGE_NAMES } from './files-page';
export type { Scenario, Env } from './files-page';
export { NOTE_SCENARIOS } from './files-note.fixtures';

export const FILES_SCENARIOS: Record<string, () => Scenario> = {
  'empty-states': () => ({
    results: filesApi({ getMemories: () => Promise.resolve(null), getOpenedFiles: () => Promise.resolve(null) }),
    run: async (d) => {
      await d.call('loadFiles');
      d.snap('nothing loaded: the empty tab');
      await d.change(SELECT, 'agents');
      d.snap('agent files, none');
      await d.change(SELECT, 'opened');
      d.snap('opened files, none');
      await d.change(SELECT, 'bogus');
      d.snap('a value that is not offered goes back to all');
      d.evalPage("searchInput.value = 'nothing here'");
      await d.call('renderFiles', new Set<string>());
      d.snap('a search with no match');
    },
  }),
  'saved-filter-is-restored': () => ({
    results: filesApi(),
    localStorage: { 'files.filter': 'opened' },
    run: async (d) => {
      d.snap('the combo shows the saved filter');
      await d.call('loadFiles');
      d.snap('opened files grouped by project');
    },
  }),
  sections: () => ({
    results: filesApi(),
    run: async (d) => {
      await d.call('loadFiles');
      d.snap('all files: pinned project first, then the others, Opened with its project names');
      await d.change(SELECT, 'agents');
      d.snap('agent files');
      await d.change(SELECT, 'opened');
      d.snap('opened files');
      await d.change(SELECT, 'all');
      d.snap('all files again');
    },
  }),
  'collapsed-groups': () => ({
    results: filesApi(),
    run: async (d) => {
      await d.call('loadFiles');
      await d.click(`${LIST} .project-group .project-header`);
      d.snap('first group closed');
      await d.call('renderFiles');
      d.snap('still closed after a redraw');
      await d.click(`${LIST} .project-group .project-header`);
      d.snap('opened again');
    },
  }),
  search: () => ({
    results: filesApi(),
    run: async (d) => {
      await d.call('loadFiles');
      d.evalPage("searchInput.value = 'agents'");
      await d.call('renderFiles', new Set([shopAgents, apiClaude]));
      d.snap('a search narrows every section');
      d.evalPage("window.__tabs['editorTabs:project:p1'] = [{ path: '/work/demo/shop/src/index.ts', data: {} }]");
      d.evalPage("searchInput.value = 'index'");
      await d.call('renderFiles', new Set<string>());
      d.snap('an open file is found by its path');
      await d.call('loadFiles', { keepSearch: true });
      d.snap('a reload keeps the search');
      await d.call('loadFiles');
      d.snap('a new visit starts without a search');
    },
  }),
  selection: () => ({
    results: filesApi(),
    run: async (d) => {
      await d.call('loadFiles');
      await d.clickWith(row(shopClaude), { ctrlKey: true });
      d.snap('ctrl+click selects a row');
      await d.clickWith(row(apiClaude), { metaKey: true });
      d.snap('cmd+click adds another');
      await d.clickWith(row(shopClaude), { ctrlKey: true });
      d.snap('and takes one out');
      await d.clickWith(row(shopAgents), { shiftKey: true });
      d.snap('shift+click selects a range');
      await d.contextMenu(row(shopAgents));
      d.snap('context menu of the selection');
      await d.pick('Clear selection');
      d.snap('selection cleared');
      await d.clickWith(row(shopClaude), { ctrlKey: true });
      await d.clickWith(row(shopAgents), { ctrlKey: true });
      await d.click('.files-selection-open');
      d.snap('Open: each selected file in a tab, the first one in front');
      await d.clickWith(row(shopClaude), { ctrlKey: true });
      await d.clickWith(row(shopAgents), { ctrlKey: true });
      await d.contextMenu(row(shopAgents));
      await d.pick('Open 2 files in new windows');
      d.snap('each in a window');
      await d.clickWith(row(shopClaude), { ctrlKey: true });
      await d.click('.files-selection-clear');
      d.snap('Clear button');
      await d.clickWith(row(shopClaude), { ctrlKey: true });
      await d.click(row(shopAgents));
      d.snap('a plain click clears and opens');
    },
  }),
  'open-in-viewer': () => ({
    results: filesApi(),
    run: async (d) => {
      await d.call('loadFiles');
      await d.click(row(todo));
      d.snap('click opens the file in the main area editor');
      await d.click(row(todo));
      d.snap('the file is open already: no second read');
      await d.click(row(shopClaude));
      d.snap('a second file, a tab of its own');
      d.evalPage('window.__unsupported = false');
      await d.click(row('/tmp/demo/gone.md'));
      d.snap('a missing file offers to remove it');
      d.evalPage('window.__tabs = {}');
      await d.call('openFileHere', '/work/demo/notes/binary.bin');
      d.snap('a file that cannot be read: an alert');
      d.evalPage('window.__unsupported = true');
      await d.call('openFileHere', '/work/demo/notes/binary.bin');
      d.snap('a file the viewer shows another way');
      d.evalPage('window.__unsupported = false');
      d.setResult('getDraft', () => ({ base: 'old text' }));
      await d.call('openFileHere', '/work/demo/notes/binary.bin');
      d.snap('unsaved text of a file that is gone is still shown');
      await d.call('openFileHere', todo, { line: 3, column: 4 });
      d.snap('go to a location');
    },
  }),
  'pin-and-order': () => ({
    results: filesApi(),
    run: async (d) => {
      await d.call('loadFiles');
      await d.click(`${row(shopClaude)} .files-pin-btn`);
      d.snap('pin an agent file');
      await d.click(`${row(shopClaude)} .files-pin-btn`);
      d.snap('unpin it');
      await d.contextMenu(row(todo));
      d.snap('file menu of a pinned file');
      await d.pick('Move up');
      d.snap('moved up');
      await d.contextMenu(row(post));
      await d.pick('Move down');
      d.snap('moved down');
      await d.contextMenu(row(todo));
      await d.pick('Unpin');
      d.snap('unpinned from the menu');
      await d.click('.files-project-pin');
      d.snap('unpin the pinned project');
      await d.contextMenu('.files-project-pin');
      d.snap('menu of an unpinned project group');
      await d.pick('Pin project to the top');
      d.snap('pinned again from the menu');
      await d.contextMenu('.files-project-pin');
      await d.pick('Unpin project');
      d.snap('and unpinned from the menu');
      d.setResult('setFilePinned', () => Promise.reject(new Error('Disk is full')));
      await d.click(`${row(shopClaude)} .files-pin-btn`);
      d.snap('an error is alerted');
      d.setResult('setFilesProjectPinned', () => Promise.reject(new Error('')));
      await d.click('.files-project-pin');
      d.snap('an error with no message');
    },
  }),
  'drag-pinned': () => ({
    results: filesApi(),
    run: async (d) => {
      await d.call('loadFiles');
      d.snap('two pinned files');
      await d.drag(row(post), 'dragstart');
      d.snap('dragging');
      await d.drag(row(todo), 'dragover', { clientY: 10 });
      d.snap('over the lower half of the other');
      await d.drag(row(todo), 'dragleave');
      await d.drag(row(todo), 'drop', { clientY: 10 });
      d.snap('dropped after it');
      await d.drag(row(post), 'dragend');
      d.snap('drag ended');
      await d.drag(row(post), 'dragstart');
      await d.drag(row(todo), 'dragover', { clientY: 0, types: ['text/plain'] });
      await d.drag(row(todo), 'drop', { clientY: 0, types: ['text/plain'] });
      d.snap('a foreign drag is ignored');
    },
  }),
  // A pinned project's group is dragged by its header onto another of its kind (only one is pinned here: dropping on itself moves nothing).
  'drag-pinned-project': () => ({
    results: filesApi(),
    run: async (d) => {
      await d.call('loadFiles');
      d.snap('a pinned project');
      await d.drag(`${LIST} .files-pinned-project .project-header`, 'dragstart');
      d.snap('dragging its header');
      await d.drag(`${LIST} .files-pinned-project`, 'dragover', { clientY: 10 });
      d.snap('over the group');
      await d.drag(`${LIST} .files-pinned-project`, 'dragleave');
      d.snap('left it');
      await d.drag(`${LIST} .files-pinned-project`, 'dragover', { clientY: 10 });
      await d.drag(`${LIST} .files-pinned-project`, 'drop', { clientY: 10 });
      d.snap('dropped on itself');
      await d.drag(`${LIST} .files-pinned-project .project-header`, 'dragend');
      d.snap('drag ended');
      await d.drag(`${LIST} .files-pinned-project`, 'dragover', { clientY: 0, types: ['text/plain'] });
      d.snap('a foreign drag is ignored');
    },
  }),
  'remove-and-close': () => ({
    results: filesApi(),
    run: async (d) => {
      await d.call('loadFiles');
      d.evalPage("window.__tabs['editorTabs:files'] = [{ path: '/work/demo/notes/todo.txt', data: {} }]");
      await d.windowEvent('editor-tabs-changed');
      await d.tick(1);
      d.snap('an open file has a Close button');
      await d.click(`${row(shopClaude)} .files-remove-btn`);
      d.snap('Remove from list of an unpinned dropped file');
      await d.click(`${row(post)} .files-remove-btn`);
      d.snap('a pinned file asks first');
      await d.click(`${row(todo)} .files-remove-btn`);
      d.snap('Close of an open pinned file');
      d.evalPage('window.__closeResult = false');
      await d.click(`${row(todo)} .files-remove-btn`);
      d.snap('close refused by an editor');
    },
  }),
  'remove-declined': () => ({
    results: filesApi(),
    confirm: false,
    run: async (d) => {
      await d.call('loadFiles');
      await d.click(`${row(post)} .files-remove-btn`);
      d.snap('the user declines');
      await d.click(row('/tmp/demo/gone.md'));
      d.snap('declines to remove a missing file');
    },
  }),
  'missing-pinned': () => ({
    results: filesApi(
      {},
      {
        opened: [],
        pinned: [file('/tmp/demo/lost.md', { exists: false })],
        pinnedProjects: [],
      },
    ),
    run: async (d) => {
      await d.call('loadFiles');
      d.snap('a pinned file that is gone');
      await d.click(row('/tmp/demo/lost.md'));
      d.snap('offers to unpin it');
    },
  }),
  'unsaved-changes': () => ({
    results: filesApi({
      listDrafts: () =>
        Promise.resolve([
          { filePath: '/work/demo/shop/notes.md', updatedAt: T + 60_000, exists: true },
          { filePath: '/work/demo/gone/ghost.md', updatedAt: T + 120_000, exists: false },
        ]),
    }),
    run: async (d) => {
      await d.call('loadFiles');
      d.snap('the unsaved files come first, the tab has a dot');
      d.setResult('listDrafts', () => Promise.resolve([]));
      await d.windowEvent('viewer-drafts-changed');
      await d.tick(500);
      d.snap('drafts changed: the group goes');
      d.setResult('listDrafts', () => Promise.resolve(null));
      await d.windowEvent('viewer-drafts-changed');
      await d.tick(500);
      d.snap('a failed read keeps the list');
      d.evalPage("searchInput.value = 'x'");
      d.setResult('listDrafts', () => Promise.resolve([{ filePath: '/work/demo/shop/notes.md', updatedAt: T, exists: true }]));
      await d.windowEvent('viewer-drafts-changed');
      await d.tick(500);
      await d.call('renderFiles', new Set([shopAgents]));
      d.snap('a search hides the unsaved files');
    },
  }),
  'open-files-follow-the-editors': () => ({
    results: filesApi(),
    run: async (d) => {
      await d.call('loadFiles');
      d.evalPage("window.__tabs['editorTabs:project:p1'] = [{ path: '/work/demo/shop/src/index.ts', data: {} }, { path: '/work/demo/shop-docs/guide.md', data: { projectId: 'p1' } }]");
      d.evalPage("window.__tabs['editorTabs:session:s1'] = [{ path: '/elsewhere/loose.txt', data: null }]");
      await d.windowEvent('editor-tabs-changed');
      await d.tick(1);
      d.snap('files with a tab in an editor are listed');
      await d.change(SELECT, 'opened');
      d.snap('grouped by project under Opened files');
      d.evalPage("delete window.__tabs['editorTabs:session:s1']");
      await d.windowEvent('storage', { key: 'editorTabs:project:p1' });
      await d.tick(1);
      d.snap('a storage event of another window redraws');
      await d.windowEvent('storage', { key: 'unrelated' });
      await d.tick(1);
      d.snap('an unrelated key does not');
      d.evalPage("activeTab = 'sessions'");
      d.evalPage("window.__tabs['editorTabs:project:p2'] = [{ path: '/work/demo/blog/new.md', data: {} }]");
      await d.windowEvent('editor-tabs-changed');
      await d.tick(1);
      d.snap('nothing is drawn while another tab is in front');
    },
  }),
  'dropped-files': () => ({
    results: filesApi({
      addOpenedFiles: (paths: string[]) =>
        Promise.resolve({
          opened: paths.slice(0, 1).map((first) => file(first)),
          pinned: [],
          pinnedProjects: [],
          added: paths.filter((p) => !p.includes('bad')),
          rejected: paths.filter((p) => p.includes('bad')).map((p) => ({ filePath: p, reason: 'Not a file' })),
        }),
    }),
    run: async (d) => {
      await d.call('openDroppedFiles', [], 'here');
      d.snap('nothing dropped');
      await d.call('openDroppedFiles', ['/drop/a.md', '/drop/b.md'], 'here');
      d.snap('two files, in tabs of the Files tab');
      d.evalPage("activeTab = 'sessions'");
      await d.change(SELECT, 'agents');
      await d.call('openDroppedFiles', ['/drop/c.md'], 'here');
      d.snap('another tab in front: the Files tab is brought forward and the filter is All');
      await d.call('openDroppedFiles', ['/drop/d.md', '/drop/bad.md'], 'window');
      d.snap('one rejected, the other in a window');
      d.setResult('addOpenedFiles', () => Promise.resolve(null));
      await d.call('openDroppedFiles', ['/drop/e.md'], 'here');
      d.snap('no answer');
      d.setResult('addOpenedFiles', () => Promise.reject(new Error('')));
      await d.call('openDroppedFiles', ['/drop/e.md'], 'here');
      d.snap('an error');
      d.setResult('addOpenedFiles', () => Promise.resolve({ opened: [], pinned: [], added: [], rejected: [{ filePath: '/drop/bad.md', reason: 'Not a file' }] }));
      await d.call('openDroppedFiles', ['/drop/bad.md'], 'here');
      d.snap('all rejected');
      d.setResult('openFileWindow', () => Promise.resolve(false));
      await d.call('openFileInWindow', '/drop/gone.md');
      d.snap('a window for a file that is gone');
      d.setResult('openFileWindow', () => Promise.reject(new Error('No window')));
      await d.call('openFileInWindow', '/drop/gone.md');
      d.snap('a window that fails');
    },
  }),
  'editor-wiring': () => ({
    results: filesApi(),
    localStorage: { 'editorTabs:files': '[]' },
    run: async (d) => {
      d.evalPage("window.__lastUsed = { path: '/work/demo/notes/todo.txt', loaded: false }");
      await d.call('restoreFilesEditor');
      d.snap('the files open at the last close come back');
      d.evalPage("document.getElementById('placeholder').style.display = 'none'");
      await d.call('restoreFilesEditor');
      d.snap('nothing is restored over another view');
      await d.call('loadFiles');
      const driver = (code: string): unknown => d.evalPage(code);
      const panelOptions = "window.__editorTabs.options.createPanel(document.createElement('div'), { panel: { filePath: '/p', isDirty: () => window.__dirty, flush: async () => window.__log('flush', {}) } }, { shared: 1 })";
      driver(`${panelOptions}; window.__panels.at(-1).options.onSave('/work/demo/shop/CLAUDE.md', 'agent text', {})`);
      await d.tick(0);
      driver(`window.__panels.at(-1).options.onSave('/work/demo/shop/CLAUDE.md', 'agent text', { create: true })`);
      driver(`window.__panels.at(-1).options.onSave('/work/demo/notes/todo.txt', 'text', {})`);
      driver(`window.__panels.at(-1).options.onSave('/work/demo/shop/notes.txt', 'text', {})`);
      d.snap('saves: agent markdown, create, other files');
      driver(`window.__panels.at(-1).options.openFile('/work/demo/notes/todo.txt', { line: 2, column: 1 })`);
      await d.tick(0);
      driver(`window.__panels.at(-1).options.onPopOut()`);
      await d.tick(0);
      d.evalPage('window.__dirty = true');
      driver(`window.__panels.at(-1).options.onPopOut()`);
      await d.tick(0);
      d.snap('go to definition, pop out (saved first when dirty)');
      driver(`window.__editorTabs.options.onSelect({ path: '/work/demo/notes/todo.txt' })`);
      d.record('project name', driver("window.__editorTabs.options.projectName({ path: '/work/demo/blog/post.md' })"));
      driver(`window.__editorTabs.options.onActivate(null)`);
      driver(`window.__editorTabs.options.onActivate({ path: '/work/demo/shop/CLAUDE.md' })`);
      d.snap('tab callbacks');
      driver(`window.__editorTabs.options.onEmpty()`);
      d.snap('the last file closed: the placeholder returns');
      driver(`window.__editorTabs.options.onEmpty()`);
      d.snap('and once is enough');
    },
  }),
  'file-actions': () => ({
    results: filesApi(),
    run: async (d) => {
      await d.call('openFileHere', todo);
      await d.call('openFileHere', shopClaude);
      await d.call('applyFilesViewFileAction', { from: todo, to: '/work/demo/notes/todo-renamed.txt' });
      d.snap('a rename moves the tab');
      await d.call('applyFilesViewFileAction', { from: shopClaude, to: null });
      d.snap('a trashed file closes its tab');
    },
  }),
};
