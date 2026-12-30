// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The Search view of the project Files tab (search.tsx), its results: the keyboard
// on the rows, dismissing, the menus, pages, opening a result, Replace and the global
// shortcuts, with every window.api call. The legacy outputs are the goldens in
// testing/golden/r13a/__goldens__/search-*.json: the TS module must give them again.
// Run: npx vitest run src/renderer/views/project-files/search
/// <reference types="node" />
process.env.TZ = 'UTC';

import { describe, vi } from 'vitest';
import { first, instance, must } from '../../../../testing/must';
import { call, clone, editors, filesUi, flush, focusOf, key, M, mountView, norm, SEARCH_RESULT, searchScenes, w, world } from '../../../../testing/search-golden-world';
import type { Json } from '../../../../testing/search-golden-world';
import { wireProjects } from '../../app/wire/projects';

wireProjects();

// R23e: the view imports what it read as page globals; the world's stand-ins on window stand for them.
vi.mock('./files-tab', async () => {
  const { callsToWindow, valuesFromWindow } = await import('../../../../testing/window-forward');
  return valuesFromWindow(callsToWindow(['filesState', 'filesUi', 'currentFilesRoot', 'filesSideView', 'setFilesSideView', 'openFileInProjectEditor']), ['projectEditors']);
});
vi.mock('../../ui/icons', async (a) => (await import('../../../../testing/window-forward')).valuesFromWindow({ ...(await a<object>()) }, ['PICONS']));
vi.mock('../files-common/icons', async (a) => (await import('../../../../testing/window-forward')).valuesFromWindow({ ...(await a<object>()) }, ['FICONS']));
vi.mock('../../ui/context-menu', async (a) => ({ ...(await a<object>()), ...(await import('../../../../testing/window-forward')).callsToWindow(['showContextMenu']) }));
vi.mock('../../../../shared/src/file-icons', async (a) => ({ ...(await a<object>()), ...(await import('../../../../testing/window-forward')).callsToWindow(['fileIconHtml']) }));
vi.mock('../files-common/paths', async (a) => ({ ...(await a<object>()), ...(await import('../../../../testing/window-forward')).callsToWindow(['parentRelative']) }));
vi.mock('../projects/helpers', async (a) => ({ ...(await a<object>()), ...(await import('../../../../testing/window-forward')).callsToWindow(['pathBasename']) }));
vi.mock('../viewer/file-actions', async (a) => ({ ...(await a<object>()), ...(await import('../../../../testing/window-forward')).callsToWindow(['projectEntryPath']) }));
vi.mock('../project-page/routing', async (a) => ({ ...(await a<object>()), ...(await import('../../../../testing/window-forward')).callsToWindow(['showProjectTab']) }));
vi.mock('../project-page/shell-state', async (a) => ({ ...(await a<object>()), projectViewerEl: (): unknown => Reflect.get(window, 'projectViewer') ?? null }));
vi.mock('../projects/helpers-island', async (a) => (await import('../../../../testing/window-forward')).projectHelpersFromWindow(await a<Record<string, unknown>>()));

