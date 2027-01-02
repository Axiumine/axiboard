// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// “Needs you” in the sidebar: what each card says and what its buttons do.
import { act } from 'react';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { must } from '../../../../testing/must';
import { unchecked } from '../../../../testing/stand-in';
import { mountIsland, unmountIsland } from '../../app/mount';
import { app } from '../../app/shell/state';
import { installNeeds } from './install';
import { NeedCard } from './NeedCard';
import { setNeedsFolded } from './needs-fold';
import { NeedsYou } from './NeedsYou';

const doubles = vi.hoisted(() => ({ openInApp: vi.fn(), runAction: vi.fn(() => Promise.resolve(true)), selectProject: vi.fn(), confirm: vi.fn(() => true), alert: vi.fn(), tree: vi.fn((id: string) => (id === 'p1' ? { id, name: 'Fernwood Shop' } : null)) }));
vi.mock('../../app/shell/open-in-app', () => ({ openInApp: doubles.openInApp }));
vi.mock('../overview/actions', () => ({ runAction: doubles.runAction }));
vi.mock('../project-page/shell-page', () => ({ call: { findTreeProject: doubles.tree } }));
vi.mock('../projects/drawers-render', () => ({ selectProject: doubles.selectProject }));
vi.mock('../../ui/overlay-target', async (original) => ({ ...(await original<object>()), confirmOnTarget: doubles.confirm, alertOnTarget: doubles.alert }));

const ITEM = { projectId: 'p1', session: 'Checkout bug', askedAt: null };
const PERMISSION = { ...ITEM, kind: 'permission', sessionId: 's1', call: { callId: 'c1', tool: 'Bash', text: 'rm -rf build\nnpm run build' } };
const EDIT = { ...ITEM, kind: 'permission', sessionId: 's2', session: 'Docs', call: { callId: 'c2', tool: 'Edit', text: 'a.md' } };
const TERMINAL = { ...ITEM, kind: 'permission', sessionId: 's3', session: 'Rate limit', projectId: null };
const ASKED = { ...ITEM, kind: 'confirmation', sessionId: 's4', confirmation: { id: 'q1', title: 'Add a folder', details: [], client: 'Phone app' } };

let items: unknown[] = [];
const api = {
  readOverviewSource: vi.fn((projectId: string, name: string) => Promise.resolve(projectId === '*' && name === 'waiting' ? { state: 'ready', value: { items }, readAt: 1 } : { state: 'off', text: '' })),
  onOverviewSourceChanged: vi.fn<(changed: (id: string | null, names: string[]) => void) => void>(),
  answerPermission: vi.fn((): Promise<{ ok: true } | { error: string }> => Promise.resolve({ ok: true })),
  answerConfirmation: vi.fn(() => Promise.resolve({ ok: false })),
};

const host = (): HTMLElement => must(document.getElementById('needs-you'));
const byLabel = (label: string): HTMLButtonElement => must(host().querySelector<HTMLButtonElement>(`button[aria-label="${label}"]`));
const mount = async (): Promise<void> => {
  await act(async () => {
    mountIsland(host(), <NeedsYou />, { sync: true });
    await Promise.resolve();
  });
};
/** What waits is now `next`, and the sidebar is told. */
const change = async (next: unknown[]): Promise<void> => {
  items = next;
  const changed = must(api.onOverviewSourceChanged.mock.calls.at(-1))[0];
  await act(async () => {
    changed('p1', ['waiting']);
    await new Promise((resolve) => setTimeout(resolve, 0));
  });
};
const press = async (button: HTMLElement): Promise<void> => {
  await act(async () => {
    button.click();
    await new Promise((resolve) => setTimeout(resolve, 0));
  });
};

beforeEach(() => {
  window.api = unchecked<typeof window.api>(api);
  app.cachedProjectTreeAll = unchecked<typeof app.cachedProjectTreeAll>({
    projects: [
      { id: 'p1', name: 'Fernwood Shop' },
      { id: 'p2', name: 'Quill Notes', status: 'done' },
    ],
  });
  document.body.innerHTML = '<div id="needs-you"></div>';
});

afterEach(() => {
  act(() => {
    unmountIsland(host(), { sync: true });
  });
  vi.clearAllMocks();
  vi.useRealTimers();
});

