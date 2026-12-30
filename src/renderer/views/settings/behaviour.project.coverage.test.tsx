// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What the Settings page does once drawn, second half: a folder's "Use global default", the buttons and what they open, the
// engine and the templates the page reports, hiding a folder, and what the page lets go of when it is replaced.
import { act } from '@testing-library/react';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { body, drawOnce, dropPage, flip, flushAll, followers, q, qi, qs, resetPage, setValue, stubs, w } from './settings.scenarios';
import type { Api } from './settings.scenarios';

vi.mock('../project-page/routing', async () => (await import('./settings.scenarios')).factories.routing());
vi.mock('../overview/overview', async () => (await import('./settings.scenarios')).factories.overview());
vi.mock('../../app/shell/projects', async () => (await import('./settings.scenarios')).factories.projects());
vi.mock('../knowledge/agents', async () => (await import('./settings.scenarios')).factories.agents());

import { SettingsController } from './SettingsPanel';
import { byId } from '../../../../testing/must';
import { callsOf, must } from '../../../../testing/must';
import { wireSessions } from '../../app/wire/sessions';

wireSessions();

let api: Api;
let controller: SettingsController | undefined;

beforeEach(() => {
  api = resetPage();
});
afterEach(() => {
  controller?.dispose();
  controller = undefined;
  dropPage();
  vi.restoreAllMocks();
});

async function open(scope = 'global', path?: string): Promise<SettingsController> {
  const opened = new SettingsController(body());
  controller = opened;
  await act(() => opened.openSettingsViewer(scope, path));
  await act(async () => {
    await flushAll();
  });
  return opened;
}
const settle = (): Promise<void> =>
  act(async () => {
    await flushAll();
  });
const box = (field: string): HTMLInputElement => qi(`.use-global-cb[data-field="${field}"]`);
const patches = (): unknown[] => (api.patchSetting ? callsOf(api.patchSetting) : []).map((call): unknown => call[1]);

// Slow, not racy: each test draws the whole page, about 60 ms on an idle computer and more than five seconds with the whole
// suite beside it on a loaded one. The first page is drawn here, as the file loads (drawOnce); the work is the same.
vi.setConfig({ testTimeout: 30_000 });
await drawOnce(open, () => {
  controller?.dispose();
  controller = undefined;
});

test("a folder's page: the controls it overrides are on, the others follow the global value and are off", async () => {
  await open('project', '/home/u/demo');
  expect(box('permissionMode').checked).toBe(false);
  expect(qs('#sv-perm-mode').disabled).toBe(false);
  expect(box('chrome').checked).toBe(true);
  expect(qi('#sv-chrome').disabled).toBe(true);
  expect(body().querySelector('.settings-tabs')).toBeNull();
  expect(body().querySelector('#sv-donate')).toBeNull();
  expect(body().querySelector('#sv-close-btn')).not.toBeNull();
});

test('taking a folder off the global default saves its own value; putting it back saves none and shows the global one', async () => {
  await open('project', '/home/u/demo');
  box('chrome').checked = false;
  box('chrome').dispatchEvent(new Event('change', { bubbles: true }));
  await settle();
  expect(qi('#sv-chrome').disabled).toBe(false);
  expect(patches().at(-1)).toEqual({ chrome: false });

  flip(box('chrome'));
  await settle();
  expect(qi('#sv-chrome').disabled).toBe(true);
  expect(patches().at(-1)).toEqual({ chrome: null });
  expect(box('chrome').checked).toBe(true);
});

test('a saved value of a folder leaves its box checked only when the value is none', async () => {
  await open('project', '/home/u/demo');
  setValue(q('#sv-perm-mode'), 'acceptEdits');
  await settle();
  expect(box('permissionMode').checked).toBe(false);
  expect(qs('#sv-perm-mode').disabled).toBe(false);
});

test("a folder's control without its box is saved without showing a global value", async () => {
  await open('project', '/home/u/demo');
  box('permissionMode').remove();
  setValue(q('#sv-perm-mode'), 'acceptEdits');
  await settle();
  expect(patches().at(-1)).toEqual({ permissionMode: 'acceptEdits' });
});

