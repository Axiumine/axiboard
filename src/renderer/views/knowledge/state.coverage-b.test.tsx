// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The Node Knowledge tab's actions (state.ts), part 2: indexing, the binary, opening a file or a symbol, the ignore file,
// the dialogs and the live updates. The tab's drawing is stubbed through knTabHooks.
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { pageDeps } from './page-deps';
import type { KnEditor } from './page-deps';
import { knConfirmDelete, knDownload, knEditIgnore, knIndex, knIndexAll, knOnChanged, knOpenDialog, knOpenInFiles, knOpenQn, knPickBinary, knShowSymbol, knState, knStatusSignature, knSubscribeChanges, knTabHooks, knToastError, knViewData, knowledgeTabs, renderKnowledgeTab, setKnSymbolPanel } from './state';
import type { KnProject } from './state';
import { newBody, project, status, knowledgeHarness } from './knowledge.scenarios';
import * as Overlay from '../../ui/overlay-target';
import type { FormDialogHandle } from '../../ui/form-dialog';
import { partly } from '../../../../testing/stand-in';
import { wireProjectPage } from '../../app/wire/project-page';

wireProjectPage();

const h = knowledgeHarness();
const p = (folders?: string[]): KnProject => project(folders);

describe('the actions', () => {
  const alerts: string[] = [];
  beforeEach(() => {
    alerts.length = 0;
    vi.spyOn(Overlay, 'alertOnTarget').mockImplementation((text) => {
      alerts.push(String(text));
    });
    vi.spyOn(knTabHooks, 'render').mockImplementation(() => undefined);
  });

  test('an error answer is told to the user, once, and anything else is not', () => {
    expect(knToastError({ error: 'bad' })).toBe(true);
    expect(knToastError({})).toBe(false);
    expect(knToastError(null)).toBe(false);
    expect(knToastError(undefined)).toBe(false);
    expect(alerts).toEqual(['bad']);
  });

  test('indexing a folder asks with its mode, reads the status again and draws the tab if it is on screen', async () => {
    const proj = p();
    const body = newBody(h);
    await knIndex(proj, null, body);
    expect(h.calls).toEqual([]);
    await knIndex(proj, '/work/api', body, 'fast');
    await knIndex(proj, '/work/api', body);
    expect(h.calls.map((c) => [c[0], c[1]])).toEqual([
      ['knowledgeIndex', ['p1', '/work/api', { mode: 'fast' }]],
      ['getKnowledgeStatus', ['p1']],
      ['knowledgeIndex', ['p1', '/work/api', {}]],
      ['getKnowledgeStatus', ['p1']],
    ]);
    expect(knTabHooks.render).toHaveBeenCalledTimes(2);
    h.page.tab = 'files';
    await knIndex(proj, '/work/api', body);
    expect(knTabHooks.render).toHaveBeenCalledTimes(2);
    h.answers.knowledgeIndex = () => ({ error: 'no binary' });
    await knIndex(proj, '/work/api', body);
    expect(alerts).toEqual(['no binary']);
  });

  test('indexing all the folders, with a mode or not, and with an error', async () => {
    const proj = p();
    const body = newBody(h);
    await knIndexAll(proj, body, 'moderate');
    await knIndexAll(proj, body);
    expect(h.calls.filter((c) => c[0] === 'knowledgeIndexAll').map((c) => c[1])).toEqual([
      ['p1', { mode: 'moderate' }],
      ['p1', {}],
    ]);
    expect(knTabHooks.render).toHaveBeenCalledTimes(2);
    h.page.tab = 'files';
    await knIndexAll(proj, body);
    expect(knTabHooks.render).toHaveBeenCalledTimes(2);
    h.answers.knowledgeIndexAll = () => ({ error: 'nope' });
    await knIndexAll(proj, body);
    expect(alerts).toEqual(['nope']);
  });

  test('the binary: a download draws the tab at once and after, reading the status only when it failed; picking one tells or draws', async () => {
    vi.useFakeTimers();
    const proj = p();
    const body = newBody(h);
    body.className = 'ws-body kn-body';
    const redraw = vi.mocked(knTabHooks.render);
    h.answers.knowledgeDownloadBinary = () => ({ ok: true });
    const done = knDownload(proj);
    await vi.advanceTimersByTimeAsync(100);
    await done;
    expect(h.calls.map((c) => c[0])).toEqual(['knowledgeDownloadBinary']);
    expect(redraw).toHaveBeenCalledTimes(2);
    h.answers.knowledgeDownloadBinary = () => ({ error: 'offline' });
    const failed = knDownload(proj);
    await vi.advanceTimersByTimeAsync(100);
    await failed;
    expect(h.calls.map((c) => c[0]).slice(-2)).toEqual(['knowledgeDownloadBinary', 'getKnowledgeStatus']);
    h.answers.knowledgePickBinary = () => ({ canceled: true });
    await knPickBinary(proj);
    h.answers.knowledgePickBinary = () => ({ error: 'not executable' });
    await knPickBinary(proj);
    expect(alerts).toEqual(['not executable']);
    const drawn = redraw.mock.calls.length;
    h.answers.knowledgePickBinary = () => ({ path: '/opt/cbm' });
    await knPickBinary(proj);
    expect(redraw).toHaveBeenCalledTimes(drawn + 1);
  });
});

