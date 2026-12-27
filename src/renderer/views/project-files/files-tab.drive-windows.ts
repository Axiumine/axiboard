// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Scenarios of the Files tab's goldens (files-tab.drive.ts). The keyboard, selection, the divider, the side editor, the project's window and saving.
import { invoke, must } from '../../../../testing/must';
import { narrowed } from '../../../common/narrow';
import { fieldsIn, isObject } from '../../../common/unknown-values';
import { APP, ROOT } from './files-tab.drive-model';
import { pageNow, sleepTick } from './files-tab.drive-recorder';
import type { Scenario, Step } from './files-tab.drive-recorder';

const keysThatOpenAndCopy: Step = async (d) => {
  await d.draw();
  await d.click(d.row('docs'));
  const first = d.row('docs');
  await d.key(first, 'ArrowDown');
  await d.key(d.row('docs/a b.md'), 'ArrowUp');
  await d.key(first, 'ArrowLeft');
  d.snap('arrow left collapses');
  await d.key(first, 'ArrowRight');
  d.snap('arrow right expands');
  await d.key(first, 'ArrowRight');
  await d.key(d.row('docs/notes.md'), ' ');
  d.snap('space opens a file');
  await d.key(d.row('README.md'), 'Enter', { metaKey: true });
  await d.key(d.row('README.md'), 'ArrowDown', { metaKey: true });
  d.snap('cmd+down');
  await d.key(d.row('README.md'), 'Enter');
  await d.cancelDialog();
  d.snap('enter renames on macOS');
  await d.key(d.row('README.md'), 'F2');
  await d.cancelDialog();
  await d.key(d.row('README.md'), 'c', { metaKey: true });
  d.snap('cmd+c');
  await d.key(d.row('README.md'), 'x', { metaKey: true });
  d.snap('cmd+x marks the row');
  await d.key(d.row('CLAUDE.md'), 'v', { metaKey: true });
  await sleepTick(d);
  d.snap('cmd+v');
  await d.key(d.row('README.md'), 'c', { metaKey: true, altKey: true, shiftKey: true, code: 'KeyC' });
  await d.key(d.row('README.md'), 'c', { metaKey: true, altKey: true, code: 'KeyC' });
  await d.key(d.row('README.md'), 'r', { metaKey: true, altKey: true, code: 'KeyR' });
  d.snap('copy paths and reveal');
};

const keysThatActOnTheTree: Step = async (d) => {
  await d.key(d.row('README.md'), 'Enter', { ctrlKey: true });
  await sleepTick(d);
  d.snap('ctrl+enter opens to the side');
  await d.key(d.row('docs'), 'F', { altKey: true, shiftKey: true, code: 'KeyF' });
  await d.key('#ws-files-list', 'F', { altKey: true, shiftKey: true, code: 'KeyF' });
  d.snap('find in folder');
  await d.key(d.row('README.md'), 'ContextMenu');
  d.snap('context menu key');
  await d.closeMenu();
  await d.key('#ws-files-list', 'ContextMenu');
  d.snap('context menu key on the empty tree');
  await d.closeMenu();
  await d.key('#ws-files-list', 'v', { metaKey: true });
  await d.key(d.row('README.md'), 'Backspace', { metaKey: true });
  await sleepTick(d);
  d.snap('cmd+backspace deletes');
  await d.key(d.row('logo.png'), 'Delete');
  d.snap('delete does nothing on macOS');
  await d.key(d.row('CLAUDE.md'), 'Home');
  d.snap('unknown key');
};