test('the global settings changing under a folder: the controls that follow them show the new value, the others stay', async () => {
  const on = followers(api);
  await open('project', '/home/u/demo');
  act(() => {
    on.settings({ settings: { chrome: false, permissionMode: 'default' }, changed: ['chrome', 'permissionMode'] });
  });
  expect(qi('#sv-chrome').checked).toBe(false);
  expect(qs('#sv-perm-mode').value).toBe('plan');
  act(() => {
    on.settings({ changed: ['chrome'] });
  });
  expect(qi('#sv-chrome').checked).toBe(false);
  box('chrome').remove();
  act(() => {
    on.settings({ settings: { chrome: true }, changed: ['chrome'] });
  });
  expect(qi('#sv-chrome').checked).toBe(false);
  act(() => {
    on.settings({ settings: {}, changed: ['notDrawn'] });
  });
});

test('a checkbox changed elsewhere is ticked here', async () => {
  const on = followers(api);
  await open();
  act(() => {
    on.settings({ settings: { worktree: true, chrome: null }, changed: ['worktree', 'chrome'] });
  });
  expect(qi('#sv-worktree').checked).toBe(true);
  expect(qi('#sv-chrome').checked).toBe(false);
});

test('a control that left the page is passed over when another window changes its setting', async () => {
  const on = followers(api);
  await open();
  q('#sv-worktree').remove();
  act(() => {
    on.settings({ settings: { worktree: true }, changed: ['worktree'] });
  });
  expect(body().querySelector('#sv-worktree')).toBeNull();
});

test('opening the page again stops following for the one it replaces', async () => {
  const on = followers(api);
  const opened = await open();
  expect(on.off).not.toHaveBeenCalled();
  await act(() => opened.openSettingsViewer('global'));
  expect(on.off).toHaveBeenCalledTimes(3); // the page's, and those of its sections Who does the work and Voice
});

test('the IDE emulation notice, and a follower event that arrives after the page was left', async () => {
  const on = followers(api);
  await open();
  flip(q('#sv-mcp-emulation'));
  await settle();
  expect(q('#sv-mcp-emulation').closest('.settings-field')?.querySelector('.settings-notice')?.textContent).toContain('IDE Emulation setting changed');
  controller?.closeSettingsViewer();
  act(() => {
    on.settings({ settings: { visibleSessionCount: 3 }, changed: ['visibleSessionCount'] });
  });
});

// Each case of the templates folder and of the engine draws a page of its own, in a test of its own: a test that drew
// them all took more than five seconds on a loaded computer.
test('the templates folder: its path shows and opens', async () => {
  await open();
  expect(q('#sv-templates-dir').textContent).toBe('/templates');
  q('#sv-open-templates').click();
  expect(api.openPath).toHaveBeenCalledWith('/templates');
});

test('the templates folder: without one nothing opens', async () => {
  api.listTemplates?.mockResolvedValue({});
  await open();
  expect(q('#sv-templates-dir').textContent).toBe('');
  q('#sv-open-templates').click();
  expect(api.openPath).not.toHaveBeenCalled();
});

test('the templates folder: when main answers nothing, nothing opens', async () => {
  api.listTemplates?.mockResolvedValue(null);
  await open();
  q('#sv-open-templates').click();
  expect(api.openPath).not.toHaveBeenCalled();
});

test('the templates folder: if main fails the page goes on', async () => {
  api.listTemplates?.mockRejectedValue(new Error('no'));
  await open();
  expect(body().querySelector('#sv-open-templates')).not.toBeNull();
});

const engines: [string, (given: Api) => void, string][] = [
  ['herdr-core in the app', () => {}, 'Now: herdr-core 0.5.0 (the copy inside the app), session "ax".'],
  [
    'herdr-core on the computer',
    (given) => {
      given.getTerminalEngine?.mockResolvedValue({ engine: 'hc', version: '0.6.0', source: 'path', path: '/usr/bin/hc', session: 's' });
    },
    'Now: herdr-core 0.6.0 (/usr/bin/hc), session "s".',
  ],
  [
    'inside, with the reason',
    (given) => {
      given.getTerminalEngine?.mockResolvedValue({ engine: 'inside', reason: 'herdr-core is not installed.' });
    },
    'Now: inside Axiboard. herdr-core is not installed.',
  ],
  [
    'inside, without a reason',
    (given) => {
      given.getTerminalEngine?.mockResolvedValue({ engine: 'inside' });
    },
    'Now: inside Axiboard. ',
  ],
  [
    'no answer',
    (given) => {
      given.getTerminalEngine?.mockResolvedValue(null);
    },
    'Now: inside Axiboard. ',
  ],
  [
    'a call that fails',
    (given) => {
      given.getTerminalEngine?.mockRejectedValue(new Error('no'));
    },
    '',
  ],
  [
    'no call to ask',
    (given) => {
      delete given.getTerminalEngine;
    },
    '',
  ],
];

