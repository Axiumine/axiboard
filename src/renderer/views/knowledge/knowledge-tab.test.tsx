// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The Node Knowledge tab as a whole (renderKnowledgeTab into a body, the registry, the bar-only
// redraw, knOnChanged), the links, the agents and the Lens (the legacy files they were first compared with
// are gone: the goldens of testing/golden/r9 hold what those drew).
/// <reference types="node" />
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { act } from 'react';
import { flushSync } from 'react-dom';
import { unmountIsland } from '../../app/mount';
import { knAskAgentButtonHtml } from './agents';
import { KN_LENS_CSS, KN_LENS_PARTITION, knLens, knLensCode, knLensHost, knLensPlace, knLensShow } from './lens';
import { KN_LENS_RECOLOR_SOURCE } from './lens-recolor';
import { knGitMenuItems, knImpactButtonHtml, knIsAttached, knOpenFileSymbols, knOpenImpact, knOpenSearch, knProjectById, knRenderSideCard, knSideCache } from './links';
import { clearKnowledgeViews, registerKnowledgeView, registeredKnowledgeViews } from './registry';
import * as ts from './state';
import { drawKnowledgeTab } from './KnowledgeTab';
import { pageDeps } from './page-deps';
import type { KnowledgeViewProps } from './registry';
import type { KnProject, KnStatus } from './state';

