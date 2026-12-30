// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The Search view of the project Files tab (search.tsx): the
// form, the debounce, the states of a search, the filters and options, the
// keyboard, plus the pure helpers as input -> output tables; what the results do
// is in search.golden-results.test.tsx. The legacy outputs are the goldens in
// testing/golden/r13a/__goldens__/search-*.json: the TS module must give them again.
// Run: npx vitest run src/renderer/views/project-files/search
/// <reference types="node" />
process.env.TZ = 'UTC';

import { describe, expect, test, vi } from 'vitest';
import * as search from './search';
import { PROJECT_FILES_SEARCH_GLOBALS, PROJECT_FILES_SEARCH_VALUES } from '../../../../testing/page-names/views/project-files/search-island';
import { installProjectFilesSearch } from './search-island';
import { first, instance, must } from '../../../../testing/must';
import { call, clone, deferred, filesUi, flush, focusOf, key, M, mountView, norm, normHtml, QUERY, SEARCH_RESULT, searchScenes, setPage, tick, type, w, world } from '../../../../testing/search-golden-world';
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

  // ---------------------------------------------------------------- helpers

  t('helpers-tables', (m) => {
    const out: Json = {};
    out.constants = { debounce: m.FILES_SEARCH_DEBOUNCE_MS, page: m.FILES_SEARCH_PAGE, keys: m.SEARCH_OPTION_KEYS };
    out.icons = Object.fromEntries(Object.entries(m.SICONS).map(([name, make]) => [name, [make(), make(20)]]));
    out.preserveCaseIcon = m.PRESERVE_CASE_ICON;
    out.options = [{ query: 'q', isRegex: true, matchCase: true, wholeWord: true, preserveCase: true, include: 'i', exclude: 'e', replace: 'ignored', results: [1] }, { query: '' }, { query: 'a', preserveCase: 0 }, {}].map((s) => call(m, 'searchOptionsOf', s));
    out.counts = [undefined, null, {}, { files: [] }, SEARCH_RESULT(), { files: [{ matches: [] }, { matches: [1, 2, 3] }] }].map((r) => call(m, 'searchCounts', r));
    out.toggle = [call(m, 'searchToggleHtml', 'matchCase', 'Match "Case" <x>', '<i>icon</i>', true), call(m, 'searchToggleHtml', 'wholeWord', 'Whole', 'W', false)].map((h) => normHtml(String(h)));
    out.action = [call(m, 'searchActionButton', 'dismiss', 'Dismiss', '<i>x</i>'), call(m, 'searchActionButton', 'replace-file', 'Replace "All" <in> File', 'R')].map((h) => normHtml(String(h)));
    setPage();
    const base = { replace: '', showReplace: false, query: 'Hello', isRegex: false, matchCase: false, wholeWord: false, preserveCase: false };
    const matches = [M(1, 4, 'Hello', '    pad ', ' w'), M(1, 0, 'Hello', '', ''), M(2, 10, '<b>', 'x'.repeat(60), '<i>'), M(2, 10, 'a', 'x'.repeat(59), 'b'), M(3, 8, 'Hello', ' '.repeat(60), ' & "q"'), M(3, 0, 'hello', '  \t', ' after')];
    out.matchPlain = matches.map((match) => call(m, 'searchMatchHtml', base, match));
    out.matchReplaceEmpty = matches.slice(0, 2).map((match) => call(m, 'searchMatchHtml', { ...base, showReplace: true }, match));
    out.matchReplace = matches.map((match) => call(m, 'searchMatchHtml', { ...base, showReplace: true, replace: 'Bye <1>' }, match));
    out.matchReplaceCase = [M(1, 0, 'HELLO', '', ' x'), M(1, 0, 'hello', '', ''), M(1, 0, 'Hello', '', '')].map((match) => call(m, 'searchMatchHtml', { ...base, showReplace: true, replace: 'bye', preserveCase: true }, match));
    out.matchReplaceRegex = [M(1, 0, 'ab12', '', ''), M(1, 0, 'zz', '', '')].map((match) => call(m, 'searchMatchHtml', { ...base, showReplace: true, isRegex: true, query: '([a-z]+)(\\d+)', replace: '$2-$1' }, match));
    out.matchReplaceBadRegex = call(m, 'searchMatchHtml', { ...base, showReplace: true, isRegex: true, query: '(', replace: 'kept <as is>' }, M(1, 0, 'x', '', ''));
    return out;
  });

  t('state-and-remember', (m) => {
    const project = setPage();
    const out: Json = {};
    const first = m.filesSearchState(project, '/work/shop');
    out.first = { ...first, collapsed: [...first.collapsed], timer: first.timer };
    out.same = call(m, 'filesSearchState', project, '/work/shop') === first;
    Object.assign(first, QUERY, { results: { files: [] }, error: 'x', notice: 'n' });
    call(m, 'rememberSearch', project, first);
    out.lastSearch = clone(filesUi(project).lastSearch);
    const other = m.filesSearchState(project, '/work/api');
    out.carried = { ...other, collapsed: [...other.collapsed] };
    out.otherIsNew = other !== first;
    const empty = { id: 'p2', root: '/e' };
    const fresh = m.filesSearchState(empty, '/e');
    out.freshPending = fresh.pending;
    const second = { id: 'p3', root: '/f' };
    call(m, 'rememberSearch', second, { query: '', replace: 'r', zzz: 1 });
    out.partial = clone(filesUi(second).lastSearch);
    return out;
  });

  // ---------------------------------------------------------------- render

  t('render-form-linux', (m) => {
    const { container, s, project, root } = open(m, {}, { platform: 'linux' });
    const log: unknown[] = [];
    call(m, 'renderFilesSearch', project, root, container);
    log.push(snap('default', container));
    Object.assign(s, QUERY);
    call(m, 'renderFilesSearch', project, root, container);
    log.push(snap('filled', container, { inputs: [...container.querySelectorAll('input')].map((i) => [i.className, i.value]) }));
    call(m, 'renderFilesSearch', project, root, null);
    log.push({ nullContainer: true, calls: clone(world.calls) });
    return log;
  });

  t(
    'render-form-mac',
    (m) => {
      const { container, s, project, root } = open(m, { showReplace: true, showDetails: false, preserveCase: true, isRegex: true }, { platform: 'darwin' });
      const log: unknown[] = [];
      call(m, 'renderFilesSearch', project, root, container);
      log.push(snap('mac', container));
      s.showDetails = true;
      call(m, 'renderFilesSearch', project, root, container);
      log.push(snap('mac-details', container));
      return log;
    },
    { platform: 'darwin' },
  );

  t('open-and-focus', (m) => {
    const project = setPage();
    const { body } = mountView(project);
    const log: unknown[] = [];
    call(m, 'openFilesSearch', project);
    const ui = filesUi(project);
    const s = m.filesSearchState(project, project.root);
    log.push({ step: 'open', view: ui.view, root: ui.root, focusOnRender: s.focusOnRender, pending: s.pending, include: s.include, showDetails: s.showDetails, showReplace: s.showReplace, calls: clone(world.calls) });
    world.calls = [];
    call(m, 'renderFilesSearch', project, project.root, body.querySelector('#ws-search'));
    log.push(snap('rendered', body.querySelector('#ws-search'), { focusOnRender: s.focusOnRender }));
    call(m, 'focusFilesSearch', body);
    log.push({ step: 'focus', focus: focusOf(), selection: [instance(document.activeElement, HTMLInputElement).selectionStart, instance(document.activeElement, HTMLInputElement).selectionEnd] });
    call(m, 'focusFilesSearch', document.createElement('div'));
    // Find in Folder: another root, an include, the replace field.
    call(m, 'openFilesSearch', project, { root: '/work/api', include: 'src/lib', replace: true });
    const api = m.filesSearchState(project, '/work/api');
    log.push({ step: 'find-in-folder', view: ui.view, root: ui.root, include: api.include, showDetails: api.showDetails, showReplace: api.showReplace, pending: api.pending, focusOnRender: api.focusOnRender, calls: clone(world.calls) });
    world.calls = [];
    // An empty include clears it and keeps the details as they were.
    call(m, 'openFilesSearch', project, { root: '/work/api', include: '' });
    log.push({ step: 'empty-include', include: api.include, showDetails: api.showDetails });
    // A query carried over runs when the view opens.
    Object.assign(api, { query: 'Hello' });
    call(m, 'rememberSearch', project, api);
    call(m, 'openFilesSearch', project, { root: '/work/lib' });
    const lib = m.filesSearchState(project, '/work/lib');
    log.push({ step: 'carried', query: lib.query, pending: lib.pending, include: lib.include });
    call(m, 'openFilesSearch', project, { include: 'x' });
    log.push({ step: 'include-with-query', include: m.filesSearchState(project, '/work/lib').include, pending: m.filesSearchState(project, '/work/lib').pending });
    return log;
  });

  // ---------------------------------------------------------------- search

  t('type-debounce-and-results', async (m) => {
    const { container, project, root, s } = open(m);
    const log: unknown[] = [];
    call(m, 'renderFilesSearch', project, root, container);
    const input = instance(container.querySelector('.ws-search-input'), HTMLInputElement);
    type(input, 'H');
    await tick(200);
    type(input, 'Hello');
    log.push(snap('typed', container, { query: s.query, remembered: clone(filesUi(project).lastSearch) }));
    await tick(299);
    log.push(snap('before-debounce', container, { running: s.running }));
    await tick(1);
    log.push(snap('after-debounce', container, { running: s.running }));
    await flush();
    log.push(snap('results', container, { running: s.running, shown: s.shown }));
    // Enter in the box searches at once.
    world.calls = [];
    key(input, 'Enter');
    await tick(0);
    log.push(snap('enter', container));
    // Clearing the box searches nothing and shows nothing.
    type(input, '');
    await tick(300);
    log.push(snap('emptied', container, { results: s.results }));
    return log;
  });

  t('search-states', async (m) => {
    const { container, project, root, s } = open(m, { query: 'Hello' });
    const log: unknown[] = [];
    call(m, 'renderFilesSearch', project, root, container);
    const run = async (label: string, answer: (() => unknown) | null, state: Json = {}) => {
      world.apiAnswers = answer ? { searchProjectFiles: answer } : {};
      Object.assign(s, { error: '', notice: '', results: null, ...state });
      await call(m, 'runFilesSearch', project, root, container);
      await flush();
      log.push(snap(label, container, { error: s.error, notice: s.notice, running: s.running }));
    };
    await run('results', null);
    await run('no-results', () => ({ ok: true, files: [] }));
    await run('limit-hit', () => ({ ok: true, files: SEARCH_RESULT().files.slice(0, 1), limitHit: true }));
    await run('timed-out', () => ({ ok: true, files: SEARCH_RESULT().files.slice(0, 1), limitHit: true, timedOut: true }));
    await run('one-match', () => ({ ok: true, files: [{ path: 'a.txt', matches: [M(1, 0, 'Hello', '', '')] }] }));
    await run('with-notice', null, { notice: 'Replaced 2 occurrences.' });
    await run('with-notice-no-results', () => ({ ok: true, files: [] }), { notice: 'Replaced 1 occurrence.' });
    await run('failed-with-error', () => ({ ok: false, error: 'bad <glob>' }));
    await run('failed-no-error', () => ({ ok: false }));
    await run('rejected', () => Promise.reject(new Error('ipc down')));
    await run('cancelled', () => ({ cancelled: true, ok: true, files: [] }));
    await run('null-result', () => null);
    await run('empty-query', null, { query: '' });
    Object.assign(s, { query: '(', isRegex: true });
    await run('bad-regex', null, { query: '(', isRegex: true });
    Object.assign(s, { query: 'Hello', isRegex: false });
    return log;
  });

  t('search-race-and-live-container', async (m) => {
    const { container, project, root, s, viewer } = open(m, { query: 'Hello' });
    const log: unknown[] = [];
    call(m, 'renderFilesSearch', project, root, container);
    const first = deferred();
    const second = deferred();
    const answers = [first, second];
    world.apiAnswers = { searchProjectFiles: () => answers.shift()?.promise };
    const a = call(m, 'runFilesSearch', project, root, container);
    log.push(snap('first-running', container, { running: s.running, request: s.request }));
    const b = call(m, 'runFilesSearch', project, root, container);
    second.resolve({ ok: true, files: [{ path: 'second.txt', matches: [M(1, 0, 'Hello', '', '')] }] });
    await b;
    log.push(snap('second-done', container, { running: s.running }));
    first.resolve({ ok: true, files: [{ path: 'first.txt', matches: [M(1, 0, 'Hello', '', '')] }] });
    await a;
    log.push(snap('first-ignored', container, { running: s.running, files: must(s.results?.files).map((f) => f.path) }));
    // The view is drawn again while a search runs: the result goes to the one on screen.
    const late = deferred();
    world.apiAnswers = { searchProjectFiles: () => late.promise };
    const c = call(m, 'runFilesSearch', project, root, container);
    const fresh = document.createElement('div');
    fresh.id = 'ws-search';
    fresh.dataset.root = root;
    container.replaceWith(fresh);
    call(m, 'renderFilesSearch', project, root, fresh);
    late.resolve(SEARCH_RESULT());
    await c;
    await flush();
    log.push(snap('live-copy', fresh, { oldPainted: norm(container) }));
    // Neither copy is on screen: nothing is painted.
    const gone = deferred();
    world.apiAnswers = { searchProjectFiles: () => gone.promise };
    const d = call(m, 'runFilesSearch', project, root, fresh);
    viewer.innerHTML = '';
    gone.resolve(SEARCH_RESULT());
    await d;
    log.push({ label: 'no-live-copy', running: s.running, html: norm(fresh) });
    return log;
  });

  // ---------------------------------------------------------------- options

  t('options-and-fields', async (m) => {
    const { container, project, root, s } = open(m, { query: 'Hello' }, { platform: 'darwin' });
    const log: unknown[] = [];
    call(m, 'renderFilesSearch', project, root, container);
    const optBtn = (opt: string) => first(container, `.ws-search-opt[data-opt="${opt}"]`);
    for (const opt of ['matchCase', 'wholeWord', 'isRegex', 'matchCase']) {
      optBtn(opt).click();
      await tick(0);
      log.push(snap(`click-${opt}`, container, { remembered: clone(filesUi(project).lastSearch) }));
    }
    // Shortcuts on the Mac: Option+Command+letter.
    const form = first(container, '.ws-search-form');
    const input = instance(container.querySelector('.ws-search-input'), HTMLInputElement);
    const presses: [string, string, KeyboardEventInit][] = [
      ['KeyC', 'c', { altKey: true, metaKey: true }],
      ['KeyW', 'w', { altKey: true, metaKey: true }],
      ['KeyR', 'r', { altKey: true, metaKey: true }],
      ['KeyP', 'p', { altKey: true, metaKey: true }],
      ['KeyC', 'c', { altKey: true }],
      ['KeyC', 'c', { metaKey: true }],
      ['KeyC', 'c', { altKey: true, metaKey: true, ctrlKey: true }],
    ];
    const pressed: unknown[] = [];
    for (const [code, k, init] of presses) {
      const prevented = key(input, k, { code, ...init });
      await tick(0);
      pressed.push({ code, init, prevented, on: [...container.querySelectorAll<HTMLElement>('.ws-search-opt.on')].map((b) => b.dataset.opt || 'all'), calls: clone(world.calls) });
      world.calls = [];
    }
    log.push({ label: 'mac-shortcuts', pressed });
    // Include and exclude fields.
    container.querySelector<HTMLElement>('.ws-search-details-toggle')?.click();
    log.push(snap('details-open', container, { showDetails: s.showDetails, focus: focusOf() }));
    const include = instance(container.querySelector('.ws-search-include'), HTMLInputElement);
    const exclude = instance(container.querySelector('.ws-search-exclude'), HTMLInputElement);
    type(include, 'src/**');
    type(exclude, 'dist');
    await tick(299);
    const beforeEnter = clone(world.calls);
    key(include, 'Enter');
    await tick(0);
    log.push(snap('fields', container, { include: s.include, exclude: s.exclude, beforeEnter, remembered: clone(filesUi(project).lastSearch) }));
    key(exclude, 'a');
    log.push({ label: 'other-key-in-exclude', calls: clone(world.calls) });
    // The Replace field repaints the results without searching.
    container.querySelector<HTMLElement>('.ws-search-replace-toggle')?.click();
    const replace = instance(container.querySelector('.ws-replace-input'), HTMLInputElement);
    log.push(snap('replace-open', container, { focus: focusOf(), showReplace: s.showReplace }));
    world.calls = [];
    type(replace, 'World');
    await tick(1000);
    log.push(snap('replace-typed', container, { replace: s.replace }));
    // The shortcut keys reach the form from the Replace field as well.
    key(replace, 'ArrowDown');
    log.push({ label: 'arrow-down-to-results', focus: focusOf() });
    replace.focus();
    key(replace, 'Enter');
    await tick(0);
    log.push(snap('enter-in-replace-does-nothing', container));
    container.querySelector<HTMLElement>('.ws-search-replace-toggle')?.click();
    log.push(snap('replace-closed', container, { showReplace: s.showReplace, focus: focusOf() }));
    form.querySelector('input');
    return log;
  });

  t('shortcuts-linux', async (m) => {
    const { container, project, root, s } = open(m, { query: 'Hello', showReplace: true });
    const log: unknown[] = [];
    call(m, 'renderFilesSearch', project, root, container);
    const input = instance(container.querySelector('.ws-search-input'), HTMLInputElement);
    const presses: [string, string, KeyboardEventInit][] = [
      ['KeyC', 'c', { altKey: true }],
      ['KeyW', 'w', { altKey: true }],
      ['KeyR', 'r', { altKey: true }],
      ['KeyP', 'p', { altKey: true }],
      ['KeyC', 'c', { altKey: true, ctrlKey: true }],
      ['KeyC', 'c', { metaKey: true }],
      ['KeyX', 'x', { altKey: true }],
    ];
    const pressed: unknown[] = [];
    for (const [code, k, init] of presses) {
      const prevented = key(input, k, { code, ...init });
      await tick(0);
      pressed.push({ code, init, prevented, state: [s.matchCase, s.wholeWord, s.isRegex, s.preserveCase], calls: clone(world.calls) });
      world.calls = [];
    }
    log.push({ label: 'linux-shortcuts', pressed });
    world.confirmAnswer = false;
    await call(m, 'runFilesSearch', project, root, container);
    await flush();
    world.calls = [];
    const prevented = key(input, 'Enter', { altKey: true, ctrlKey: true });
    await flush();
    log.push({ label: 'ctrl-alt-enter', prevented, calls: clone(world.calls) });
    // Without Replace shown, the shortcut only shows the field.
    s.showReplace = false;
    key(input, 'Enter', { altKey: true, ctrlKey: true });
    await flush();
    log.push(snap('ctrl-alt-enter-shows-replace', container, { showReplace: s.showReplace }));
    return log;
  });

  // ---------------------------------------------------------------- the published names

  test('the island publishes every global of project-files-search.js, and the constants', () => {
    for (const name of PROJECT_FILES_SEARCH_GLOBALS) {
      expect(w[name], name).toBeTypeOf('function');
    }
    for (const name of PROJECT_FILES_SEARCH_VALUES) expect(w[name], name).toBe(Reflect.get(search, name));
    expect(PROJECT_FILES_SEARCH_GLOBALS).toHaveLength(20);
  });

  test('installing again does not add a second shortcut listener', () => {
    installProjectFilesSearch();
    installProjectFilesSearch();
    const project = setPage({ platform: 'darwin' });
    mountView(project);
    document.dispatchEvent(new KeyboardEvent('keydown', { code: 'KeyF', metaKey: true, shiftKey: true, bubbles: true, cancelable: true }));
    expect(world.calls.filter((c) => c[0] === 'setFilesSideView')).toHaveLength(1);
  });
});