describe('opening a file or a symbol', () => {
  const proj = p();
  let editors: Map<string, KnEditor>;
  beforeEach(() => {
    vi.useFakeTimers();
    editors = new Map();
    vi.spyOn(pageDeps, 'projectEditors').mockReturnValue(editors);
  });

  test('a file outside the folder opens nothing; one inside is selected in the Files tab, and the line is picked once the editor shows it', async () => {
    const ui: { root?: string } = {};
    const fs: { selected?: string } = {};
    vi.spyOn(pageDeps, 'filesUi').mockReturnValue(ui);
    vi.spyOn(pageDeps, 'filesState').mockReturnValue(fs);
    await knOpenInFiles(proj, '/work/api', '/elsewhere/x.ts');
    expect(h.calls).toEqual([]);
    const selectRange = vi.fn();
    const opening = knOpenInFiles(proj, '/work/api', '/work/api/src/a.ts', 12);
    expect(ui.root).toBe('/work/api');
    expect(fs.selected).toBe('src/a.ts');
    expect(h.page.tab).toBe('files');
    editors.set('p1', { root: '/work/api', rel: 'src/a.ts', panel: { editorView: {}, selectRange } });
    await vi.advanceTimersByTimeAsync(60);
    await opening;
    expect(selectRange).toHaveBeenCalledWith(12, 0, 0);
  });

  test("without a line only the file shows; without the Files tab's state it still opens; the editor is asked for after 8 tries; it gives up", async () => {
    vi.spyOn(pageDeps, 'filesUi').mockReturnValue(null);
    vi.spyOn(pageDeps, 'filesState').mockReturnValue(undefined);
    const open = vi.spyOn(pageDeps, 'openFileInProjectEditor').mockImplementation(() => undefined);
    const selectRange = vi.fn();
    editors.set('p1', { root: '/work/api', rel: 'other.ts', panel: { editorView: {}, selectRange } });
    const opening = knOpenInFiles(proj, '/work/api', 'a.ts');
    await vi.advanceTimersByTimeAsync(50 * 7);
    expect(open).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(50);
    expect(open).toHaveBeenCalledWith(proj, 'a.ts', { root: '/work/api' });
    await vi.advanceTimersByTimeAsync(50 * 80);
    await opening;
    expect(selectRange).not.toHaveBeenCalled();
    editors.set('p1', { root: '/work/api', rel: 'b.ts', panel: { editorView: {}, selectRange } });
    await knOpenInFiles(proj, '/work/api', 'b.ts');
    expect(selectRange).not.toHaveBeenCalled();
    editors.set('p1', { root: '/work/api', rel: 'c.ts', panel: { selectRange } });
    const noView = knOpenInFiles(proj, '/work/api', 'c.ts');
    await vi.advanceTimersByTimeAsync(50 * 81);
    await noView;
  });

  test('a symbol by name opens at the file the snippet says, or the first suggestion when the name is ambiguous', async () => {
    const files = vi.spyOn(pageDeps, 'filesState').mockReturnValue({});
    vi.spyOn(pageDeps, 'filesUi').mockReturnValue({});
    editors.set('p1', { root: '/work/api', rel: 'src/a.ts', panel: { editorView: {}, selectRange: vi.fn() } });
    h.answers.knowledgeQuery = () => ({ file_path: '/work/api/src/a.ts', start_line: 3, source: 'x' });
    await knOpenQn(proj, '/work/api', 'api.a');
    expect(h.calls.find((c) => c[0] === 'knowledgeQuery')).toEqual(['knowledgeQuery', ['p1', '/work/api', 'get_code_snippet', { qualified_name: 'api.a', source_mode: 'outline', max_lines: 1 }]]);
    expect(files).toHaveBeenCalledTimes(1);
    h.answers.knowledgeQuery = () => ({ status: 'ambiguous', message: 'Multiple matches', suggestions: [{ qualified_name: 'api.a2', name: 'a', file_path: '/work/api/src/a.ts', start_line: 9 }] });
    await knOpenQn(proj, '/work/api', 'api.a');
    expect(files).toHaveBeenCalledTimes(2);
    h.answers.knowledgeQuery = () => ({ error: 'gone' });
    const alerts: string[] = [];
    vi.spyOn(Overlay, 'alertOnTarget').mockImplementation((text) => {
      alerts.push(String(text));
    });
    await knOpenQn(proj, '/work/api', 'api.a');
    expect(alerts).toEqual(['gone']);
    h.answers.knowledgeQuery = () => ({ name: 'nothing known' });
    await knOpenQn(proj, '/work/api', 'api.a');
    expect(files).toHaveBeenCalledTimes(2);
  });

  test('a symbol from anywhere goes to the panel of the Search view when it exists, else to its file', async () => {
    const panel = vi.fn();
    setKnSymbolPanel(panel);
    knShowSymbol(proj, '/work/api', 'api.a');
    expect(panel).toHaveBeenCalledWith(proj, '/work/api', 'api.a');
    setKnSymbolPanel(null);
    h.answers.knowledgeQuery = () => ({ name: 'nothing' });
    knShowSymbol(proj, '/work/api', 'api.a');
    await vi.advanceTimersByTimeAsync(0);
    expect(h.calls.map((c) => c[0])).toEqual(['knowledgeQuery']);
  });
});

