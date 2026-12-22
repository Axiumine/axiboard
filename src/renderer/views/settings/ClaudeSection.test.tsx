// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Settings › Claude Code: the switch that adds the hook saving /btw answers to
// Claude's settings (main/ipc/claude-hooks.ts), as the app says it stands.
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, expect, test, vi } from 'vitest';
import { ClaudeSection } from './ClaudeSection';
import { instance, must } from '../../../../testing/must';

const FILE = '/home/user/Axiboard/btw-answers.jsonl';
const setApi = (api: unknown) => { Reflect.set(window, 'api', api); };
afterEach(() => { cleanup(); setApi(undefined); });

const box = () => screen.getByRole('checkbox', { name: 'Save /btw answers' }) as HTMLInputElement;

test('shows how the hook stands and where answers go, and turns it on', async () => {
  const setSideAnswers = vi.fn(() => Promise.resolve({ on: true, file: FILE }));
  setApi({ getSideAnswers: () => Promise.resolve({ on: false, file: FILE }), setSideAnswers });
  render(<ClaudeSection />);
  expect(box().disabled).toBe(true);
  await waitFor(() => expect(box().disabled).toBe(false));
  expect(box().checked).toBe(false);
  expect(screen.getByText(FILE)).toBeTruthy();
  fireEvent.click(box());
  await waitFor(() => expect(box().checked).toBe(true));
  expect(setSideAnswers).toHaveBeenCalledWith(true);
});

test('in a tab not shown, reads Claude\'s settings only once the tab is', async () => {
  const getSideAnswers = vi.fn(() => Promise.resolve({ on: true, file: FILE }));
  setApi({ getSideAnswers });
  const { container } = render(<div className="settings-pane" hidden><ClaudeSection /></div>);
  const pane = instance(container.firstElementChild, HTMLElement);
  await Promise.resolve();
  expect(getSideAnswers).not.toHaveBeenCalled();
  pane.hidden = false;
  await waitFor(() => expect(getSideAnswers).toHaveBeenCalledTimes(1));
  pane.hidden = true;
  pane.hidden = false;
  await waitFor(() => expect((must(container.querySelector<HTMLInputElement>('#sv-btw-answers'))).checked).toBe(true));
  expect(getSideAnswers).toHaveBeenCalledTimes(1);
});

test('says why the settings file was not changed', async () => {
  setApi({
    getSideAnswers: () => Promise.resolve({ on: false, file: FILE }),
    setSideAnswers: () => Promise.resolve({ on: false, file: FILE, error: 'settings.json was not changed: bad JSON' }),
  });
  render(<ClaudeSection />);
  await waitFor(() => expect(box().disabled).toBe(false));
  fireEvent.click(box());
  expect((await screen.findByRole('alert')).textContent).toBe('settings.json was not changed: bad JSON');
  expect(box().checked).toBe(false);
});
