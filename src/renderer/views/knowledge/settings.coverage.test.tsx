// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The Settings view of the Node Knowledge tab (settings.tsx) in the cases its golden does not draw: a status that is
// not there yet, a mode nobody knows, the agents on each system, folders with and without a graph, the program found
// in each place, an update, a session that stopped, and what each control saves.
import { act, fireEvent, render } from '@testing-library/react';
import { describe, expect, test, vi } from 'vitest';
import { KnAgentRows, KnowledgeSettings } from './settings';
import { pageDeps } from './page-deps';
import * as StateModule from './state';
import { knState } from './state';
import type { KnStatus } from './state';
import { BIN, knowledgeHarness, project, ready, renderKnowledgeView, settle } from './knowledge.scenarios';

const h = knowledgeHarness();
const P = project();

const draw = async (status: KnStatus | null, proj = P) => {
  knState(proj).status = status;
  const view = renderKnowledgeView(KnowledgeSettings, { project: proj });
  await settle();
  return view;
};
const full = (extra: Partial<KnStatus> = {}): KnStatus => ({
  binary: BIN, client: { running: true }, settings: { enabled: true, autoRefresh: true, crossRepo: false, mode: 'fast', toolProfile: 'all' }, agents: { claude: 'global' },
  folders: [ready('/work/api', 'api'), { path: '/work/web', indexed: false }], ...extra,
});

describe('the agents', () => {
  const rows = (agents: Record<string, string | undefined> | undefined, enabled: boolean | undefined, platform?: string) => {
    const { container } = render(<KnAgentRows {...(agents === undefined ? {} : { agents })} {...(enabled === undefined ? {} : { enabled })} {...(platform === undefined ? {} : { platform })} />);
    return [...container.querySelectorAll('.ws-row')].map(r => [r.querySelector('.ws-row-k span')?.textContent, r.querySelector('.kn-label')?.textContent, r.querySelector('.kn-label')?.className]);
  };

  test('their own config, a command line of the session, nothing; the label says which', () => {
    const [claude, codex, opencode] = rows({ claude: 'global', codex: 'session', opencode: undefined }, true);
    expect(claude).toEqual(['Claude Code has codebase-memory-mcp in its own config: every session sees the graph.', 'Its own', 'kn-label']);
    expect(codex).toEqual(['Codex has no codebase-memory-mcp of its own: Axiboard gives this project\'s sessions the server on their command line.', 'Per session', 'kn-label kn-label--muted']);
    expect(opencode).toEqual(['Needs codebase-memory-mcp.', '—', 'kn-label kn-label--muted']);
  });

  test('with the graph off, a session that would get the server is told it needs the graph on; OpenCode asks for its version and its shared service', () => {
    expect(rows({ codex: 'session' }, false)[1]?.[0]).toBe('Codex has no codebase-memory-mcp of its own: with the code graph on, Axiboard gives this project\'s sessions the server.');
    expect(rows({ opencode: 'session' }, true)[2]?.[0]).toMatch(/shared service.*Needs OpenCode 2\.4\.1 or newer\.$/);
    expect(rows({ opencode: 'session' }, false)[2]?.[0]).toMatch(/^OpenCode has no codebase-memory-mcp of its own: with the code graph on.* Needs OpenCode 2\.4\.1 or newer\.$/);
  });

  test('on Windows OpenCode never gets it; the platform is the window\'s without one given', () => {
    expect(rows({ opencode: 'session' }, true, 'win32')[2]).toEqual(['OpenCode has no codebase-memory-mcp of its own: on Windows, Axiboard does not add the server to its sessions.', '—', 'kn-label kn-label--muted']);
    expect(rows(undefined, true)[0]?.[1]).toBe('—');
    const { container } = render(<KnAgentRows />);
    expect(container.querySelectorAll('.ws-row')).toHaveLength(3);
  });
});