const g = window as unknown as Record<string, unknown>;
(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
const project = (folders: string[]): KnProject => ({ id: 'p1', root: '/work/proj', folders: folders.map(p => ({ path: p, mode: 'in-place' })) });
const BIN = { found: { path: '/opt/cbm', version: '0.12.1', source: 'agents', ok: true }, minimum: '0.12.1', pinned: '0.12.1', canDownload: true, installDir: '/h/.local/bin' };
const ready = (path: string, name: string, nodes = 10) => ({ path, name, indexed: true, index: { status: 'ready', nodes, edges: nodes * 2, indexed_at: '2026-01-02T03:04:05Z' }, job: null });
const STATUS: KnStatus = { binary: BIN, client: { running: true }, settings: { enabled: true, mode: 'full' }, agents: {}, folders: [ready('/work/api', 'api'), { path: '/work/web', indexed: false }] };

let calls: [string, unknown[]][] = [];
let answers: Record<string, (...args: unknown[]) => unknown> = {};
let tab: string;
let selected: KnProject | null;
let viewer: HTMLElement;

beforeEach(() => {
  calls = [];
  answers = { getKnowledgeStatus: () => structuredClone(STATUS) };
  tab = 'knowledge';
  ts.knowledgeTabs.clear();
  knSideCache.clear();
  clearKnowledgeViews();
  viewer = document.createElement('div');
  viewer.id = 'project-viewer';
  document.body.appendChild(viewer);
  // The page's calls of page-deps.ts are the test's: the selected project, the tab shown, the viewer.
  vi.spyOn(pageDeps, 'projectViewer').mockImplementation(() => viewer);
  vi.spyOn(pageDeps, 'selectedProject').mockImplementation(() => selected);
  vi.spyOn(pageDeps, 'projectTab').mockImplementation(() => tab);
  vi.spyOn(pageDeps, 'showProjectTab').mockImplementation((p, t) => { tab = t; calls.push(['showProjectTab', [(p as KnProject).id, t]]); });
  vi.spyOn(pageDeps, 'findTreeProject').mockImplementation((id) => (selected && selected.id === id ? selected : null));
  g.api = new Proxy({ platform: 'darwin' }, {
    get: (target, name: string) => {
      if (name in target) return (target as Record<string, unknown>)[name];
      return (...args: unknown[]) => { calls.push([name, args]); return Promise.resolve(answers[name] ? answers[name](...args) : {}); };
    },
  });
  selected = project(['/work/api', '/work/web']);
});

afterEach(() => {
  for (const el of Array.from(document.body.children)) { try { unmountIsland(el, { sync: true }); } catch { /* none */ } }
  document.body.innerHTML = '';
  for (const name of ['api']) Reflect.deleteProperty(g, name);
  vi.useRealTimers();
  vi.restoreAllMocks();
});

const settle = () => act(async () => { await new Promise(r => setTimeout(r, 0)); });
function newBody(): HTMLElement {
  const body = document.createElement('div');
  body.id = 'ws-body';
  body.className = 'ws-body';
  viewer.replaceChildren(body);
  return body;
}

describe('the tab in the project page', () => {
  test('draws the bar and the Overview into the body and asks for the status', async () => {
    const p = selected as KnProject;
    const body = newBody();
    act(() => { drawKnowledgeTab(p, body); });
    expect(body.className).toBe('ws-body git-workspace-body kn-body');
    expect([...body.querySelectorAll('[data-kn-view]')].map(b => b.textContent)).toEqual(['Overview', 'Settings']);
    expect(body.querySelector('.kn-nav')?.getAttribute('aria-label')).toBe('Node Knowledge view');
    expect(body.querySelector('.tabs-scroll > .kn-nav')).not.toBeNull();
    expect(body.querySelector('#kn-view .kn-loading')?.textContent).toBe('Looking for codebase-memory-mcp…');
    expect(calls.map(c => c[0])).toEqual(['getKnowledgeStatus']);
    await settle();
    expect(body.querySelector('.kn-folder-select')).not.toBeNull();
    expect(body.querySelectorAll('.kn-folder-card')).toHaveLength(2);
    expect(calls.map(c => c[0])).toEqual(['getKnowledgeStatus', 'knowledgeQuery', 'knowledgeQuery']);
  });

  test('a view picked redraws the whole tab, a view that is already shown does nothing', async () => {
    const p = selected as KnProject;
    const body = newBody();
    act(() => { drawKnowledgeTab(p, body); });
    await settle();
    const settings = body.querySelector<HTMLElement>('[data-kn-view="settings"]') as HTMLElement;
    act(() => { settings.click(); });
    expect(ts.knState(p).view).toBe('settings');
    expect(body.querySelector('#kn-set-enabled')).not.toBeNull();
    expect(body.querySelector('[data-kn-view="settings"]')?.classList.contains('active')).toBe(true);
    const view = body.querySelector('#kn-view');
    act(() => { (body.querySelector('[data-kn-view="settings"]') as HTMLElement).click(); });
    expect(body.querySelector('#kn-view')).toBe(view);
  });

  test('a view of the registry is offered, gets its props and draws again with redraw()', async () => {
    const seen: KnowledgeViewProps[] = [];
    function Probe(props: KnowledgeViewProps) {
      seen.push(props);
      const d = ts.knViewData<{ n?: number }>(props.state, 'probe', props.folder);
      return <div className="probe"><span className="n">{d.n ?? 0}</span><input className="typed" /><button type="button" onClick={() => { d.n = (d.n ?? 0) + 1; props.redraw(); }}>inc</button></div>;
    }
    registerKnowledgeView('search', Probe);
    expect(registeredKnowledgeViews()).toEqual(['search']);
    const p = selected as KnProject;
    ts.knState(p).view = 'search';
    const body = newBody();
    act(() => { drawKnowledgeTab(p, body); });
    await settle();
    expect([...body.querySelectorAll('[data-kn-view]')].map(b => b.getAttribute('data-kn-view'))).toEqual(['overview', 'search', 'settings']);
    const props = seen[seen.length - 1];
    expect(props.project).toBe(p);
    expect(props.folder).toBe('/work/api');
    expect(props.body).toBe(body);
    expect(props.state).toBe(ts.knState(p));
    expect(props.hostRef.current?.id).toBe('kn-view');
    const input = body.querySelector<HTMLInputElement>('.typed') as HTMLInputElement;
    input.value = 'typed';
    act(() => { (body.querySelector('.probe button') as HTMLElement).click(); });
    expect(body.querySelector('.n')?.textContent).toBe('1');
    expect(body.querySelector<HTMLInputElement>('.typed')?.value).toBe('typed');
  });

  test('a status change that only touches the bar leaves the view as it is, one that changes the gate draws it again', async () => {
    function Probe() { return <div className="probe"><input className="typed" /></div>; }
    registerKnowledgeView('search', Probe);
    const p = selected as KnProject;
    ts.knState(p).view = 'search';
    const body = newBody();
    act(() => { drawKnowledgeTab(p, body); });
    await settle();
    const input = body.querySelector<HTMLInputElement>('.typed') as HTMLInputElement;
    input.value = 'kept';
    input.focus();
    const s = ts.knState(p);
    s.status = { ...(s.status as KnStatus), folders: [{ ...ready('/work/api', 'api'), job: { state: 'running', kind: 'refresh' } }, { path: '/work/web', indexed: false }] };
    act(() => { ts.knStatusChanged(p); });
    expect(body.querySelector('.kn-subnav-meta')?.textContent).toBe('Refreshing…');
    expect(body.querySelector('.typed')).toBe(input);
    expect(input.value).toBe('kept');
    expect(document.activeElement).toBe(input);
    // The folder has no graph any more: the gate takes over.
    s.status = { ...(s.status as KnStatus), folders: [{ path: '/work/api', indexed: false }, { path: '/work/web', indexed: false }] };
    act(() => { ts.knStatusChanged(p); });
    expect(body.querySelector('.typed')).toBeNull();
    expect(body.querySelector('.kn-notice-title')?.textContent).toBe('api has no code graph yet');
  });

  test('the folder picked is kept and the whole tab drawn again', async () => {
    const p = selected as KnProject;
    const body = newBody();
    act(() => { drawKnowledgeTab(p, body); });
    await settle();
    const select = body.querySelector<HTMLSelectElement>('.kn-folder-select') as HTMLSelectElement;
    expect(select.value).toBe('/work/api');
    expect(select.querySelector('option[selected]')?.getAttribute('value')).toBe('/work/api');
    act(() => { select.value = '/work/web'; select.dispatchEvent(new Event('change', { bubbles: true })); });
    expect(ts.knState(p).folder).toBe('/work/web');
    expect(body.querySelector<HTMLSelectElement>('.kn-folder-select')?.value).toBe('/work/web');
    expect(body.querySelector('.kn-folder-select option[selected]')?.getAttribute('value')).toBe('/work/web');
    expect(body.querySelector('.kn-notice-title')?.textContent).toBe('web has no code graph yet');
  });

  test('a view that is not registered any more falls back to the Overview', () => {
    const p = selected as KnProject;
    ts.knState(p).view = 'trace';
    const body = newBody();
    act(() => { drawKnowledgeTab(p, body); });
    expect(ts.knState(p).view).toBe('overview');
  });

  test('knRedraw only draws the tab that is on screen', async () => {
    const p = selected as KnProject;
    const body = newBody();
    body.className = 'ws-body git-workspace-body kn-body';
    act(() => { drawKnowledgeTab(p, body); });
    await settle();
    ts.knState(p).view = 'settings';
    tab = 'files';
    act(() => { ts.knRedraw(p); });
    expect(body.querySelector('#kn-set-enabled')).toBeNull();
    tab = 'knowledge';
    act(() => { ts.knRedraw(p); });
    expect(body.querySelector('#kn-set-enabled')).not.toBeNull();
  });
});

describe('the actions', () => {
  test('knIndex, knIndexAll and the toast of an error', async () => {
    const p = selected as KnProject;
    const body = newBody();
    act(() => { drawKnowledgeTab(p, body); });
    await settle();
    calls = [];
    await act(async () => { await ts.knIndex(p, '/work/web', body, 'fast'); });
    expect(calls.map(c => [c[0], ...c[1]])).toEqual([['knowledgeIndex', 'p1', '/work/web', { mode: 'fast' }], ['getKnowledgeStatus', 'p1']]);
    calls = [];
    await act(async () => { await ts.knIndexAll(p, body); });
    expect(calls[0]).toEqual(['knowledgeIndexAll', ['p1', {}]]);
    const alert = vi.spyOn(window, 'alert').mockImplementation(() => undefined);
    answers.knowledgeIndex = () => ({ error: 'no good' });
    calls = [];
    await act(async () => { await ts.knIndex(p, '/work/web', body); });
    expect(alert).toHaveBeenCalledWith('no good');
    expect(calls.map(c => c[0])).toEqual(['knowledgeIndex']);
    await act(async () => { await ts.knIndex(p, null, body); });
  });

  test('knOnChanged marks the tabs stale and looks again after 250 ms, once', async () => {
    vi.useFakeTimers();
    const p = selected as KnProject;
    const s = ts.knState(p);
    s.stale = false;
    s.views.search = { '/work/api': { a: 1 }, '/work/web': { b: 1 } };
    ts.knOnChanged({ projectId: 'p1', folderPath: '/work/api', reason: 'adr' });
    ts.knOnChanged({ projectId: 'other' });
    ts.knOnChanged({ projectId: 'p1', folderPath: '/work/web', reason: 'index' });
    expect(s.stale).toBe(true);
    expect(s.views.search).toEqual({ '/work/web': { b: 1 } });
    expect(calls).toEqual([]);
    await vi.advanceTimersByTimeAsync(249);
    expect(calls).toEqual([]);
    await vi.advanceTimersByTimeAsync(2);
    expect(calls.map(c => c[0])).toEqual(['getKnowledgeStatus']);
    tab = 'files';
    calls = [];
    ts.knOnChanged({});
    await vi.advanceTimersByTimeAsync(300);
    expect(calls).toEqual([]);
  });

  test('knOpenInFiles selects the file in the Files tab first', async () => {
    const p = selected as KnProject;
    const ui: { root?: string } = {};
    const state: { selected?: string } = {};
    vi.spyOn(pageDeps, 'filesUi').mockImplementation(() => ui);
    vi.spyOn(pageDeps, 'filesState').mockImplementation(() => state);
    const editors = new Map<string, unknown>([['p1', { root: '/work/api', rel: 'src/a.ts', panel: { editorView: {}, selectRange: (...a: unknown[]) => calls.push(['selectRange', a]) } }]]);
    vi.spyOn(pageDeps, 'projectEditors').mockImplementation(() => editors);
    await ts.knOpenInFiles(p, '/work/api', '/work/api/src/a.ts', 12);
    expect(ui.root).toBe('/work/api');
    expect(state.selected).toBe('src/a.ts');
    expect(calls).toEqual([['showProjectTab', ['p1', 'files']], ['selectRange', [12, 0, 0]]]);
    calls = [];
    await ts.knOpenInFiles(p, '/work/api', '/etc/passwd');
    expect(calls).toEqual([]);
  });
});

describe('the links', () => {
  test('knIsAttached, knProjectById, knGitMenuItems and the Impact button answer for attached folders only', () => {
    const p = selected as KnProject;
    expect(['/work/api', '/work/api/nested', '', null, undefined].map(f => knIsAttached(p, f))).toEqual([true, false, false, false, false]);
    expect(knIsAttached(null, '/work/api')).toBe(false);
    expect(knProjectById('p1')).toBe(p);
    expect(knProjectById('gone')).toBeNull();
    expect(knImpactButtonHtml()).not.toMatch(/git-view-btn/);
    expect(knImpactButtonHtml()).toMatch(/data-kn-act="git-impact"/);
    const items = (ctx: { projectId: string; folderPath: string }, kind: string, commit?: { hash?: string }) => knGitMenuItems(ctx, kind, commit).map(i => [i.id, i.label]);
    expect(items({ projectId: 'p1', folderPath: '/work/api' }, 'commit', { hash: 'abc123' })).toEqual([['knowledgeImpact', 'Impact of the changes since this Commit']]);
    expect(items({ projectId: 'p1', folderPath: '/work/api' }, 'uncommitted')).toEqual([['knowledgeImpact', 'Impact of the uncommitted changes']]);
    expect(items({ projectId: 'p1', folderPath: '/work/api/nested' }, 'commit', { hash: 'x' })).toEqual([]);
    expect(items({ projectId: 'gone', folderPath: '/work/api' }, 'uncommitted')).toEqual([]);
    expect(items({ projectId: 'p1', folderPath: '/work/api' }, 'commit', {})).toEqual([]);
  });

  test('knOpenImpact, knOpenFileSymbols and knOpenSearch set the state and show the tab', () => {
    ts.knowledgeTabs.clear();
    calls = [];
    tab = 'files';
    const p = selected as KnProject;
    knOpenImpact(p, '/work/api', 'since', 'abc');
    expect(ts.knState(p)).toMatchObject({ folder: '/work/api', view: 'impact' });
    expect(ts.knViewData(ts.knState(p), 'impact', '/work/api')).toMatchObject({ against: 'since', ref: 'abc', scope: 'impact', result: null, error: null, autorun: true });
    knOpenFileSymbols(p, '/work/web', 'src/x.ts');
    expect(ts.knState(p)).toMatchObject({ folder: '/work/web', view: 'search' });
    expect(ts.knViewData(ts.knState(p), 'search', '/work/web')).toMatchObject({ kind: 'symbols', query: '', filePattern: 'src/x.ts', autorun: true });
    knOpenSearch(p, '/work/api', '  foo ');
    expect(ts.knViewData(ts.knState(p), 'search', '/work/api')).toMatchObject({ kind: 'symbols', query: '  foo ', autorun: true });
    // Not an attached folder: nothing changes.
    knOpenImpact(p, '/not/attached');
    expect(ts.knState(p).folder).toBe('/work/api');
    expect(calls.filter(c => c[0] === 'showProjectTab').map(c => c[1])).toEqual([['p1', 'knowledge'], ['p1', 'knowledge']]); // Impact asks for the tab; once shown, a file's symbols draw it again, a search always asks
    // The tab already shown is drawn again, not asked for.
    calls = [];
    knOpenImpact(p, '/work/web');
    expect(calls.filter(c => c[0] === 'showProjectTab')).toEqual([]);
    expect(ts.knState(p)).toMatchObject({ folder: '/work/web', view: 'impact' });
  });

  test('the Code graph card on the Overview, for projects with the graph on', async () => {
    const p = selected as KnProject;
    answers.getKnowledgeSettings = () => ({ settings: { enabled: true } });
    answers.getKnowledgeStatus = () => ({ folders: [ready('/work/api', 'api'), { path: '/work/web', indexed: false, job: { state: 'running', kind: 'index' } }] });
    knSideCache.clear();
    const mine = document.createElement('div');
    mine.id = 'ws-kn-card';
    mine.hidden = true;
    document.body.appendChild(mine);
    await act(async () => { await knRenderSideCard(p, mine); });
    expect(mine.hidden).toBe(false);
    expect(mine.textContent).toMatch(/Code graph/);
    expect(mine.textContent).toMatch(/not indexed|nodes/);
    // A search from the card opens the Search view on the folder shown.
    const form = mine.querySelector('form') as HTMLFormElement;
    (form.querySelector('input') as HTMLInputElement).value = 'handler';
    act(() => { form.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true })); });
    expect(ts.knState(p).view).toBe('search');
    expect(ts.knState(p).folder).toBe('/work/api');
    expect((ts.knViewData(ts.knState(p), 'search', '/work/api') as { query: string }).query).toBe('handler');
    // The graph off: nothing, hidden.
    answers.getKnowledgeSettings = () => ({ settings: { enabled: false } });
    await act(async () => { await knRenderSideCard(p, mine); });
    expect(mine.hidden).toBe(true);
    expect(mine.innerHTML).toBe('');
  });
});