test('shows nothing while it is being read and while nothing waits: it comes with the first thing and goes with the last', async () => {
  items = [];
  await mount();
  expect(host()).toBeEmptyDOMElement();
  await vi.waitFor(() => expect(api.readOverviewSource).toHaveBeenCalled());
  await change([]);
  expect(host()).toBeEmptyDOMElement();
  await change([PERMISSION]);
  await vi.waitFor(() => expect(host().querySelector('.needs-head')?.textContent).toBe('Needs you 1'));
  await change([]);
  await vi.waitFor(() => expect(host()).toBeEmptyDOMElement());
});

test('when the last one goes with the button the keyboard was on, the keyboard goes to the search field under it', async () => {
  const field = document.body.appendChild(document.createElement('input'));
  field.id = 'search-input';
  items = [PERMISSION];
  await mount();
  await vi.waitFor(() => expect(host().querySelector('.need')).not.toBeNull());
  byLabel('Deny: Checkout bug').focus();
  items = [];
  await press(byLabel('Deny: Checkout bug'));
  await vi.waitFor(() => expect(host()).toBeEmptyDOMElement());
  expect(field).toHaveFocus();
});

test('a keyboard that went elsewhere is left where it is when the last one goes', async () => {
  const other = document.body.appendChild(document.createElement('button'));
  const deny = (): HTMLButtonElement => byLabel('Deny: Checkout bug');
  const goneAfter = async (moves: () => void): Promise<void> => {
    await change([PERMISSION]);
    await vi.waitFor(() => expect(host().querySelector('.need')).not.toBeNull());
    deny().focus();
    moves();
    await change([]);
    await vi.waitFor(() => expect(host()).toBeEmptyDOMElement());
  };
  await mount();
  // With no search field there is nowhere to go.
  await goneAfter(() => undefined);
  expect(document.body).toHaveFocus();
  document.body.appendChild(document.createElement('input')).id = 'search-input';
  await goneAfter(() => {
    deny().blur();
    other.focus();
  });
  expect(other).toHaveFocus();
  await goneAfter(() => {
    other.focus();
    other.blur();
  });
  expect(document.body).toHaveFocus();
});

test('the title folds the list: it keeps the number and says what comes first', async () => {
  items = [PERMISSION, EDIT];
  await mount();
  await vi.waitFor(() => expect(host().querySelectorAll('.need')).toHaveLength(2));
  const title = must(host().querySelector<HTMLElement>('.needs-toggle'));
  expect([title.getAttribute('aria-expanded'), title.title]).toEqual(['true', 'Fold what needs you']);
  await press(title);
  expect(host().querySelectorAll('.need')).toHaveLength(0);
  expect([title.getAttribute('aria-expanded'), title.title, host().querySelector('.needs-count')?.textContent]).toEqual(['false', 'Show what needs you', '2']);
  expect(host().querySelector('.needs-first')?.textContent).not.toBe('');
  await press(title);
  expect(host().querySelectorAll('.need')).toHaveLength(2);
  expect(host().querySelector('.needs-first')).toBeNull();
  setNeedsFolded(false);
});

test('a permission shows its whole command, and Allow waits a moment', async () => {
  items = [PERMISSION, EDIT];
  await mount();
  await vi.waitFor(() => expect(host().querySelectorAll('.need')).toHaveLength(2));
  expect(host().querySelector('.needs-count')?.textContent).toBe('2');
  expect(host().querySelector('.need-command')?.textContent).toBe('rm -rf build\nnpm run build');
  expect(host().textContent).toContain('Fernwood Shop · wants to run');
  expect(host().textContent).toContain('Fernwood Shop · wants to use Edit');
  expect(byLabel('Allow: Checkout bug').disabled).toBe(true);
  expect(byLabel('Allow: Checkout bug').nextElementSibling).toBe(byLabel('Deny: Checkout bug'));
  await press(byLabel('Deny: Checkout bug'));
  expect(api.answerPermission).toHaveBeenCalledWith('s1', 'c1', false);
  await vi.waitFor(() => expect(byLabel('Allow: Checkout bug').disabled).toBe(false));
  api.answerPermission.mockResolvedValueOnce({ error: 'Too late' });
  await press(byLabel('Allow: Checkout bug'));
  expect(api.answerPermission).toHaveBeenLastCalledWith('s1', 'c1', true);
  expect(doubles.alert).toHaveBeenCalledWith('Too late');
});