describe('the view', () => {
  test('a status that is not there yet is a page of defaults, with no program', async () => {
    const view = await draw(null);
    expect(view.container.textContent).toContain('Not found');
    expect(view.container.querySelector('.ws-path')).toBeNull();
    expect(view.container.querySelector('[data-kn-act="clear-binary"]')).toBeNull();
    expect(view.container.textContent).toContain('Starts when the tab asks something');
    expect(view.container.querySelector('[data-kn-folder="/work/api"] .ws-row-k > span')?.textContent).toBe('Not indexed yet');
    expect(view.container.querySelector<HTMLInputElement>('#kn-set-enabled')?.checked).toBe(false);
  });

  test('a mode nobody knows is read as the first; the hint of the mode the settings name', async () => {
    const unknown = await draw(full({ settings: { mode: 'sideways' } }));
    expect(unknown.container.querySelector('.ws-card .ws-row:nth-child(3) .ws-row-k span')?.textContent).toBe('Everything, with semantic links and docs.');
    unknown.unmount();
    const known = await draw(full());
    expect(known.container.querySelector('.ws-card .ws-row:nth-child(3) .ws-row-k span')?.textContent).toBe('Structure and calls only.');
  });

  test('the program, from each place it can come from, and with a path or not', async () => {
    const places: [string, string][] = [['override', 'from AXIBOARD_CBM'], ['settings', 'chosen in Axiboard'], ['agents', 'the one your agents use'], ['installed', 'installed on this computer'], ['elsewhere', '']];
    for (const [source, text] of places) {
      const view = await draw(full({ binary: { found: { path: '/opt/cbm', version: '0.12.1', source, ok: true } } }));
      expect(view.container.querySelector('.ws-row-k span')?.textContent).toBeDefined();
      expect(view.container.textContent).toContain(`0.12.1, ${text}`);
      expect(view.container.querySelector('[data-kn-act="clear-binary"]') !== null).toBe(source === 'settings');
      view.unmount();
    }
  });

  test('an update is announced, with the release page the status gives or the project\'s own', async () => {
    const open = vi.fn();
    (window as unknown as { api: Record<string, unknown> }).api = { openExternal: open, platform: 'linux' };
    const view = await draw(full({ binary: { ...BIN, updateAvailable: true, latest: '0.13.0', releasePage: 'https://example.test/rel' } }));
    expect(view.container.textContent).toContain('0.13.0 is out.');
    fireEvent.click(view.container.querySelector('[data-kn-act="releases"]') as HTMLElement);
    expect(open).toHaveBeenLastCalledWith('https://example.test/rel');
    view.unmount();
    const plain = await draw(full({ binary: { ...BIN, updateAvailable: true, latest: '0.13.0' } }));
    fireEvent.click(plain.container.querySelector('[data-kn-act="releases"]') as HTMLElement);
    expect(open).toHaveBeenLastCalledWith('https://github.com/DeusData/codebase-memory-mcp/releases');
    plain.unmount();
    expect((await draw(full())).container.querySelector('[data-kn-act="releases"]')).toBeNull();
  });

  test('the session: running, stopped with its error, or not started', async () => {
    const session = async (client: KnStatus['client']) => {
      const status = full();
      if (client === undefined) delete status.client;
      else status.client = client;
      const view = await draw(status);
      const row = [...view.container.querySelectorAll('.ws-row')].find(r => r.querySelector('.ws-row-k b')?.textContent === 'Session');
      view.unmount();
      return row?.querySelector('.ws-row-k span')?.textContent;
    };
    expect(await session({ running: true })).toBe('Running');
    expect(await session({ error: 'crashed' })).toBe('crashed');
    expect(await session({})).toBe('Starts when the tab asks something');
    expect(await session(undefined)).toBe('Starts when the tab asks something');
  });

  test('folders: the project folder cannot be shared or deleted; one being indexed shows it; one without a graph offers to index it', async () => {
    const proj: StateModule.KnProject = { id: 'p1', root: '/work/proj', folders: [{ path: '/work/api', mode: 'in-place' }, { path: '/work/wt', mode: 'worktree' }] };
    h.page.selected = proj;
    const view = await draw(full({ folders: [
      { path: '/work/proj', mode: 'project', indexed: true, name: 'proj', index: ready('/work/proj', 'p').index },
      { ...ready('/work/api', 'api'), mode: 'in-place', shared: true },
      { path: '/work/wt', mode: 'worktree', indexed: false, job: { state: 'running', kind: 'index' } },
    ] }), proj);
    const folder = (path: string) => view.container.querySelector(`[data-kn-folder="${path}"]`) as HTMLElement;
    expect(folder('/work/proj').querySelector('[data-kn-share]')).toBeNull();
    expect(folder('/work/proj').querySelector('[data-kn-act="delete"]')).toBeNull();
    expect(folder('/work/proj').querySelector('.ws-row-k > span')?.textContent).toBe('CBM name: proj');
    expect(folder('/work/api').querySelector<HTMLInputElement>('[data-kn-share]')?.checked).toBe(true);
    expect(folder('/work/api').querySelector('[data-kn-act="delete"]')).not.toBeNull();
    expect(folder('/work/api').querySelector('[data-kn-act="index-folder"] span')?.textContent).toBe('Re-index');
    expect(folder('/work/wt').querySelector('.kn-busy')).not.toBeNull();
    expect(folder('/work/wt').querySelector('[data-kn-act="index-folder"]')).toBeNull();
  });

  test('a project with no folder says so, and has no Index all', async () => {
    const view = await draw(full({ folders: [] }), { id: 'none', folders: [] });
    expect(view.container.textContent).toContain('No folders attached.');
    expect(view.container.querySelector('[data-kn-act="index-all"]')).toBeNull();
  });
});