describe('the agents', () => {
  test('the button markup is the Ask an agent button of its kind', () => {
    for (const kind of ['explore', 'review']) expect(knAskAgentButtonHtml(kind)).toMatch(new RegExp(`data-kn-ask="${kind}"`));
  });

  test('Ask an agent and Install open their dialogs, and an error without output is an alert', async () => {
    const opened: Record<string, unknown>[] = [];
    const open = (o: Record<string, unknown>) => { opened.push(o); return { dialog: document.createElement('div'), close: () => undefined }; };
    vi.spyOn(pageDeps, 'gitGraphOpenDialog').mockImplementation(open as never);
    const { knAskAgent, knInstallAgents } = await import('./agents');
    const p = selected as KnProject;
    for (const [kind, defaults] of [['explore', { question: 'How <b>?' }], ['review', { change: 'HEAD~1', base_branch: 'main' }], ['review', {}], ['explore', undefined]] as const) {
      opened.length = 0;
      knAskAgent(p, '/work/api', kind, defaults);
      expect(opened).toHaveLength(1);
      expect(String(opened[0].bodyHtml)).not.toMatch(/<b>\?/);
    }
    answers.knowledgeInstallAgents = () => ({ output: 'would change <x>' });
    opened.length = 0;
    await knInstallAgents();
    expect(opened).toHaveLength(1);
    expect(String(opened[0].bodyHtml)).toContain('would change &lt;x&gt;');
    // An error without output is an alert, no dialog.
    const alert = vi.spyOn(window, 'alert').mockImplementation(() => undefined);
    answers.knowledgeInstallAgents = () => ({ error: 'fail' });
    opened.length = 0;
    await knInstallAgents();
    expect(opened).toEqual([]);
    expect(alert).toHaveBeenCalledWith('fail');
  });
});