export const WINDOW_SCENARIOS: Record<string, Scenario> = {
  // Keyboard.
  keyboard: {
    page: { platform: 'darwin' },
    run: async (d) => {
      await keysThatOpenAndCopy(d);
      await keysThatActOnTheTree(d);
    },
  },
  'keyboard-linux': {
    run: async (d) => {
      await d.draw();
      await d.key(d.row('README.md'), 'Enter');
      await sleepTick(d);
      d.snap('enter opens on Linux');
      await d.key(d.row('docs'), 'Enter');
      d.snap('enter expands');
      await d.key(d.row('README.md'), 'F2');
      await d.cancelDialog();
      await d.key(d.row('README.md'), 'Delete');
      await sleepTick(d);
      d.snap('delete');
      await d.key(d.row('CLAUDE.md'), 'c', { ctrlKey: true });
      await d.key(d.row('docs'), 'v', { ctrlKey: true });
      await sleepTick(d);
      d.snap('ctrl+c, ctrl+v');
      await d.key(d.row('CLAUDE.md'), 'c', { ctrlKey: true, altKey: true, shiftKey: true });
      d.snap('copy relative path');
    },
  },
  // Selection.
  selection: {
    run: async (d) => {
      await d.draw();
      await d.click('[data-act="more"]');
      await d.menuItem('Enable Selection');
      d.snap('selection on');
      await d.click(`${d.row('README.md')} .ws-file-check`);
      await d.click(d.row('docs'));
      d.snap('one ticked');
      await d.key(d.row('CLAUDE.md'), ' ');
      d.snap('ticked with space');
      await d.click('[data-act="more"]');
      d.snap('selection menu');
      await d.menuItem('Invert Selection');
      d.snap('inverted');
      await d.click('[data-act="more"]');
      await d.menuItem('Select All');
      d.snap('all');
      await d.click('[data-act="more"]');
      await d.menuItem('Deselect All');
      d.snap('none');
      await d.click(`${d.row('sock')} .ws-file-check`);
      await d.click(`${d.row('README.md')} .ws-file-check`);
      await d.click('[data-act="more"]');
      await d.menuItem('Delete 2 Selected…');
      await sleepTick(d);
      d.snap('some could not go');
      await d.click(`${d.row('sock')} .ws-file-check`);
      await d.click('[data-act="more"]');
      await d.menuItem('Cancel Selection');
      d.snap('selection cancelled');
      await d.click('[data-act="more"]');
      await d.menuItem('Enable Selection');
      await d.click(`${d.row('CLAUDE.md')} .ws-file-check`);
      await d.click('[data-act="more"]');
      await d.menuItem('Delete 1 Selected…');
      await sleepTick(d);
      d.snap('all went: selection ends');
      d.view.fake.setResult('trashProjectEntries', () => Promise.resolve({ ok: false, error: 'No Trash' }));
      await d.click('[data-act="more"]');
      await d.menuItem('Enable Selection');
      await d.click(`${d.row('docs')} .ws-file-check`);
      await d.click('[data-act="more"]');
      await d.menuItem('Delete 1 Selected…');
      await sleepTick(d);
      d.snap('trash fails');
    },
  },
  // The divider.
  divider: {
    run: async (d) => {
      await d.draw();
      await d.view.run((win) => {
        const container = must(win.document.querySelector<HTMLElement>('.ws-files'), 'the tab');
        const rect = (w: number) => () => ({ width: w, height: 400, left: 0, top: 0, right: w, bottom: 400, x: 0, y: 0 });
        // defineProperty: jsdom has no layout, and a plain object stands for its DOMRect.
        Object.defineProperty(container, 'getBoundingClientRect', { configurable: true, writable: true, value: rect(1000) });
        Object.defineProperty(must(container.firstElementChild, 'the tree side'), 'getBoundingClientRect', { configurable: true, writable: true, value: rect(260) });
        const handle = must(win.document.querySelector<HTMLElement>('.ws-files-divider'), 'the divider');
        handle.setPointerCapture = () => undefined;
      });
      d.snap('default');
      await d.view.run((win) => {
        const handle = must(win.document.querySelector('.ws-files-divider'), 'the divider');
        const event = (extra: object) => ({ button: 0, pointerId: 1, clientX: 260, preventDefault() {}, ...extra });
        invoke(handle, 'onpointerdown', event({ button: 2 }));
        invoke(handle, 'onpointermove', event({ clientX: 400 }));
        invoke(handle, 'onpointerdown', event({}));
        invoke(handle, 'onpointermove', event({ clientX: 340 }));
      });
      d.snap('dragging');
      await d.view.run((win) => {
        const handle = must(win.document.querySelector('.ws-files-divider'), 'the divider');
        invoke(handle, 'onpointermove', { clientX: 5000 });
        invoke(handle, 'onlostpointercapture');
        invoke(handle, 'onlostpointercapture');
      });
      d.snap('too far: limited, then released');
      await d.key('.ws-files-divider', 'ArrowLeft');
      await d.key('.ws-files-divider', 'ArrowRight');
      await d.key('.ws-files-divider', 'ArrowRight');
      await d.key('.ws-files-divider', 'x');
      d.snap('arrow keys');
      d.view.localStorage.dump();
      await d.draw();
      d.snap('drawn again: the saved width is taken');
    },
  },
  'divider-saved': {
    page: { results: {} },
    run: async (d) => {
      await d.view.run((win) => {
        win.localStorage.setItem('project-files-tree-width:p1', '320');
      });
      await d.draw();
      d.snap('saved width applied');
      await d.view.run((win) => {
        win.localStorage.setItem('project-files-tree-width:p1', 'wide');
      });
      await d.draw();
      d.snap('an invalid saved width is ignored');
    },
  },
  // The side editor and views drawn again.
  'side-editor': {
    run: async (d) => {
      await d.draw();
      await d.rightClick(d.row('README.md'));
      await d.menuItem('Open to the Side');
      await sleepTick(d);
      d.snap('open to the side');
      await d.click(d.row('docs'));
      await d.click(d.row('docs/notes.md'));
      await d.rightClick(d.row('docs/notes.md'));
      await d.menuItem('Open to the Side');
      await sleepTick(d);
      d.snap('another file to the side');
      await d.rightClick(d.row('docs/notes.md'));
      await d.menuItem('Open to the Side');
      await sleepTick(d);
      d.snap('the same file again');
      await d.draw();
      d.snap('drawn again: the editors and the side editor are put back');
      await d.rightClick(d.row('logo.png'));
      d.snap('no side item for an unviewable file');
      await d.closeMenu();
      await d.call('closeSideEditor', { discard: true });
      d.snap('side editor closed');
      await d.call('openFileToSide', d.project, ROOT, 'logo.png');
      d.snap('side: a file without preview');
      await d.call('openFileToSide', d.project, ROOT, 'missing.md');
      d.snap('side: a missing file');
    },
  },
  'file-follows': {
    run: async (d) => {
      await d.draw();
      await d.click(d.row('docs'));
      await d.click(d.row('docs/notes.md'));
      await d.rightClick(d.row('README.md'));
      await d.menuItem('Open to the Side');
      await sleepTick(d);
      await d.rightClick(d.row('docs/notes.md'));
      await d.menuItem('Select for Compare');
      await d.rightClick(d.row('docs/a b.md'));
      await d.menuItem('Copy');
      await d.call('openTimeline', d.project, ROOT, { name: 'notes.md', relativePath: 'docs/notes.md', type: 'file' });
      await sleepTick(d);
      d.snap('before: file open, side editor, compare source, clipboard, timeline');
      await d.call('applyProjectFileAction', { ok: true, action: 'rename', projectPath: ROOT, relativePath: 'docs', newRelativePath: 'text', filePath: `${ROOT}/docs`, newFilePath: `${ROOT}/text` });
      d.snap('a folder renamed');
      await d.call('applyProjectFileAction', { ok: true, action: 'trash', projectPath: ROOT, relativePath: 'README.md', filePath: `${ROOT}/README.md` });
      d.snap('the side file trashed');
      await d.call('applyProjectFileAction', { ok: true, action: 'trash', projectPath: ROOT, relativePath: 'text', filePath: `${ROOT}/text` });
      d.snap('the folder trashed: tabs, timeline, compare source and clipboard go');
      await d.call('applyProjectFileAction', { ok: true, action: 'create', projectPath: ROOT, relativePath: 'new.md', filePath: `${ROOT}/new.md` });
      d.snap('a created file only refreshes the listings');
      await d.call('applyProjectFileAction', { ok: true, action: 'move', projectPath: ROOT, relativePath: 'src', newProjectPath: APP, newRelativePath: 'src', filePath: `${ROOT}/src`, newFilePath: `${APP}/src` });
      d.snap('moved into another folder');
    },
  },
  // The project's window, and revealing a file in the tree.
  reveal: {
    run: async (d) => {
      await d.draw();
      await d.view.run((win) => {
        invoke(win, 'revealInProjectTree', d.project, ROOT, 'src/util/helpers.ts');
      });
      for (let i = 0; i < 4; i++) await d.view.settle();
      d.snap('revealed: folders open, file selected and in sight');
      const reveal = await d.view.run((win) => invoke(win, 'projectTreeReveal', { path: `${ROOT}/docs/notes.md`, data: { projectId: 'p1', root: ROOT } }));
      d.snap(`tree reveal for a tab: ${typeof reveal}`);
      const hidden = await d.view.run((win) => invoke(win, 'projectTreeReveal', { path: `${ROOT}/.git/config`, data: {} }));
      const outside = await d.view.run((win) => invoke(win, 'projectTreeReveal', { path: '/elsewhere/a.md', data: {} }));
      d.snap(`no reveal for a hidden or outside file: ${typeof hidden}, ${typeof outside}`);
    },
  },
  'project-window': {
    page: { windowQuery: '?projectWindow=p1&tab=files' },
    run: async (d) => {
      // The main window left its view in the shared storage.
      await d.view.run((win) => {
        win.localStorage.setItem(
          'projectWindowFiles:p1',
          JSON.stringify({
            at: pageNow(win),
            root: APP,
            trees: [
              { root: ROOT, expanded: ['docs'], selected: 'docs/notes.md' },
              { root: APP, expanded: ['lib'], selected: 'lib/main.js' },
            ],
            files: [{ path: `${APP}/lib/main.js` }],
            side: { root: ROOT, rel: 'README.md' },
          }),
        );
      });
      await d.view.run((win) => {
        win.dispatchEvent(Object.assign(new win.Event('storage'), { key: 'projectWindowFiles:p1', newValue: '1' }));
      });
      await sleepTick(d);
      d.snap("the window took the main window's view");
      await d.view.run((win) => {
        win.localStorage.setItem('projectWindowFiles:p1', JSON.stringify({ at: pageNow(win) - 120000, root: APP, trees: [], files: [] }));
      });
      await d.view.run((win) => {
        win.dispatchEvent(Object.assign(new win.Event('storage'), { key: 'projectWindowFiles:p1', newValue: '1' }));
      });
      d.snap('an old view is dropped');
      await d.view.run((win) => {
        win.dispatchEvent(Object.assign(new win.Event('storage'), { key: 'other', newValue: '1' }));
      });
      await d.view.run((win) => {
        win.dispatchEvent(Object.assign(new win.Event('storage'), { key: 'projectWindowFiles:p1', newValue: null }));
      });
      d.snap('other keys and removals are ignored');
      await d.draw();
      await d.call('openFileInProjectEditor', d.project, 'README.md', { root: ROOT });
      await d.call('revealInProjectTree', d.project, ROOT, 'docs/notes.md');
      await sleepTick(d);
      d.snap('reveal in the project window');
      const key = String(await d.view.run((win) => invoke(win, 'projectEditorStorageKey', 'p9')));
      d.snap(`storage key: ${key}`);
    },
  },
  'main-window': {
    run: async (d) => {
      await d.draw();
      await d.click(d.row('docs'));
      await d.click(d.row('docs/notes.md'));
      await d.view.run((win) => {
        win.localStorage.setItem('editorTabs:project:p1', JSON.stringify({ files: [{ path: `${ROOT}/docs/notes.md` }] }));
      });
      await d.call('leaveFilesViewForWindow', d.project);
      d.snap('the view left for the project window');
      await d.view.run((win) => {
        win.localStorage.setItem('editorTabs:project:p1', '{bad');
      });
      await d.call('leaveFilesViewForWindow', d.project);
      d.snap('unreadable tabs');
      const all = await d.view.run((win) => invoke(win, 'allProjectEditors'));
      d.snap(`editors of every project: ${String(fieldsIn(all).length)}`);
      await d.call('revealInProjectTree', d.project, APP, 'lib/main.js');
      await sleepTick(d);
      d.snap('reveal in the main window selects the project and the tab');
    },
  },
  'editor-saves': {
    run: async (d) => {
      await d.draw();
      await d.click(d.row('CLAUDE.md'));
      const made = await d.view.run((win) => {
        const editors: unknown = win.eval('projectEditors');
        return invoke(narrowed(editors, isObject, 'the editors'), 'has', 'p1');
      });
      d.snap(`editor made: ${String(made)}`);
      const panel = {
        open: (...a: unknown[]) => {
          d.rec.log.push(['panel.open', ...a]);
        },
      };
      const save = (ed: unknown, filePath: string, content: string, options: unknown) => d.view.run((win) => invoke(win, 'saveProjectEditorFile', ed, filePath, content, options));
      await save({ projectId: 'p1', root: ROOT, rel: 'CLAUDE.md', panel }, `${ROOT}/CLAUDE.md`, 'new brief', { keep: 1 });
      d.snap('the brief is saved through save-project-brief');
      d.setResult('saveProjectBrief', () => Promise.resolve({ ok: true, content: 'restored brief' }));
      await save({ projectId: 'p1', root: ROOT, rel: 'CLAUDE.md', panel }, `${ROOT}/CLAUDE.md`, 'new brief', {});
      d.snap('the brief comes back with its block restored');
      await save({ projectId: 'p1', root: ROOT, rel: 'plan.md', panel }, `${ROOT}/plan.md`, 'a plan', {});
      d.snap('a plan.md in the project folder is saved as any file: the plan meta does not follow it');
      d.setResult('saveFileForPanel', () => Promise.resolve({ ok: false, error: 'Disk <full>' }));
      const failed = await save({ projectId: 'p1', root: ROOT, rel: 'a.md', panel }, `${ROOT}/a.md`, 'x', {});
      d.snap(`a failed save: ${JSON.stringify(failed)}`);
      const none = await save(null, 'x', 'y', {});
      d.snap(`no editor: ${JSON.stringify(none)}`);
      d.setResult('saveProjectBrief', () => Promise.resolve({ error: 'Cannot write <brief>' }));
      const bad = await save({ projectId: 'p1', root: ROOT, rel: 'AGENTS.md', panel }, `${ROOT}/AGENTS.md`, 'x', {});
      d.snap(`a failed brief save: ${JSON.stringify(bad)}`);
    },
  },
};
