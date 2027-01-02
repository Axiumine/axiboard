// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The "new session" popover of a folder (new-session-popover.tsx) beyond its golden: a row for each Claude account,
// a new account, the CLIs main reports, the position under the button, and the ways it closes.
import { act, cleanup, fireEvent, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { must } from '../../../../testing/page-doubles/cov12-dom';

const { launchNewSession, showNewSessionDialog, launchTerminalSession, resolveDefaultSessionOptions, openNewAccountDialog } = vi.hoisted(() => ({
  launchNewSession: vi.fn<(...args: unknown[]) => void>(),
  showNewSessionDialog: vi.fn<(...args: unknown[]) => Promise<void>>(),
  launchTerminalSession: vi.fn<(...args: unknown[]) => Promise<void>>(),
  resolveDefaultSessionOptions: vi.fn<(...args: unknown[]) => Promise<Record<string, unknown>>>(),
  openNewAccountDialog: vi.fn<(onStart: (id: string) => void) => void>(),
}));
vi.mock('../../app/shell/open-session', () => ({ launchNewSession }));
vi.mock('./dialogs', () => ({ showNewSessionDialog }));
vi.mock('./session-launch', () => ({ launchTerminalSession, resolveDefaultSessionOptions }));
vi.mock('../claude-account/ClaudeDirPicker', () => ({ openNewAccountDialog }));
vi.mock('../sidebar/reveal', () => ({ withReveal: (_name: string, fn: unknown) => fn }));

import { claudeAccounts } from '../../state/claude-accounts';
import { otherClis } from '../../state/other-clis';
import { closeNewSessionPopover, showNewSessionPopover } from './new-session-popover';
import { partly } from '../../../../testing/stand-in';

const PROJECT = { projectPath: '/work/demo', projectId: 'p1' };
const ACCOUNTS = [
  { id: 'default', dir: '/home/me/.claude', label: '~/.claude', signedIn: true },
  { id: '/home/me/.claude-work', dir: '/home/me/.claude-work', label: '~/.claude-work', signedIn: true },
];
let getHarnesses: ReturnType<typeof vi.fn>;
const getEffectiveSettings = vi.fn<(path: string) => Promise<Record<string, unknown>>>();
const getSetting = vi.fn<(key: string) => Promise<unknown>>();
let anchor: HTMLButtonElement;

const popover = () => document.querySelector('.new-session-popover');
const labels = () => Array.from(document.querySelectorAll('.new-session-popover .popover-option')).map((el) => el.textContent.replace(/\s+/g, ' ').trim());
const flush = () =>
  act(async () => {
    await Promise.resolve();
    await Promise.resolve();
  });

beforeEach(() => {
  getHarnesses = vi.fn().mockResolvedValue([{ id: 'claude', label: 'Claude', enabled: true }]);
  Reflect.set(window, 'api', { getHarnesses, getEffectiveSettings, getSetting });
  getEffectiveSettings.mockReset().mockResolvedValue({});
  getSetting.mockReset().mockResolvedValue(null);
  resolveDefaultSessionOptions.mockReset().mockResolvedValue({ model: 'm' });
  for (const fn of [launchNewSession, showNewSessionDialog, launchTerminalSession, openNewAccountDialog]) fn.mockReset();
  claudeAccounts.set([]);
  anchor = document.createElement('button');
  document.body.append(anchor);
  anchor.getBoundingClientRect = () => partly<DOMRect>({ top: 100, bottom: 120, left: 40, right: 80, width: 40, height: 20 });
});
afterEach(async () => {
  // Taking the open popover down: a click outside it, once its listener is on.
  vi.useRealTimers();
  await new Promise((resolve) => {
    setTimeout(resolve, 1);
  });
  document.body.dispatchEvent(new MouseEvent('mousedown', { bubbles: true }));
  cleanup();
  claudeAccounts.set([]);
  document.body.replaceChildren();
  Reflect.deleteProperty(window, 'api');
});

describe('the rows', () => {
  test('with one account: the CLI, its configure row and a terminal; nothing about accounts', async () => {
    showNewSessionPopover(PROJECT, anchor);
    await flush();
    expect(labels()).toEqual(['Claude', 'Claude (Configure...)', 'Terminal']);
  });

  test('with several Claude accounts: a row for each and one for a new account', async () => {
    claudeAccounts.set(ACCOUNTS);
    showNewSessionPopover(PROJECT, anchor);
    await flush();
    expect(labels()).toEqual(['Claude', 'Claude ~/.claude', 'Claude ~/.claude-work', 'Claude, new account…', 'Claude (Configure...)', 'Terminal']);
  });

  test('a row of an account starts the session with it; the popover closes', async () => {
    claudeAccounts.set(ACCOUNTS);
    showNewSessionPopover(PROJECT, anchor);
    fireEvent.click(must(screen.getByText('~/.claude-work').closest('button')));
    expect(popover()).toBeNull();
    await waitFor(() => expect(launchNewSession).toHaveBeenCalledOnce());
    expect(launchNewSession).toHaveBeenCalledWith(PROJECT, { model: 'm', runtime: 'claude', claudeConfigDir: '/home/me/.claude-work' });
  });

  test("the plain row starts the CLI with the folder's defaults, and no account", async () => {
    showNewSessionPopover(PROJECT, anchor);
    fireEvent.click(screen.getByRole('button', { name: 'Claude' }));
    await waitFor(() => expect(launchNewSession).toHaveBeenCalledWith(PROJECT, { model: 'm', runtime: 'claude' }));
    expect(resolveDefaultSessionOptions).toHaveBeenCalledWith(PROJECT);
  });

  test('"new account…" asks for a folder, and starts the session with the one that was added', async () => {
    claudeAccounts.set(ACCOUNTS);
    showNewSessionPopover(PROJECT, anchor);
    fireEvent.click(screen.getByRole('button', { name: /new account/ }));
    expect(popover()).toBeNull();
    expect(openNewAccountDialog).toHaveBeenCalledOnce();
    must(openNewAccountDialog.mock.calls[0])[0]('/home/me/.claude-new');
    await waitFor(() => expect(launchNewSession).toHaveBeenCalledWith(PROJECT, { model: 'm', runtime: 'claude', claudeConfigDir: '/home/me/.claude-new' }));
  });

  test('Configure opens the dialog of the CLI; Terminal starts a terminal in the folder', () => {
    showNewSessionPopover(PROJECT, anchor);
    fireEvent.click(screen.getByRole('button', { name: /Configure/ }));
    expect(showNewSessionDialog).toHaveBeenCalledWith(PROJECT, 'claude');
    showNewSessionPopover(PROJECT, anchor);
    fireEvent.click(screen.getByRole('button', { name: 'Terminal' }));
    expect(launchTerminalSession).toHaveBeenCalledWith(PROJECT);
    expect(popover()).toBeNull();
  });
});

describe('the permissions a row starts with', () => {
  beforeEach(() => {
    getHarnesses.mockResolvedValue([
      { id: 'claude', label: 'Claude', enabled: true },
      { id: 'codex', label: 'Codex', enabled: true },
      { id: 'opencode', label: 'OpenCode', enabled: true },
    ]);
  });

  test('are beside each CLI that has them, once read; the rows of the dialog say none', async () => {
    getEffectiveSettings.mockResolvedValue({ permissionMode: 'bypassPermissions', codexSandbox: 'danger-full-access', codexApproval: 'never' });
    showNewSessionPopover(PROJECT, anchor);
    await flush();
    await flush();
    expect(labels()).toEqual(['Claude Bypass', 'Claude (Configure...)', 'Codex Full Access, Never', 'Codex (Configure...)', 'OpenCode', 'OpenCode (Configure...)', 'Terminal']);
    expect(getEffectiveSettings).toHaveBeenCalledExactlyOnceWith('/work/demo');
  });

  test('are said to be of the folder when it has its own, under each account too', async () => {
    claudeAccounts.set(ACCOUNTS);
    getEffectiveSettings.mockResolvedValue({ permissionMode: 'plan' });
    getSetting.mockResolvedValue({ permissionMode: 'plan' });
    showNewSessionPopover(PROJECT, anchor);
    await flush();
    await flush();
    expect(labels().slice(0, 4)).toEqual(['Claude Plan Mode · this folder', 'Claude ~/.claude · Plan Mode · this folder', 'Claude ~/.claude-work · Plan Mode · this folder', 'Claude, new account…']);
    expect(getSetting).toHaveBeenCalledExactlyOnceWith('project:/work/demo');
  });

  test('read after the popover closed do not bring it back; when they cannot be read, the rows say none', async () => {
    showNewSessionPopover(PROJECT, anchor);
    closeNewSessionPopover();
    await flush();
    expect(popover()).toBeNull();
    getEffectiveSettings.mockRejectedValue(new Error('gone'));
    showNewSessionPopover(PROJECT, anchor);
    await flush();
    await flush();
    expect(labels().slice(0, 2)).toEqual(['Claude', 'Claude (Configure...)']);
  });
});

describe('the CLIs the user added', () => {
  afterEach(() => {
    otherClis.set([]);
  });

  test('each has a row before the terminal, which says that Axiboard only starts it, and opens it in the folder by its id and name', () => {
    otherClis.set([{ id: 'mine', name: 'Mine & <b>co</b>', command: 'mine --fast' }]);
    showNewSessionPopover(PROJECT, anchor);
    expect(labels()).toEqual(['Claude', 'Claude (Configure...)', 'Mine & <b>co</b> Start only', 'Terminal']);
    fireEvent.click(screen.getByRole('button', { name: /Start only/ }));
    expect(launchTerminalSession).toHaveBeenCalledWith({ ...PROJECT, otherCli: { id: 'mine', name: 'Mine & <b>co</b>' } });
    expect(popover()).toBeNull();
  });
});

describe('the CLIs main reports', () => {
  test('every switched-on CLI is offered, in the order main gives', async () => {
    getHarnesses.mockResolvedValue([
      { id: 'codex', label: 'Codex', enabled: true },
      { id: 'opencode', label: 'OpenCode', enabled: false },
      { id: 'claude', label: 'Claude', enabled: true },
    ]);
    showNewSessionPopover(PROJECT, anchor);
    await flush();
    expect(labels()).toEqual(['Codex', 'Codex (Configure...)', 'Claude', 'Claude (Configure...)', 'Terminal']);
  });

  test('none switched on, no answer, or an error: Claude alone stays', async () => {
    getHarnesses.mockResolvedValueOnce([{ id: 'codex', label: 'Codex', enabled: false }]);
    showNewSessionPopover(PROJECT, anchor);
    await flush();
    expect(labels()).toEqual(['Claude', 'Claude (Configure...)', 'Terminal']);
    getHarnesses.mockResolvedValueOnce(null);
    showNewSessionPopover(PROJECT, anchor);
    await flush();
    expect(labels()).toHaveLength(3);
    getHarnesses.mockRejectedValueOnce(new Error('offline'));
    showNewSessionPopover(PROJECT, anchor);
    await flush();
    expect(labels()).toHaveLength(3);
  });

  test('an answer that comes after the popover closed or was replaced is dropped', async () => {
    let late: (list: unknown) => void = () => {};
    getHarnesses.mockReturnValueOnce(
      new Promise((resolve) => {
        late = resolve;
      }),
    );
    showNewSessionPopover(PROJECT, anchor);
    fireEvent.click(screen.getByRole('button', { name: 'Terminal' }));
    late([{ id: 'codex', label: 'Codex', enabled: true }]);
    await flush();
    expect(popover()).toBeNull();
    getHarnesses.mockResolvedValueOnce([{ id: 'claude', label: 'Claude', enabled: true }]);
    showNewSessionPopover(PROJECT, anchor);
    showNewSessionPopover(PROJECT, anchor);
    await flush();
    expect(document.querySelectorAll('.new-session-popover')).toHaveLength(1);
  });
});

describe('where it sits and how it closes', () => {
  test("under the button, its left edge on the button's; above it when there is no room below", () => {
    vi.stubGlobal('innerHeight', 800);
    vi.stubGlobal('innerWidth', 1000);
    showNewSessionPopover(PROJECT, anchor);
    expect(must(popover()).getAttribute('style')).toContain('top: 124px');
    expect(must(popover()).getAttribute('style')).toContain('left: 40px');
    document.body.dispatchEvent(new MouseEvent('mousedown', { bubbles: true }));
    anchor.getBoundingClientRect = () => partly<DOMRect>({ top: 780, bottom: 799, left: -30, right: 10, width: 40, height: 19 });
    showNewSessionPopover(PROJECT, anchor);
    expect(must(popover()).getAttribute('style')).toContain('top: 776px');
    expect(must(popover()).getAttribute('style')).toContain('left: 0px');
    vi.unstubAllGlobals();
  });

  test('a document without a window of its own is measured against this window', () => {
    vi.stubGlobal('innerHeight', 800);
    vi.stubGlobal('innerWidth', 1000);
    Object.defineProperty(document, 'defaultView', { configurable: true, get: () => null });
    try {
      showNewSessionPopover(PROJECT, anchor);
      expect(must(popover()).getAttribute('style')).toContain('top: 124px');
    } finally {
      Reflect.deleteProperty(document, 'defaultView');
    }
    vi.unstubAllGlobals();
  });

  test('a click outside closes it, once its listener is on; a click on the button or inside does not', async () => {
    vi.useFakeTimers();
    showNewSessionPopover(PROJECT, anchor);
    await vi.advanceTimersByTimeAsync(0);
    anchor.dispatchEvent(new MouseEvent('mousedown', { bubbles: true }));
    must(popover()).dispatchEvent(new MouseEvent('mousedown', { bubbles: true }));
    expect(popover()).not.toBeNull();
    document.body.dispatchEvent(new MouseEvent('mousedown', { bubbles: true }));
    expect(popover()).toBeNull();
    document.body.dispatchEvent(new MouseEvent('mousedown', { bubbles: true }));
    expect(popover()).toBeNull();
  });
});
