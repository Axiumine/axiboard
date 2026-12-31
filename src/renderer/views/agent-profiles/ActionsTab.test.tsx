// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The Actions tab: the list and its order (buttons and drag), the editor with its placeholders and shortcut, what is
// refused and what only warns, and nothing typed dropped without asking.
import { act, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import type { MockInstance } from 'vitest';

vi.mock('./ActionsTab-run', () => ({ runAgentAction: vi.fn() }));
vi.mock('../../terminal/platform', () => ({ platformIsMac: () => true }));

import { agent, fakeApi, type FakeApi } from '../../../../testing/agent-page-kit';
import { must } from '../../../../testing/must';
import type { AgentAction } from '../../../../shared/src/agent-knowledge';
import { runAgentAction } from './ActionsTab-run';
import { allAgentActions } from './actions-store';
import { ActionsTab } from './ActionsTab';

let page: FakeApi;
let alert: MockInstance;
let confirm: MockInstance;

const action = (over: Partial<AgentAction> = {}): AgentAction => ({ id: 'c1', profileId: 'a1', name: 'Review', prompt: 'Review {{selection}}', opens: 'ask', shortcut: '', sortOrder: 0, ...over });

beforeEach(() => {
  page = fakeApi();
  alert = vi.spyOn(window, 'alert').mockImplementation(() => {});
  confirm = vi.spyOn(window, 'confirm').mockReturnValue(true);
  allAgentActions.set([]);
});

afterEach(() => vi.restoreAllMocks());

const flush = (): Promise<void> => act(async () => {});
const press = async (element: Element): Promise<void> => {
  await act(() => {
    fireEvent.click(element);
    return Promise.resolve();
  });
};
const button = (name: string | RegExp, scope: HTMLElement = document.body): HTMLElement => within(scope).getByRole('button', { name });
const row = (id: string): HTMLElement => must(document.querySelector<HTMLElement>(`[data-action-id="${id}"]`));
const type = (label: string | RegExp, value: string): void => {
  fireEvent.change(screen.getByLabelText(label), { target: { value } });
};
const field = (label: string | RegExp): HTMLTextAreaElement => screen.getByLabelText<HTMLTextAreaElement>(label);
const keydown = async (key: string, code: string, held: Record<string, boolean> = {}): Promise<void> => {
  await act(() => {
    fireEvent.keyDown(document.body, { key, code, ...held });
    return Promise.resolve();
  });
};

async function show(actions: AgentAction[]): Promise<void> {
  must(page.api.getAgentActions).mockResolvedValue(actions);
  render(<ActionsTab profile={agent()} row={undefined} reload={() => {}} />);
  await flush();
}

const dataTransfer = () => {
  const held = new Map<string, string>();
  return {
    setData: (kind: string, value: string) => held.set(kind, value),
    getData: (kind: string) => held.get(kind) ?? '',
    get types() {
      return [...held.keys()];
    },
  };
};

test('the list says what each asks, where it opens and its keys; Run runs it from its button', async () => {
  await show([action({ shortcut: 'Cmd+Shift+KeyR' }), action({ id: 'c2', name: 'Plan', opens: 'session' })]);
  expect(row('c1')).toHaveTextContent('Ask');
  expect(row('c1')).toHaveTextContent('⇧⌘R');
  expect(row('c2')).toHaveTextContent('New session');
  await press(button('Run', row('c2')));
  expect(runAgentAction).toHaveBeenCalledWith(expect.objectContaining({ id: 'c2' }), { anchor: button('Run', row('c2')) });
});

test('with no action it says what one is', async () => {
  await show([]);
  expect(screen.getByText(/No action yet/)).toBeInTheDocument();
});

test('the arrows move an action, and cannot move it past an end', async () => {
  await show([action(), action({ id: 'c2', name: 'Plan' })]);
  expect(button('Move Review up')).toBeDisabled();
  expect(button('Move Plan down')).toBeDisabled();
  must(page.api.moveAgentAction).mockResolvedValue({ ok: true });
  must(page.api.getAgentActions).mockClear();
  await press(button('Move Review down'));
  await press(button('Move Plan up'));
  expect(must(page.api.moveAgentAction).mock.calls).toEqual([
    ['c1', 1],
    ['c2', 0],
  ]);
  // The palette and the shortcuts read every action again.
  expect(page.api.getAgentActions).toHaveBeenCalledWith(null);
});

test('dragging one onto another moves it there; what is not an action is not taken', async () => {
  await show([action(), action({ id: 'c2', name: 'Plan' })]);
  must(page.api.moveAgentAction).mockResolvedValue({ ok: true });
  const transfer = dataTransfer();
  fireEvent.dragStart(row('c1'), { dataTransfer: transfer });
  expect(fireEvent.dragOver(row('c2'), { dataTransfer: transfer })).toBe(false);
  await act(() => {
    fireEvent.drop(row('c2'), { dataTransfer: transfer });
    return Promise.resolve();
  });
  expect(page.api.moveAgentAction).toHaveBeenCalledWith('c1', 1);
  must(page.api.moveAgentAction).mockClear();
  fireEvent.drop(row('c1'), { dataTransfer: transfer });
  const file = dataTransfer();
  file.setData('text/plain', 'x');
  expect(fireEvent.dragOver(row('c2'), { dataTransfer: file })).toBe(true);
  fireEvent.drop(row('c2'), { dataTransfer: file });
  expect(page.api.moveAgentAction).not.toHaveBeenCalled();
});

test('an action is deleted only after a yes', async () => {
  await show([action()]);
  confirm.mockReturnValueOnce(false);
  await press(button('Delete Review'));
  expect(page.api.removeAgentAction).not.toHaveBeenCalled();
  must(page.api.removeAgentAction).mockResolvedValue({ ok: true });
  await press(button('Delete Review'));
  expect(page.api.removeAgentAction).toHaveBeenCalledWith('c1');
});

test('a new action needs a name and a prompt, takes placeholders where the caret is, and is saved once', async () => {
  await show([]);
  await press(button('New action'));
  const form = screen.getByRole('group', { name: 'New action' });
  fireEvent.keyDown(form, { key: 's', metaKey: true });
  expect(button('Save', form)).toBeDisabled();
  type('Name', '  Explain ');
  type('Prompt', 'Explain  of it');
  field('Prompt').setSelectionRange(8, 8);
  await press(button('{{branch}}'));
  expect(field('Prompt').value).toBe('Explain {{branch}} of it');
  expect(document.activeElement).toBe(field('Prompt'));
  field('Prompt').setSelectionRange(0, 7);
  await press(button('{{project}}'));
  expect(field('Prompt').value).toBe('{{project}} {{branch}} of it');
  type(/^Opens/, 'session');
  type(/^Opens/, 'ask');
  type(/^Opens/, 'session');
  let answer: (value: unknown) => void = () => {};
  must(page.api.saveAgentAction).mockReturnValue(new Promise((resolve) => (answer = resolve)));
  fireEvent.keyDown(form, { key: 'x', metaKey: true });
  fireEvent.keyDown(form, { key: 'Enter' });
  fireEvent.keyDown(form, { key: 'Enter', metaKey: true });
  fireEvent.keyDown(form, { key: 's', ctrlKey: true });
  expect(page.api.saveAgentAction).toHaveBeenCalledTimes(1);
  expect(page.api.saveAgentAction).toHaveBeenCalledWith('a1', { name: 'Explain', prompt: '{{project}} {{branch}} of it', opens: 'session', shortcut: '' });
  await act(() => {
    answer({ error: 'Refused' });
    return Promise.resolve();
  });
  expect(alert).toHaveBeenCalledWith('Refused');
  expect(field('Name').value).toBe('  Explain ');
  must(page.api.saveAgentAction).mockResolvedValue({ id: 'c3' });
  await press(button('Save', form));
  expect(screen.queryByRole('group', { name: 'New action' })).toBeNull();
});

test('leaving a changed action asks, and a no keeps it', async () => {
  await show([action(), action({ id: 'c2', name: 'Plan' })]);
  await press(button('Edit Review'));
  fireEvent.keyDown(screen.getByRole('group', { name: 'Edit action' }), { key: 'Escape' });
  expect(confirm).not.toHaveBeenCalled();
  await press(button('Edit Review'));
  type('Name', 'Review deeply');
  confirm.mockReturnValue(false);
  await press(button('Edit Plan'));
  await press(button('Cancel'));
  fireEvent.keyDown(screen.getByRole('group', { name: 'Edit action' }), { key: 'Escape' });
  expect(field('Name').value).toBe('Review deeply');
  confirm.mockReturnValue(true);
  await press(button('Edit Plan'));
  expect(field('Name').value).toBe('Plan');
});

test('a shortcut is recorded, refused when taken, and can be removed; Escape ends the recording and not the editor', async () => {
  allAgentActions.set([action({ id: 'c2', name: 'Plan', shortcut: 'Cmd+Shift+KeyX' })]);
  await show([action()]);
  await press(button('Edit Review'));
  expect(screen.getByText('Not set')).toBeInTheDocument();
  await press(button('Set'));
  await keydown('Escape', 'Escape');
  expect(screen.getByRole('group', { name: 'Edit action' })).toBeInTheDocument();
  await press(button('Set'));
  await keydown('y', 'KeyY', { metaKey: true, shiftKey: true });
  expect(screen.getByRole('alert')).toHaveTextContent('already the shortcut of “Voice”');
  await press(button('Change'));
  await keydown('x', 'KeyX', { metaKey: true, shiftKey: true });
  expect(screen.getByRole('alert')).toHaveTextContent('already the shortcut of “Plan”');
  expect(button('Save', screen.getByRole('group', { name: 'Edit action' }))).toBeDisabled();
  await press(button('Change'));
  await keydown('c', 'KeyC', { metaKey: true });
  expect(screen.getByRole('alert')).toHaveTextContent('already does something');
  await press(button('Change'));
  await keydown('e', 'KeyE', { ctrlKey: true });
  expect(screen.getByRole('alert')).toHaveTextContent('In a terminal');
  expect(button('Save', screen.getByRole('group', { name: 'Edit action' }))).toBeEnabled();
  await press(button('Remove'));
  expect(screen.queryByRole('alert')).toBeNull();
  await press(button('Set'));
  await press(button('Cancel', must(screen.getByRole('status').parentElement)));
  expect(screen.getByText('Not set')).toBeInTheDocument();
});

test('keys kept as they were do not hold back the rest, even if now taken', async () => {
  allAgentActions.set([action({ id: 'c2', name: 'Plan', shortcut: 'Cmd+Shift+KeyX' })]);
  await show([action({ shortcut: 'Cmd+Shift+KeyX' })]);
  await press(button('Edit Review'));
  type('Name', 'Other');
  expect(button('Save', screen.getByRole('group', { name: 'Edit action' }))).toBeEnabled();
});
