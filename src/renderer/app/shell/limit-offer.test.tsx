// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The offer to continue in another CLI when a limit is reached: which limits count, for which session, with which
// switch, and what a click opens. The stores and the session map are the real ones.
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import type { Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { claudeLimitReached, codexLimitReached, LimitOffer, limitsReached, offerContinuationWith } from './limit-offer';
import { setProjectWindowInfo, setSessionWindowInfo } from './window-mode';
import { sessionMap } from './state';
import { sessionInFront } from '../../state/claude-accounts';
import { must } from '../../../../testing/must';
import { partly } from '../../../../testing/stand-in';

const open = vi.fn();
const clis = [
  { id: 'claude', label: 'Claude Code', enabled: true },
  { id: 'opencode', label: 'OpenCode', enabled: false },
  { id: 'codex', label: 'Codex', enabled: true },
];
const api = {
  getSetting: vi.fn(),
  getHarnesses: vi.fn(),
  onGlobalSettingsChanged: vi.fn(),
  onHarnessesChanged: vi.fn(),
  getContinueAt: vi.fn(),
  onUnattendedChanged: vi.fn(),
};
let settingsChanged: (event: { settings: Record<string, unknown> }) => void = () => {};
let harnessesChanged = (): void => {};
let host: HTMLElement;
let root: Root;

const settle = () => act(() => new Promise<void>((resolve) => setTimeout(resolve)));
const button = (): HTMLButtonElement | null => host.querySelector('.limit-offer-btn');
async function change(what: () => void): Promise<void> {
  act(what);
  await settle();
}
const front = (id: string | null) =>
  change(() => {
    sessionInFront.set(id);
  });
const reached = (claude: boolean, codex = false) =>
  change(() => {
    limitsReached.set({ claude, codex });
  });

beforeEach(async () => {
  Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });
  vi.clearAllMocks();
  api.getSetting.mockResolvedValue(null);
  api.getContinueAt.mockResolvedValue({ resetsAt: null, waitId: null });
  api.onUnattendedChanged.mockReturnValue(() => {});
  api.getHarnesses.mockResolvedValue(clis);
  api.onGlobalSettingsChanged.mockImplementation((callback: typeof settingsChanged) => {
    settingsChanged = callback;
    return () => {};
  });
  api.onHarnessesChanged.mockImplementation((callback: () => void) => {
    harnessesChanged = callback;
    return () => {};
  });
  window.api = partly<typeof window.api>(api);
  sessionMap().set('old', { sessionId: 'old' });
  sessionMap().set('cx', { sessionId: 'cx', runtime: 'codex' });
  sessionMap().set('oc', { sessionId: 'oc', runtime: 'opencode' });
  sessionMap().set('sh', { sessionId: 'sh', type: 'terminal' });
  offerContinuationWith(open);
  host = document.createElement('div');
  document.body.append(host);
  root = createRoot(host);
  act(() => {
    root.render(<LimitOffer />);
  });
  await front('old');
});

afterEach(() => {
  act(() => {
    root.unmount();
  });
  host.remove();
  sessionMap().clear();
  setProjectWindowInfo(null);
  setSessionWindowInfo(null);
  act(() => {
    sessionInFront.set(null);
    limitsReached.set({ claude: false, codex: false });
  });
  Reflect.deleteProperty(globalThis, 'IS_REACT_ACT_ENVIRONMENT');
});

describe('the limits that count', () => {
  const row = (percent: number, more: object = {}) => ({ percent, ...more });

  test.each([
    ['the 5-hour window full', [row(100, { kind: 'session' })], true],
    ['the weekly window over', [row(104, { kind: 'weekly_all' })], true],
    ['both short of full', [row(99, { kind: 'session' }), row(80, { kind: 'weekly_all' })], false],
    ["only a model's window full", [row(100, { kind: 'weekly_scoped', model: 'Big' })], false],
    ['nothing read', [], false],
  ])('Claude, %s', (_case, rows, expected) => {
    expect(claudeLimitReached(rows)).toBe(expected);
  });

  test.each([
    ['says it itself', true, [], true],
    ['has a window of the account full', false, [row(100, { kind: 'codex', model: undefined })], true],
    ["has only a model's window full", false, [row(100, { kind: 'codex', model: 'Small' })], false],
    ['was not read', undefined, [], false],
  ])('Codex, which %s', (_case, limit, rows, expected) => {
    expect(codexLimitReached(limit, rows)).toBe(expected);
  });
});

describe('the button in the status bar', () => {
  test('nothing is read while there is quota', () => {
    expect(button()).toBeNull();
    expect(api.getSetting).not.toHaveBeenCalled();
    expect(api.getHarnesses).not.toHaveBeenCalled();
  });

  test('a full quota offers the first other CLI switched on, and goes when the quota is back', async () => {
    await reached(true);
    expect(must(button()).textContent).toBe('Claude limit reached. Continue in another CLI');
    act(() => {
      must(button()).click();
    });
    expect(open).toHaveBeenCalledWith('old', 'codex');
    await reached(false);
    expect(button()).toBeNull();
  });

  test("it follows the session in front: its CLI's limit only, never a terminal, OpenCode or an unknown one", async () => {
    await reached(false, true);
    expect(button()).toBeNull();
    await front('cx');
    expect(must(button()).textContent).toBe('Codex limit reached. Continue in another CLI');
    act(() => {
      must(button()).click();
    });
    expect(open).toHaveBeenCalledWith('cx', 'claude');
    await reached(true, true);
    for (const id of ['oc', 'sh', 'gone', null]) {
      await front(id);
      expect(button()).toBeNull();
    }
  });

  test('with one CLI switched on there is no button, until another is switched on', async () => {
    api.getHarnesses.mockResolvedValue(clis.slice(0, 2));
    await reached(true);
    expect(button()).toBeNull();
    api.getHarnesses.mockResolvedValue(clis);
    await change(() => {
      harnessesChanged();
    });
    expect(button()).not.toBeNull();
    api.getHarnesses.mockRejectedValue(new Error('closed'));
    await change(() => {
      harnessesChanged();
    });
    expect(button()).toBeNull();
  });

  test('switched off it shows nothing and asks for no CLI; the switch is followed', async () => {
    api.getSetting.mockResolvedValue({ offerOtherCli: false });
    await reached(true);
    expect(button()).toBeNull();
    expect(api.getHarnesses).not.toHaveBeenCalled();
    await change(() => {
      settingsChanged({ settings: {} });
    });
    expect(button()).not.toBeNull();
    await change(() => {
      settingsChanged({ settings: { offerOtherCli: false } });
    });
    expect(button()).toBeNull();
  });

  test('a setting that cannot be read leaves it off', async () => {
    api.getSetting.mockRejectedValue(new Error('closed'));
    await reached(true);
    expect(button()).toBeNull();
  });

  test.each([
    ["a project's window", () => setProjectWindowInfo({})],
    ["a session's window", () => setSessionWindowInfo({ sessionId: 'old' })],
  ])('%s has none', async (_case, mark) => {
    mark();
    await reached(true);
    expect(button()).toBeNull();
    expect(api.getSetting).not.toHaveBeenCalled();
  });
});