describe('the ignore file', () => {
  const proj = p();
  let opened: string[];
  beforeEach(() => {
    opened = [];
    vi.useFakeTimers();
    vi.spyOn(pageDeps, 'projectEditors').mockReturnValue(new Map());
    vi.spyOn(pageDeps, 'filesUi').mockReturnValue({});
    vi.spyOn(pageDeps, 'filesState').mockImplementation((_p, root) => {
      opened.push(root);
      return {};
    });
  });

  test('is opened in the Files tab; made first, empty, when the folder has none', async () => {
    h.answers.readProjectFile = () => ({ content: 'node_modules' });
    void knEditIgnore(proj, '/work/api');
    await vi.advanceTimersByTimeAsync(0);
    expect(h.calls.map((c) => c[0])).toEqual(['readProjectFile', 'showProjectTab']);
    h.calls.length = 0;
    h.answers.readProjectFile = () => ({ error: 'ENOENT' });
    h.answers.createProjectEntry = () => ({ ok: true });
    void knEditIgnore(proj, '/work/api');
    await vi.advanceTimersByTimeAsync(0);
    expect(h.calls.map((c) => c[0])).toEqual(['readProjectFile', 'createProjectEntry', 'showProjectTab']);
    expect(h.calls[1]?.[1]).toEqual(['/work/api', '', '.cbmignore', 'file']);
  });

  test('a read that fails is a file that is not there', async () => {
    h.answers.readProjectFile = () => Promise.reject(new Error('gone'));
    h.answers.createProjectEntry = () => ({ ok: true });
    void knEditIgnore(proj, '/work/api');
    await vi.advanceTimersByTimeAsync(0);
    expect(h.calls.map((c) => c[0])).toEqual(['readProjectFile', 'createProjectEntry', 'showProjectTab']);
  });

  test('a file that appeared meanwhile is no error; another error is told and nothing opens', async () => {
    h.answers.readProjectFile = () => null;
    h.answers.createProjectEntry = () => ({ error: 'File already exists' });
    void knEditIgnore(proj, '/work/api');
    await vi.advanceTimersByTimeAsync(0);
    expect(opened).toEqual(['/work/api']);
    const alerts: string[] = [];
    vi.spyOn(Overlay, 'alertOnTarget').mockImplementation((text) => {
      alerts.push(String(text));
    });
    h.answers.createProjectEntry = () => ({ error: 'permission denied' });
    await knEditIgnore(proj, '/work/api');
    expect(alerts).toEqual(['permission denied']);
    expect(opened).toEqual(['/work/api']);
  });
});