describe('Project Files search goldens', () => {
  const { t, open, snap } = searchScenes();

  // ---------------------------------------------------------------- results

  t('results-keyboard-and-collapse', async (m) => {
    const { container, project, root, s } = open(m, { query: 'Hello' });
    const log: unknown[] = [];
    call(m, 'renderFilesSearch', project, root, container);
    await call(m, 'runFilesSearch', project, root, container);
    await flush();
    log.push(snap('results', container));
    const input = instance(container.querySelector('.ws-search-input'), HTMLInputElement);
    const items = () => [...container.querySelectorAll<HTMLElement>('.ws-search-results [tabindex="0"]')];
    log.push({ label: 'down-from-box', prevented: key(input, 'ArrowDown'), focus: focusOf() });
    const trail: unknown[] = [];
    const press = (k: string, init: KeyboardEventInit = {}) => {
      const prevented = key(must(document.activeElement), k, init);
      trail.push({ k, init, prevented, focus: focusOf() });
    };
    press('ArrowDown');
    press('ArrowDown');
    press('ArrowDown');
    press('ArrowDown');
    press('ArrowDown');
    press('ArrowDown');
    press('ArrowDown');
    press('ArrowDown');
    press('ArrowDown');
    press('ArrowUp');
    press('ArrowUp');
    log.push({ label: 'arrows', trail, count: items().length });
    // Left/Right on a file row folds it.
    must(items()[0]).focus();
    press('ArrowLeft');
    log.push(snap('folded-by-arrow', container, { collapsed: [...s.collapsed], focus: focusOf() }));
    press('ArrowRight');
    log.push(snap('unfolded-by-arrow', container, { collapsed: [...s.collapsed] }));
    press('Enter');
    log.push(snap('enter-on-file', container, { collapsed: [...s.collapsed] }));
    must(items()[0]).click();
    log.push(snap('click-file', container, { collapsed: [...s.collapsed] }));
    must(items()[0]).click();
    // ArrowUp from the first row returns to the box.
    must(items()[0]).focus();
    press('ArrowUp');
    log.push({ label: 'up-from-first', focus: focusOf() });
    // Space opens, other keys do nothing, Left/Right on a match do nothing.
    must(items()[1]).focus();
    const quiet: unknown[] = [];
    for (const [k, init] of [
      ['a', {}],
      ['ArrowLeft', {}],
      ['ArrowRight', {}],
      ['Backspace', {}],
      [' ', {}],
    ] as [string, KeyboardEventInit][]) {
      const prevented = key(must(document.activeElement), k, init);
      await flush();
      quiet.push({ k, prevented, calls: clone(world.calls) });
      world.calls = [];
    }
    log.push({ label: 'match-keys', quiet });
    // Collapse All, then expand all, through the head's handlers.
    const handlers = m.filesSearchHeadHandlers(project, root, first(document, '.ws-body--files'));
    log.push({ handlers: Object.keys(handlers) });
    must(handlers['search-collapse'])();
    log.push(snap('collapse-all', container, { collapsed: [...s.collapsed] }));
    must(handlers['search-collapse'])();
    log.push(snap('expand-all', container, { collapsed: [...s.collapsed] }));
    s.results = null;
    must(handlers['search-collapse'])();
    log.push({ label: 'collapse-without-results', collapsed: [...s.collapsed] });
    return log;
  });

  t('dismiss-and-clear', async (m) => {
    const { container, project, root, s, body } = open(m, { query: 'Hello' });
    const log: unknown[] = [];
    call(m, 'renderFilesSearch', project, root, container);
    await call(m, 'runFilesSearch', project, root, container);
    await flush();
    const rows = () => [...container.querySelectorAll<HTMLElement>('.ws-search-results [tabindex="0"]')];
    const act = (row: HTMLElement, name: string) => row.querySelector<HTMLElement>(`.ws-search-act[data-act="${name}"]`)?.click();
    // Dismiss a match; the last match of a file takes the file with it.
    act(must(rows()[2]), 'dismiss');
    log.push(snap('dismiss-match', container));
    key(must(rows()[1]), 'Delete');
    log.push(snap('delete-key', container));
    key(must(rows()[1]), 'Backspace');
    log.push(snap('backspace-alone', container));
    key(must(rows()[1]), 'Backspace', { metaKey: true });
    log.push(snap('backspace-meta', container));
    const fileRow = first(container, '.ws-search-file');
    act(fileRow, 'dismiss-file');
    log.push(snap('dismiss-file', container, { files: must(s.results?.files).map((f) => f.path) }));
    key(must(rows()[1]), 'Backspace', { ctrlKey: true });
    log.push(snap('backspace-ctrl', container));
    key(first(container, '.ws-search-file'), 'Delete');
    log.push(snap('delete-file-key', container));
    // Clear and refresh from the head.
    const handlers = m.filesSearchHeadHandlers(project, root, body);
    must(handlers['search-refresh'])();
    await flush();
    log.push(snap('refresh', container));
    must(handlers['search-clear'])();
    log.push(snap('clear', container, { query: s.query, results: s.results, request: s.request, remembered: clone(filesUi(project).lastSearch) }));
    // A head without the view drawn does nothing.
    document.querySelector('#ws-search')?.remove();
    must(handlers['search-refresh'])();
    must(handlers['search-collapse'])();
    await flush();
    log.push({ label: 'no-container', calls: clone(world.calls) });
    return log;
  });

  t(
    'context-menus',
    async (m) => {
      const { container, project, root, s } = open(m, { query: 'Hello', replace: 'Bye' });
      const log: unknown[] = [];
      call(m, 'renderFilesSearch', project, root, container);
      await call(m, 'runFilesSearch', project, root, container);
      await flush();
      const menuOn = async (el: HTMLElement) => {
        world.menus = [];
        world.calls = [];
        const event = new MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: 12, clientY: 34 });
        el.dispatchEvent(event);
        const items = world.menus.at(0) || [];
        const clicks: unknown[] = [];
        const entry: Json = { prevented: event.defaultPrevented, calls: clone(world.calls), clicks };
        for (const item of items) {
          world.calls = [];
          await item.onClick?.();
          await flush();
          clicks.push({ label: item.label, calls: clone(world.calls) });
        }
        return entry;
      };
      log.push({ label: 'file-menu', ...(await menuOn(first(container, '.ws-search-file'))) });
      s.showReplace = true;
      call(m, 'renderFilesSearch', project, root, container);
      await flush();
      log.push({ label: 'file-menu-with-replace', ...(await menuOn(first(container, '.ws-search-file'))) });
      log.push(snap('after-menu', container));
      // A match has no menu of its own.
      world.menus = [];
      container.querySelector('.ws-search-match')?.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true }));
      log.push({ label: 'match-menu', menus: world.menus.length });
      return log;
    },
    { platform: 'win32' },
  );

  t('show-more', async (m) => {
    const { container, project, root, s } = open(m, { query: 'Hello' });
    const log: unknown[] = [];
    s.shown = 2;
    call(m, 'renderFilesSearch', project, root, container);
    world.apiAnswers = {
      searchProjectFiles: () => {
        return { ok: true, files: SEARCH_RESULT().files };
      },
    };
    await call(m, 'runFilesSearch', project, root, container);
    await flush();
    log.push(snap('first-page', container, { shown: s.shown }));
    s.shown = 3;
    call(m, 'paintSearchResults', project, root, container);
    log.push(snap('page-3', container));
    const more = container.querySelector<HTMLElement>('.ws-search-more');
    log.push({ label: 'more-button', text: more?.textContent || null });
    s.shown = 2;
    call(m, 'paintSearchResults', project, root, container);
    first(container, '.ws-search-more').click();
    log.push(snap('clicked-more', container, { shown: s.shown }));
    // The focused row keeps the focus across a repaint.
    s.shown = 100;
    call(m, 'paintSearchResults', project, root, container);
    must(container.querySelectorAll<HTMLElement>('.ws-search-match')[1]).focus();
    call(m, 'paintSearchResults', project, root, container);
    log.push({ label: 'focus-kept', focus: focusOf() });
    // Collapsed files draw no matches, and the page counts only drawn ones.
    s.collapsed = new Set(['src/app.ts']);
    s.shown = 2;
    call(m, 'paintSearchResults', project, root, container);
    log.push(snap('collapsed-and-paged', container));
    call(m, 'paintSearchResults', project, root, null);
    return log;
  });

  // ---------------------------------------------------------------- open a result

  t('open-match', async (m) => {
    const { container, project, root } = open(m, { query: 'Hello' });
    const log: unknown[] = [];
    call(m, 'renderFilesSearch', project, root, container);
    await call(m, 'runFilesSearch', project, root, container);
    await flush();
    const matches = () => [...container.querySelectorAll<HTMLElement>('.ws-search-match')];
    const selectCalls: unknown[][] = [];
    // No editor yet: only the open call.
    must(matches()[0]).click();
    await flush();
    log.push(snap('click-no-editor', container));
    // The editor shows the file: its range is selected.
    editors.set('p1', {
      root,
      rel: 'src/app.ts',
      panel: {
        selectRange: (...args: unknown[]) => {
          selectCalls.push(args);
          world.calls.push(['selectRange', ...args]);
        },
      },
    });
    must(matches()[1]).click();
    await flush();
    log.push(snap('click-with-editor', container, { selectCalls: clone(selectCalls) }));
    // Another file in the editor: no selection.
    editors.set('p1', {
      root,
      rel: 'other.ts',
      panel: {
        selectRange: (...args: unknown[]) => {
          world.calls.push(['selectRange-wrong-file', ...args]);
        },
      },
    });
    must(matches()[2]).click();
    await flush();
    log.push(snap('click-other-file', container));
    editors.set('p1', {
      root: '/elsewhere',
      rel: 'README.md',
      panel: {
        selectRange: (...args: unknown[]) => {
          world.calls.push(['selectRange-wrong-root', ...args]);
        },
      },
    });
    must(matches()[3]).click();
    await flush();
    log.push(snap('click-other-root', container));
    // Enter and Space open as well; the selected mark moves.
    must(matches()[4]).focus();
    key(must(matches()[4]), 'Enter');
    await flush();
    log.push(
      snap('enter-opens', container, {
        selectedKeys: matches()
          .filter((el) => el.classList.contains('selected'))
          .map((el) => el.dataset.key),
      }),
    );
    key(must(matches()[0]), ' ');
    await flush();
    log.push(
      snap('space-opens', container, {
        selectedKeys: matches()
          .filter((el) => el.classList.contains('selected'))
          .map((el) => el.dataset.key),
        titles: matches().map((el) => el.title),
      }),
    );
    // A row not in a results list is still opened.
    const lone = document.createElement('div');
    await call(m, 'openSearchMatch', project, root, { file: { path: 'lone.ts' }, match: M(1, 0, 'Hello', '', '') }, lone);
    await call(m, 'openSearchMatch', project, root, { file: { path: 'none.ts' }, match: M(1, 0, 'Hello', '', '') }, null);
    log.push({ label: 'lone', cls: lone.className, calls: clone(world.calls) });
    return log;
  });

  // ---------------------------------------------------------------- replace

  t('replace-flow', async (m) => {
    const { container, project, root, s } = open(m, { query: 'Hello', replace: 'Bye <b>' });
    const log: unknown[] = [];
    call(m, 'renderFilesSearch', project, root, container);
    await call(m, 'runFilesSearch', project, root, container);
    await flush();
    log.push(snap('plain', container));
    // Replace All shows the Replace field first.
    first(container, '.ws-replace-all').click();
    await flush();
    log.push(snap('replace-all-shows-field', container, { showReplace: s.showReplace, focus: focusOf() }));
    log.push(snap('replace-preview', container));
    // Replace a match, a file.
    world.apiAnswers = { replaceInProjectFiles: () => ({ ok: true, replaced: 1, files: 1 }) };
    first(must(container.querySelectorAll('.ws-search-match')[1]), '[data-act="replace"]').click();
    await flush();
    log.push(snap('replace-one', container, { notice: s.notice }));
    world.apiAnswers = {
      replaceInProjectFiles: () => ({
        ok: true,
        replaced: 3,
        files: 2,
        skipped: [
          { path: 'a.txt', reason: 'changed' },
          { path: 'b.txt', reason: 'binary' },
          { path: 'c.txt', reason: 'x' },
          { path: 'd.txt', reason: 'y' },
        ],
      }),
    };
    first(container, '.ws-search-file [data-act="replace-file"]').click();
    await flush();
    log.push(snap('replace-file', container, { notice: s.notice }));
    // Replace All: declined, accepted, failed.
    world.confirmAnswer = false;
    await call(m, 'replaceAllResults', project, root, container);
    log.push(snap('replace-all-declined', container));
    world.confirmAnswer = true;
    world.apiAnswers = { replaceInProjectFiles: () => ({ ok: true, replaced: 1, files: 1 }) };
    await call(m, 'replaceAllResults', project, root, container);
    log.push(snap('replace-all-done', container, { notice: s.notice }));
    world.apiAnswers = { replaceInProjectFiles: () => ({ ok: false, error: 'locked <file>' }) };
    await call(m, 'replaceAllResults', project, root, container);
    log.push(snap('replace-all-failed', container, { notice: s.notice }));
    world.apiAnswers = { replaceInProjectFiles: () => ({ ok: false }) };
    await call(m, 'replaceAllResults', project, root, container);
    log.push(snap('replace-all-failed-default', container));
    world.apiAnswers = { replaceInProjectFiles: () => Promise.reject(new Error('ipc down')) };
    await call(m, 'replaceAllResults', project, root, container);
    log.push(snap('replace-all-rejected', container));
    // The delete wording, one match, no results.
    s.replace = '';
    world.apiAnswers = { searchProjectFiles: () => ({ ok: true, files: [{ path: 'a.txt', matches: [M(1, 0, 'Hello', '', '')] }] }) };
    await call(m, 'runFilesSearch', project, root, container);
    await flush();
    world.calls = [];
    await call(m, 'replaceAllResults', project, root, container);
    log.push(snap('delete-wording', container));
    s.results = null;
    await call(m, 'replaceAllResults', project, root, container);
    log.push(snap('nothing-to-replace', container));
    // Replacement from a disconnected container paints into the live copy.
    world.apiAnswers = {};
    s.results = SEARCH_RESULT();
    const detached = document.createElement('div');
    detached.innerHTML = '<div class="ws-search-summary"></div>';
    await call(m, 'replaceSearchMatches', project, root, detached, [{ path: 'src/app.ts', matches: [M(3, 12, 'Hello', '', '')] }]);
    log.push(snap('detached', container, { detached: norm(detached), notice: s.notice }));
    return log;
  });

  // ---------------------------------------------------------------- the global shortcut

  t(
    'global-shortcuts',
    async (m) => {
      const { container, project, root, s, body } = open(m, { query: '' }, { platform: 'darwin' });
      const log: unknown[] = [];
      const mac = { metaKey: true, shiftKey: true };
      const press = async (label: string, code: string, init: KeyboardEventInit, on: EventTarget = document) => {
        world.calls = [];
        const event = new KeyboardEvent('keydown', { code, key: code.slice(3).toLowerCase(), bubbles: true, cancelable: true, ...init });
        on.dispatchEvent(event);
        await flush();
        log.push({ label, prevented: event.defaultPrevented, view: filesUi(project).view, side: world.sideViews.get(project.id) || null, showReplace: s.showReplace, query: s.query, pending: s.pending, focusOnRender: s.focusOnRender, calls: clone(world.calls) });
      };
      await press('cmd-shift-f-opens', 'KeyF', mac);
      await press('cmd-shift-h-with-replace', 'KeyH', mac);
      await press('cmd-shift-e-explorer', 'KeyE', mac);
      // With the search view up, the view is drawn again.
      world.sideViews.set(project.id, 'search');
      call(m, 'renderFilesSearch', project, root, container);
      await press('already-search', 'KeyF', mac);
      log.push(snap('redrawn', container));
      await press('ctrl-instead-of-meta', 'KeyF', { ctrlKey: true, shiftKey: true });
      await press('no-shift', 'KeyF', { metaKey: true });
      await press('with-alt', 'KeyF', { ...mac, altKey: true });
      await press('other-key', 'KeyG', mac);
      // The editor's one-line selection becomes the query.
      const doc = 'one\ntwo';
      const dom = document.createElement('div');
      const inner = document.createElement('button');
      dom.appendChild(inner);
      document.body.appendChild(dom);
      let range = { from: 0, to: 3 };
      editors.set(project.id, { panel: { editorView: { dom, state: { selection: { main: range }, sliceDoc: (from: number, to: number) => doc.slice(from, to) } } } });
      inner.focus();
      await press('editor-selection', 'KeyF', mac);
      range = { from: 0, to: 7 };
      editors.set(project.id, { panel: { editorView: { dom, state: { selection: { main: range }, sliceDoc: (from: number, to: number) => doc.slice(from, to) } } } });
      s.query = '';
      s.pending = false;
      await press('editor-selection-multiline', 'KeyF', mac);
      range = { from: 2, to: 2 };
      editors.set(project.id, { panel: { editorView: { dom, state: { selection: { main: range }, sliceDoc: (from: number, to: number) => doc.slice(from, to) } } } });
      await press('editor-selection-empty', 'KeyF', mac);
      // No Files tab on screen, or hidden: nothing happens.
      Object.defineProperty(body, 'offsetParent', { value: null, configurable: true });
      await press('hidden-tab', 'KeyF', mac);
      body.remove();
      await press('no-tab', 'KeyF', mac);
      w.selectedProject = () => null;
      mountView(project);
      await press('no-project', 'KeyF', mac);
      w.projectViewer = null;
      await press('no-viewer', 'KeyF', mac);
      return log;
    },
    { platform: 'darwin' },
  );

  t('global-shortcuts-linux', async (m) => {
    const { project, s } = open(m, { query: '' });
    const log: unknown[] = [];
    const press = async (label: string, code: string, init: KeyboardEventInit) => {
      world.calls = [];
      const event = new KeyboardEvent('keydown', { code, bubbles: true, cancelable: true, ...init });
      document.dispatchEvent(event);
      await flush();
      log.push({ label, prevented: event.defaultPrevented, view: filesUi(project).view, showReplace: s.showReplace, calls: clone(world.calls) });
    };
    await press('ctrl-shift-f', 'KeyF', { ctrlKey: true, shiftKey: true });
    await press('ctrl-shift-h', 'KeyH', { ctrlKey: true, shiftKey: true });
    await press('ctrl-shift-e', 'KeyE', { ctrlKey: true, shiftKey: true });
    await press('meta-ignored', 'KeyF', { metaKey: true, shiftKey: true });
    return log;
  });
});
