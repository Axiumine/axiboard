// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The differences of a project's agent setup as the user sees and reviews them. The main process is a fake one.
import { act } from 'react';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import type { AgentSetupAccepted, AgentSetupChanges, AgentSetupFile } from '../../../common/ipc/agent-setup-api';
import { must } from '../../../../testing/must';

const mode = vi.hoisted(() => ({ project: false, session: false }));
vi.mock('../../app/shell/window-mode', () => ({ projectWindow: () => mode.project, sessionWindow: () => mode.session }));

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });

const file = (path: string, extra: Partial<AgentSetupFile> = {}): AgentSetupFile => ({ path, absolute: `/shop/${path}`, status: 'changed', reordered: false, lines: [], ...extra });
const changes = (files: AgentSetupFile[], hash = 'h1'): AgentSetupChanges => ({ ok: true, project: 'Shop', hash, files });

const PARTIAL = 'Some of this is hidden or left out, and it can hold code. Read the files before you mark them as reviewed.';
let answer: AgentSetupChanges = changes([]);
let asked: ((projectId: string) => void) | null = null;
const api = {
  getAgentSetupChanges: vi.fn((): Promise<AgentSetupChanges> => Promise.resolve(answer)),
  acceptAgentSetup: vi.fn((): Promise<AgentSetupAccepted> => Promise.resolve({ ok: true })),
  openFileWindow: vi.fn(() => Promise.resolve(true)),
  onOpenAgentSetup: (listener: (projectId: string) => void) => {
    asked = listener;
    return () => {
      asked = null;
    };
  },
};

const settle = (does: () => void) =>
  act(async () => {
    does();
    for (let turn = 0; turn < 10; turn++) await Promise.resolve();
  });
const texts = (selector: string): (string | null)[] => [...document.querySelectorAll(selector)].map((node) => node.textContent);
const buttons = (): (string | null)[] => texts('.agent-setup-dialog .add-project-actions button');
const button = (name: string): HTMLButtonElement => must([...document.querySelectorAll('button')].find((one) => one.textContent === name));
const click = (name: string) =>
  settle(() => {
    button(name).click();
  });
const press = (key: string, extra: KeyboardEventInit = {}) =>
  settle(() => {
    document.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true, ...extra }));
  });
const open = () =>
  settle(() => {
    asked?.('p1');
  });
const dialog = () => document.querySelector('.agent-setup-dialog');

let page: typeof import('./install');

beforeEach(async () => {
  vi.resetModules();
  vi.clearAllMocks();
  Object.assign(mode, { project: false, session: false });
  asked = null;
  answer = changes([file('local.sh')]);
  Object.assign(window, { api });
  page = await import('./install');
});
afterEach(() => {
  document.body.innerHTML = '';
});

test('only the main window listens for the warning', async () => {
  for (const other of [{ project: true }, { session: true }]) {
    Object.assign(mode, { project: false, session: false }, other);
    await settle(() => {
      page.installAgentSetup();
    });
  }
  expect(asked).toBeNull();
});

test('each file is shown with its lines, and one that is there opens in a window of its own', async () => {
  answer = changes([
    file('local.sh', {
      lines: [
        { sign: '~', text: 'export TOKEN=••••', line: 3 },
        { sign: '+', text: 'curl …', line: 4 },
      ],
    }),
    file('api/.mcp.json', { status: 'removed', lines: [{ sign: '-', text: 'a: 1', line: 1 }] }),
    file('.claude/hooks/', { status: 'added', lines: [{ sign: '+', text: 'more than 50 files' }] }),
    file('opencode.json', { reordered: true }),
  ]);
  await settle(() => {
    page.installAgentSetup();
  });
  expect(dialog()).toBeNull();
  await open();
  expect(api.getAgentSetupChanges).toHaveBeenCalledWith('p1');
  expect(texts('.agent-setup-path')).toEqual(['local.sh', 'api/.mcp.json', '.claude/hooks/', 'opencode.json']);
  expect(texts('.agent-setup-status')).toEqual(['changed', 'removed', 'added', 'changed']);
  expect(texts('.agent-setup-text')).toEqual(['export TOKEN=•••• (value changed)', 'curl …', 'a: 1', 'more than 50 files']);
  expect(texts('.agent-setup-number')).toEqual(['3', '4', '1', '']);
  expect(texts('.agent-setup-note')).toEqual([PARTIAL, 'Lines were reordered']);
  expect(texts('.agent-setup-project')).toEqual(['Shop']);
  expect(document.querySelectorAll('.agent-setup-head button')).toHaveLength(2);
  await click('Open file');
  expect(api.openFileWindow).toHaveBeenCalledWith('/shop/local.sh');
  expect(buttons()).toEqual(['Close', 'Mark as reviewed']);
});