describe('the Lens', () => {
  test('its recolor script, partition and theme code', () => {
    expect(KN_LENS_RECOLOR_SOURCE).toMatch(/^function knLensRecolor\(accent, shades\) \{/);
    expect(KN_LENS_CSS).toMatch(/content: 'LENS'/);
    expect(KN_LENS_PARTITION).toBe('persist:cbm-lens');
    expect(knLensCode('#112233', { background: '#000', foreground: '#fff' })).toBe(`window.__axLensRecolor = ${KN_LENS_RECOLOR_SOURCE}; window.__axLensRecolor("#112233", {"background":"#000","foreground":"#fff"});`);
    expect(knLensCode('#112233', null)).toContain('window.__axLensRecolor("#112233", null);');
  });

  test('the host and the webview are made once, on the body, and hidden with the slot gone', () => {
    const host = knLensHost();
    expect(knLensHost()).toBe(host);
    expect(host.className).toBe('kn-lens-host');
    expect(host.hidden).toBe(true);
    expect(host.parentElement).toBe(document.body);
    const webview = host.querySelector('webview') as HTMLElement;
    expect(webview.getAttribute('partition')).toBe('persist:cbm-lens');
    expect(webview.className).toBe('kn-lens-webview');
    const slot = document.createElement('div');
    document.body.appendChild(slot);
    slot.getBoundingClientRect = () => ({ left: 10, top: 20, width: 300, height: 200, right: 310, bottom: 220, x: 10, y: 20, toJSON: () => ({}) });
    vi.useFakeTimers();
    knLensShow(slot, 'http://127.0.0.1:9749/');
    expect(webview.getAttribute('src')).toBe('http://127.0.0.1:9749/');
    expect(host.hidden).toBe(false);
    expect(host.style.left).toBe('10px');
    expect(host.style.width).toBe('300px');
    slot.remove();
    vi.advanceTimersByTime(300);
    expect(host.hidden).toBe(true);
    expect(knLens.timer).toBeNull();
    knLensShow(slot, 'http://127.0.0.1:9749/');
    expect(webview.getAttribute('src')).toBe('http://127.0.0.1:9749/');
    knLensPlace();
    for (const el of [host]) el.remove();
    knLens.host = null; knLens.webview = null; knLens.url = null; knLens.slot = null;
    if (knLens.timer) clearInterval(knLens.timer);
    knLens.timer = null;
  });

  test('the Lens view asks for the Lens, then shows a notice or the slot', async () => {
    const { KnowledgeLens } = await import('./lens');
    registerKnowledgeView('lens', KnowledgeLens);
    const p = selected as KnProject;
    const s = ts.knState(p);
    s.view = 'lens';
    const body = newBody();
    answers.knowledgeLens = () => ({ enabled: false, reachable: false, port: 9749, url: 'http://127.0.0.1:9749/' });
    act(() => { drawKnowledgeTab(p, body); });
    await settle();
    expect(calls.filter(c => c[0] === 'knowledgeLens')).toEqual([['knowledgeLens', ['p1', '/work/api', 'galaxy']]]);
    expect(body.querySelector('.kn-notice-title')?.textContent).toBe('The Lens is off');
    answers.setKnowledgeConfig = () => ({});
    answers.knowledgeLens = () => ({ enabled: true, reachable: true, port: 9749, project: 'api', url: 'http://127.0.0.1:9749/' });
    await act(async () => { (body.querySelector('[data-kn-act="enable"]') as HTMLElement).click(); });
    await settle();
    expect(calls.find(c => c[0] === 'setKnowledgeConfig')?.[1]).toEqual(['ui_enabled', 'true']);
    expect(body.querySelector('[data-kn-lens-slot]')).not.toBeNull();
    expect(body.querySelector('.ws-help')?.textContent).toBe('Lens on api, served by codebase-memory-mcp on port 9749');
    expect(knLens.url).toBe('http://127.0.0.1:9749/');
    if (knLens.timer) clearInterval(knLens.timer);
  });
});