test('what cannot be answered here opens its terminal', async () => {
  items = [TERMINAL];
  await mount();
  await vi.waitFor(() => expect(host().querySelector('.need--terminal')).not.toBeNull());
  await press(byLabel('Open terminal: Checkout bug'.replace('Checkout bug', 'Rate limit')));
  expect(doubles.openInApp).toHaveBeenCalledWith({ kind: 'session', sessionId: 's3' });
  await press(must(host().querySelector<HTMLElement>('button.need-words')));
  expect(doubles.openInApp).toHaveBeenCalledTimes(2);
});

test("a question of Axiboard's own is answered as in its dialog, and one that is gone says so", async () => {
  items = [ASKED];
  await mount();
  await vi.waitFor(() => expect(host().querySelector('.need')).not.toBeNull());
  expect(host().querySelector('button.need-words')).toBeNull();
  await vi.waitFor(() => expect(byLabel('Allow: Phone app').disabled).toBe(false));
  doubles.confirm.mockReturnValueOnce(false);
  await press(byLabel('Allow: Phone app'));
  expect(api.answerConfirmation).not.toHaveBeenCalled();
  await press(byLabel('Allow: Phone app'));
  expect(api.answerConfirmation).toHaveBeenCalledWith('q1', true);
  expect(doubles.alert).toHaveBeenCalledWith('This question is no longer open.');
});

test('a source that changes is read again', async () => {
  items = [];
  await mount();
  await change([PERMISSION]);
  await vi.waitFor(() => expect(host().querySelector('.need')).not.toBeNull());
});

test('is mounted in the main window, where its element is', async () => {
  items = [PERMISSION];
  act(() => {
    installNeeds();
  });
  await vi.waitFor(() => expect(host().querySelector('.needs')).not.toBeNull());
});

test('before the projects are read, what the sessions ask is told all the same', async () => {
  app.cachedProjectTreeAll = unchecked<typeof app.cachedProjectTreeAll>(undefined);
  items = [TERMINAL];
  await mount();
  await vi.waitFor(() => expect(host().querySelector('.need')).not.toBeNull());
});

test('a yes the question takes is not followed by any alert', async () => {
  items = [ASKED];
  api.answerConfirmation.mockResolvedValueOnce({ ok: true });
  await mount();
  await vi.waitFor(() => expect(byLabel('Allow: Phone app').disabled).toBe(false));
  await press(byLabel('Allow: Phone app'));
  expect(doubles.alert).not.toHaveBeenCalled();
});

test('the window coming back into sight reads again, and the ages are told again as time passes', async () => {
  vi.useFakeTimers();
  items = [PERMISSION];
  await mount();
  await act(async () => {
    await vi.advanceTimersByTimeAsync(10);
  });
  const reads = (): number => api.readOverviewSource.mock.calls.length;
  const state = vi.spyOn(document, 'visibilityState', 'get');
  const before = reads();
  state.mockReturnValue('hidden');
  await act(async () => {
    document.dispatchEvent(new Event('visibilitychange'));
    await vi.advanceTimersByTimeAsync(1);
  });
  expect(reads()).toBe(before);
  state.mockReturnValue('visible');
  await act(async () => {
    document.dispatchEvent(new Event('visibilitychange'));
    await vi.advanceTimersByTimeAsync(120_000);
  });
  expect(reads()).toBeGreaterThan(before);
  expect(host().querySelector('.need')).not.toBeNull();
  state.mockRestore();
});

test('a permission with no words of its call, and a row with no button, are cards all the same', () => {
  const need = (row: object) => unchecked<never>({ projectId: null, project: '', from: 'sessions', row: { key: 'k', text: 'Docs', ...row } });
  const card = document.body.appendChild(document.createElement('ul'));
  act(() => {
    mountIsland(
      card,
      <>
        <NeedCard need={need({ buttons: [{ label: 'Allow', action: { op: 'answer-permission' } }] })} settled />
        <NeedCard need={need({ key: 'other' })} settled />
      </>,
      { sync: true },
    );
  });
  expect(card.querySelectorAll('.need')).toHaveLength(2);
  expect(card.querySelectorAll('.need-buttons')).toHaveLength(1);
  act(() => {
    unmountIsland(card, { sync: true });
  });
});