describe('what the controls do', () => {
  const saved = (view: { container: HTMLElement }) => view.container.querySelector('#kn-set-saved') as HTMLElement;
  const settings = () => h.calls.filter(c => c[0] === 'setKnowledgeSettings').map(c => c[1][1]);

  test('each switch and each choice is saved at once, and what CBM answers is the new setting; the Saved mark flashes', async () => {
    const flash = vi.spyOn(pageDeps, 'flashSaved').mockImplementation(() => undefined);
    h.answers.setKnowledgeSettings = (_p, patch) => ({ settings: { ...(patch as object), mode: 'fast' } });
    const view = await draw(full());
    fireEvent.click(view.container.querySelector('#kn-set-enabled') as HTMLElement);
    fireEvent.click(view.container.querySelector('#kn-set-refresh') as HTMLElement);
    fireEvent.click(view.container.querySelector('#kn-set-cross') as HTMLElement);
    fireEvent.change(view.container.querySelector('#kn-set-profile') as HTMLElement, { target: { value: 'scout' } });
    await settle();
    expect(settings()).toEqual([{ enabled: false }, { autoRefresh: false }, { crossRepo: true }, { toolProfile: 'scout' }]);
    expect(flash).toHaveBeenCalledTimes(4);
    expect(flash).toHaveBeenLastCalledWith(saved(view));
    expect(knState(P).status?.settings).toEqual({ toolProfile: 'scout', mode: 'fast' });
  });

  test('a mode saved draws the tab again; sharing a folder is saved by its path; an error is told and nothing is flashed', async () => {
    const flash = vi.spyOn(pageDeps, 'flashSaved').mockImplementation(() => undefined);
    const redraw = vi.spyOn(StateModule.knTabHooks, 'render').mockImplementation(() => undefined);
    const body = document.createElement('div');
    body.id = 'ws-body';
    body.className = 'ws-body kn-body';
    h.viewer.appendChild(body);
    h.answers.setKnowledgeSettings = () => ({ settings: {} });
    const view = await draw(full());
    fireEvent.change(view.container.querySelector('#kn-set-mode') as HTMLElement, { target: { value: 'moderate' } });
    await settle();
    expect(redraw).toHaveBeenCalledTimes(1);
    fireEvent.click(view.container.querySelector('[data-kn-folder="/work/web"] [data-kn-share]') as HTMLElement);
    await settle();
    expect(settings().at(-1)).toEqual({ share: { '/work/web': true } });
    const alerts: string[] = [];
    vi.spyOn(window, 'alert').mockImplementation((text) => { alerts.push(String(text)); });
    h.answers.setKnowledgeSettings = () => ({ error: 'read-only' });
    flash.mockClear();
    fireEvent.click(view.container.querySelector('#kn-set-enabled') as HTMLElement);
    await settle();
    expect(alerts).toEqual(['read-only']);
    expect(flash).not.toHaveBeenCalled();
  });

  test('a status that is gone is not written to, and the Saved mark may be gone too', async () => {
    const flash = vi.spyOn(pageDeps, 'flashSaved').mockImplementation(() => undefined);
    h.answers.setKnowledgeSettings = () => ({ settings: { enabled: true } });
    const view = await draw(null);
    fireEvent.click(view.container.querySelector('#kn-set-enabled') as HTMLElement);
    await settle();
    expect(knState(P).status).toBeNull();
    expect(flash).toHaveBeenCalledTimes(1);
  });

  test('Link needs two attached folders; it asks, draws the tab again, and an error is told', async () => {
    const redraw = vi.spyOn(StateModule.knTabHooks, 'render').mockImplementation(() => undefined);
    const body = document.createElement('div');
    body.id = 'ws-body';
    body.className = 'ws-body kn-body';
    h.viewer.appendChild(body);
    const one = await draw(full({ folders: [ready('/work/api', 'api')] }), project(['/work/api']));
    expect(one.container.querySelector<HTMLButtonElement>('[data-kn-act="link"]')?.disabled).toBe(true);
    expect(one.container.querySelector('[data-kn-act="link"]')?.getAttribute('title')).toBe('Needs two attached folders with a graph');
    one.unmount();
    const view = await draw(full());
    const link = view.container.querySelector<HTMLButtonElement>('[data-kn-act="link"]') as HTMLButtonElement;
    expect(link.title).toBe('');
    await act(async () => { link.click(); await Promise.resolve(); });
    await settle();
    expect(redraw).toHaveBeenCalledTimes(1);
    expect(link.disabled).toBe(false);
    const alerts: string[] = [];
    vi.spyOn(window, 'alert').mockImplementation((text) => { alerts.push(String(text)); });
    h.answers.knowledgeLinkCrossRepo = () => ({ error: 'no daemon' });
    await act(async () => { link.click(); await Promise.resolve(); });
    await settle();
    expect(alerts).toEqual(['no daemon']);
    expect(redraw).toHaveBeenCalledTimes(1);
  });

  test('the buttons of the folders and of the program call the tab\'s actions', async () => {
    const index = vi.spyOn(StateModule, 'knIndex').mockImplementation(() => Promise.resolve());
    const indexAll = vi.spyOn(StateModule, 'knIndexAll').mockImplementation(() => Promise.resolve());
    const ignore = vi.spyOn(StateModule, 'knEditIgnore').mockImplementation(() => Promise.resolve());
    const del = vi.spyOn(StateModule, 'knConfirmDelete').mockImplementation(() => undefined);
    const pick = vi.spyOn(StateModule, 'knPickBinary').mockImplementation(() => Promise.resolve());
    const redraw = vi.spyOn(StateModule.knTabHooks, 'render').mockImplementation(() => undefined);
    const body = document.createElement('div');
    body.id = 'ws-body';
    body.className = 'ws-body kn-body';
    h.viewer.appendChild(body);
    const view = await draw(full({ binary: { found: { path: '/opt/cbm', version: '1', source: 'settings', ok: true } } }));
    const api = view.container.querySelector('[data-kn-folder="/work/api"]') as HTMLElement;
    fireEvent.click(api.querySelector('[data-kn-act="index-folder"]') as HTMLElement);
    expect(index).toHaveBeenCalledWith(P, '/work/api', expect.anything());
    fireEvent.click(api.querySelector('[data-kn-act="ignore"]') as HTMLElement);
    expect(ignore).toHaveBeenCalledWith(P, '/work/api');
    fireEvent.click(api.querySelector('[data-kn-act="delete"]') as HTMLElement);
    expect(del).toHaveBeenCalledWith(P, '/work/api', expect.anything());
    fireEvent.click(view.container.querySelector('[data-kn-act="index-all"]') as HTMLElement);
    expect(indexAll).toHaveBeenCalledTimes(1);
    fireEvent.click(view.container.querySelector('[data-kn-act="pick-binary"]') as HTMLElement);
    expect(pick).toHaveBeenCalledWith(P);
    await act(async () => { fireEvent.click(view.container.querySelector('[data-kn-act="clear-binary"]') as HTMLElement); await Promise.resolve(); });
    await act(async () => { fireEvent.click(view.container.querySelector('[data-kn-act="restart"]') as HTMLElement); await Promise.resolve(); });
    await settle();
    expect(h.calls.find(c => c[0] === 'setKnowledgeGlobal')?.[1]).toEqual([{ binaryPath: '' }]);
    expect(h.calls.some(c => c[0] === 'knowledgeRestart')).toBe(true);
    expect(redraw).toHaveBeenCalledTimes(2);
  });
});