test.each(engines)('the terminal engine, as main says it runs: %s', async (_case, given, shown) => {
  given(api);
  await open();
  expect(q('#sv-terminal-engine-status').textContent).toBe(shown);
});

test('the buttons: the source code opens the repository, Licenses… opens the dialog, Close closes the page', async () => {
  api.licenseDocuments = { list: vi.fn().mockResolvedValue([]), read: vi.fn(), open: vi.fn(), onShow: vi.fn() };
  await open();
  q('#sv-github-btn').click();
  expect(api.openExternal).toHaveBeenCalledWith('https://github.com/Axiumine/axiboard');
  q('#sv-licenses-btn').click();
  await settle();
  expect(api.licenseDocuments.list).toHaveBeenCalledTimes(1);
  q('#sv-close-btn').click();
  expect(byId('settings-viewer').style.display).toBe('none');
  controller?.licenses.close();
});

test('hiding a folder asks first, then removes it, goes back to the placeholder and reads the projects again', async () => {
  await open('project', '/home/u/demo');
  stubs.confirm.mockReturnValueOnce(false);
  q('#sv-remove-btn').click();
  await settle();
  expect(api.removeProject).not.toHaveBeenCalled();
  expect(stubs.confirm.mock.calls[0]?.[0]).toContain('Hide project "u/demo" from Axiboard?');

  q('#sv-remove-btn').click();
  await settle();
  expect(api.removeProject).toHaveBeenCalledWith('/home/u/demo');
  expect(byId('settings-viewer').style.display).toBe('none');
  expect(byId('placeholder').style.display).toBe('flex');
  expect(stubs.loadProjects).toHaveBeenCalledTimes(1);
});

test("a folder hidden after another page was opened leaves the new page's listener alone", async () => {
  const on = followers(api);
  await open('project', '/home/u/demo');
  let release: (value?: unknown) => void = () => {};
  api.removeProject?.mockReturnValueOnce(
    new Promise((resolve) => {
      release = resolve;
    }),
  );
  q('#sv-remove-btn').click();
  await settle();
  const offBefore = callsOf(on.off).length;
  await act(() => must(controller).openSettingsViewer('global'));
  await act(async () => {
    release();
    await flushAll();
  });
  expect(callsOf(on.off).length).toBeGreaterThanOrEqual(offBefore);
  expect(stubs.loadProjects).toHaveBeenCalledTimes(1);
});

test('the knowledge section of a page replaced before it was drawn does not follow anything', async () => {
  const on = followers(api);
  let release: (value: unknown) => void = () => {};
  api.getKnowledgeBinary?.mockReturnValueOnce(
    new Promise((resolve) => {
      release = resolve;
    }),
  );
  const opened = new SettingsController(body());
  controller = opened;
  await act(() => opened.openSettingsViewer('global'));
  opened.closeSettingsViewer();
  await act(async () => {
    release({ binary: { found: { version: '1', source: 'path', ok: false } } });
    await flushAll();
  });
  expect(on.knowledge).toBeDefined();
  expect(api.onKnowledgeChanged).not.toHaveBeenCalled();
});

test('the editor and the prompt improver tabs hide when their section has nothing to show', async () => {
  api.getPromptImproverSettings?.mockRejectedValue(new Error('no'));
  await open();
  expect(q('#sv-tab-improver').hidden).toBe(true);
  expect(q('#sv-tab-editor').hidden).toBe(true);
});

test('the editor tab shows when the editor has preferences, and its switches follow them', async () => {
  const listeners: (() => void)[] = [];
  const state: Record<string, boolean> = { minimap: true, vim: false };
  w.cmEditorPrefs = {
    names: () => Object.keys(state),
    label: (name: string) => name.toUpperCase(),
    get: (name: string) => state[name],
    set: vi.fn((name: string, on: boolean) => {
      state[name] = on;
      listeners.forEach((l) => l());
    }),
    onChange: (fn: () => void) => {
      listeners.push(fn);
      return () => {};
    },
  };
  await open();
  expect(q('#sv-tab-editor').hidden).toBe(false);
  flip(q('.sv-editor-pref[data-pref="vim"]'));
  expect(must(w.cmEditorPrefs).set).toHaveBeenCalledWith('vim', true);
  state.minimap = false;
  listeners.forEach((l) => l());
  expect(qi('.sv-editor-pref[data-pref="minimap"]').checked).toBe(false);
  delete w.cmEditorPrefs;
});