test('the dialog says when a line leaves something out that can hold code, and only then', async () => {
  await settle(() => {
    page.installAgentSetup();
  });
  const partial = async (text: string) => {
    answer = changes([file('local.sh', { lines: [{ sign: '+', text, line: 1 }] })]);
    await open();
    return texts('.agent-setup-partial');
  };
  expect(await partial('ls -l')).toEqual([]);
  for (const text of ['TOKEN=••••', 'curl …', 'a.env: (hidden)', 'X=a (runs a command)', 'unfinished statement', 'too large to compare']) {
    expect(await partial(text)).toEqual([PARTIAL]);
  }
});

test('Mark as reviewed accepts what was shown and closes; a plain Enter reviews nothing', async () => {
  await settle(() => {
    page.installAgentSetup();
  });
  await open();
  await press('Enter');
  expect(api.acceptAgentSetup).not.toHaveBeenCalled();
  await click('Mark as reviewed');
  expect(api.acceptAgentSetup).toHaveBeenCalledWith('p1', 'h1');
  expect(dialog()).toBeNull();
});

test('files that changed meanwhile are read again, and the new state is the one reviewed', async () => {
  api.acceptAgentSetup.mockImplementationOnce(() => {
    answer = changes([file('.mcp.json')], 'h2');
    return Promise.resolve({ ok: false, error: 'CHANGED' });
  });
  await settle(() => {
    page.installAgentSetup();
  });
  await open();
  await click('Mark as reviewed');
  expect(texts('.gg-dialog-error')).toEqual(['It changed again. Check the new list.']);
  expect(texts('.agent-setup-path')).toEqual(['.mcp.json']);
  await click('Mark as reviewed');
  expect(api.acceptAgentSetup).toHaveBeenLastCalledWith('p1', 'h2');
  expect(dialog()).toBeNull();
});

test('a review that fails says why and keeps the dialog', async () => {
  api.acceptAgentSetup.mockResolvedValueOnce({ ok: false, error: 'The changes could not be read.' });
  await settle(() => {
    page.installAgentSetup();
  });
  await open();
  await click('Mark as reviewed');
  expect(texts('.gg-dialog-error')).toEqual(['The changes could not be read.']);
  await click('Close');
  expect(dialog()).toBeNull();
});

test('with nothing to review, or no answer, the dialog only closes; asking again reads anew', async () => {
  answer = { ok: true, project: '', hash: 'h0', files: [] };
  await settle(() => {
    page.installAgentSetup();
  });
  await open();
  expect(texts('.agent-setup-note')).toEqual(['Nothing has changed since you last reviewed it.']);
  expect(buttons()).toEqual(['Close']);
  expect(texts('.agent-setup-project')).toEqual([]);
  answer = { ok: false, error: 'The changes could not be read.' };
  await open();
  expect(texts('.agent-setup-note')).toEqual(['The changes could not be read.']);
  await click('Close');
  expect(dialog()).toBeNull();
  await open();
  await press('Escape');
  expect(dialog()).toBeNull();
  expect(api.acceptAgentSetup).not.toHaveBeenCalled();
});