describe('the dialogs and the live updates', () => {
  test("knOpenDialog gives the options to the page's form dialog", () => {
    const handle = partly<FormDialogHandle>({ close: vi.fn(), dialog: document.createElement('div') });
    const open = vi.spyOn(pageDeps, 'gitGraphOpenDialog').mockReturnValue(handle);
    const options = { title: 't', bodyHtml: '', onSubmit: () => Promise.resolve() };
    expect(knOpenDialog(options)).toBe(handle);
    expect(open).toHaveBeenCalledWith(options);
  });

  test('deleting a graph forgets what its views kept, reads the status and draws; an error stays in the dialog', async () => {
    const proj = p();
    const body = newBody(h);
    const s = knState(proj);
    Object.assign(knViewData(s, 'search', '/work/api'), { q: 1 });
    Object.assign(knViewData(s, 'search', '/work/web'), { q: 2 });
    const handle = { close: vi.fn(), dialog: document.createElement('div') };
    let options!: Parameters<typeof pageDeps.gitGraphOpenDialog>[0];
    vi.spyOn(pageDeps, 'gitGraphOpenDialog').mockImplementation((o) => {
      options = o;
      return partly<FormDialogHandle>(handle);
    });
    const render = vi.spyOn(knTabHooks, 'render').mockImplementation(() => undefined);
    knConfirmDelete(proj, '/work/api', body);
    expect(options.title).toBe('Delete the code graph of api?');
    expect(options.primaryDanger).toBe(true);
    h.answers.knowledgeDeleteIndex = () => ({ error: 'locked' });
    await expect(options.onSubmit?.()).rejects.toThrow('locked');
    expect(handle.close).not.toHaveBeenCalled();
    h.answers.knowledgeDeleteIndex = () => ({});
    await options.onSubmit?.();
    expect(handle.close).toHaveBeenCalledTimes(1);
    expect(s.views.search).toEqual({ '/work/web': { q: 2 } });
    expect(render).toHaveBeenCalledTimes(1);
    h.page.tab = 'files';
    await options.onSubmit?.();
    expect(render).toHaveBeenCalledTimes(1);
  });

  describe('knOnChanged marks the tabs stale and looks again after 250 ms', () => {
    beforeEach(() => {
      vi.useFakeTimers();
    });
    afterEach(async () => {
      await vi.advanceTimersByTimeAsync(300);
    });

    test('only the project it names; the views of the folder go with an ADR, trace or deletion; a call without a payload marks every tab', async () => {
      const a = p();
      const b: KnProject = { id: 'p2', root: '/other', folders: [] };
      for (const proj of [a, b]) {
        knState(proj).stale = false;
        knViewData(knState(proj), 'adr', '/f').x = 1;
      }
      knOnChanged({ projectId: 'p2', folderPath: '/f', reason: 'adr' });
      expect(knState(a).stale).toBe(false);
      expect(knState(b).stale).toBe(true);
      expect(knState(b).views.adr).toEqual({});
      expect(knState(a).views.adr).toEqual({ '/f': { x: 1 } });
      knOnChanged({ projectId: 'p1', folderPath: '/f', reason: 'indexed' });
      expect(knState(a).views.adr).toEqual({ '/f': { x: 1 } });
      knOnChanged();
      expect(knState(a).stale).toBe(true);
      await vi.advanceTimersByTimeAsync(300);
    });

    test('and draws when the selected project is among them, its tab is the knowledge one and the status changed', async () => {
      const proj = p();
      knState(proj).status = status();
      knState(proj).statusSig = knStatusSignature(knState(proj).status);
      const body = newBody(h);
      body.className = 'ws-body kn-body';
      const render = vi.spyOn(knTabHooks, 'render').mockImplementation(() => undefined);
      h.answers.getKnowledgeStatus = () => ({ ...status(), settings: { enabled: false } });
      knOnChanged({ projectId: 'p1' });
      knOnChanged({ projectId: 'p1' });
      await vi.advanceTimersByTimeAsync(250);
      expect(h.calls.filter((c) => c[0] === 'getKnowledgeStatus')).toHaveLength(1);
      expect(render).toHaveBeenCalledTimes(1);
      knOnChanged({ projectId: 'p1' });
      await vi.advanceTimersByTimeAsync(250);
      expect(render).toHaveBeenCalledTimes(1);
      h.page.tab = 'files';
      knOnChanged({ projectId: 'p1' });
      await vi.advanceTimersByTimeAsync(250);
      expect(h.calls.filter((c) => c[0] === 'getKnowledgeStatus')).toHaveLength(2);
      h.page.tab = 'knowledge';
      knOnChanged({ projectId: 'nobody' });
      h.page.selected = { id: 'p2' };
      knOnChanged({ projectId: 'p1' });
      await vi.advanceTimersByTimeAsync(250);
      h.page.selected = null;
      knOnChanged({ projectId: 'p1' });
      await vi.advanceTimersByTimeAsync(250);
      expect(h.calls.filter((c) => c[0] === 'getKnowledgeStatus')).toHaveLength(2);
    });
  });

  test('the page is listened to once for each api object', () => {
    const subscribe = vi.fn();
    Object.assign(window, { api: { onKnowledgeChanged: subscribe } });
    knSubscribeChanges();
    knSubscribeChanges();
    expect(subscribe).toHaveBeenCalledTimes(1);
    expect(subscribe).toHaveBeenCalledWith(knOnChanged);
    const other = vi.fn();
    Object.assign(window, { api: { onKnowledgeChanged: other } });
    knSubscribeChanges();
    expect(other).toHaveBeenCalledTimes(1);
    Object.assign(window, { api: {} });
    knSubscribeChanges();
    vi.stubGlobal('window', undefined);
    expect(() => knSubscribeChanges()).not.toThrow();
    vi.unstubAllGlobals();
    expect(knowledgeTabs).toBeDefined();
    expect(renderKnowledgeTab).toBeTypeOf('function');
  });
});
