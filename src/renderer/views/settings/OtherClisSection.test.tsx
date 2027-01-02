// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Settings › CLIs › Other CLIs: the list, the dialog that adds a CLI or changes one, and its removal.
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import type { CliSpec, SavedAnswer, SavedCli } from '../../../common/other-clis';

const fns = vi.hoisted(() => ({ confirm: vi.fn<(text: string) => boolean>() }));
vi.mock('../../ui/overlay-target', async (original) => ({ ...(await original<object>()), confirmOnTarget: fns.confirm }));

import { otherClis } from '../../state/other-clis';
import { OtherClisSection } from './OtherClisSection';

const MINE: SavedCli = { id: 'mine', name: 'Mine', command: 'mine --fast' };
const api = {
  saveOtherCli: vi.fn<(id: string | null, spec: CliSpec) => Promise<SavedAnswer>>(),
  removeOtherCli: vi.fn<(id: string) => Promise<void>>(),
};
const settle = (): Promise<void> =>
  act(async () => {
    for (let turn = 0; turn < 5; turn++) await Promise.resolve();
  });
const press = async (name: string): Promise<void> => {
  fireEvent.click(screen.getByRole('button', { name }));
  await settle();
};
const field = (label: string): HTMLInputElement => screen.getByLabelText<HTMLInputElement>(label);
const type = (label: string, value: string): void => {
  fireEvent.change(field(label), { target: { value } });
};
const dialog = (): HTMLElement | null => document.querySelector<HTMLElement>('.gg-dialog');

beforeEach(() => {
  vi.clearAllMocks();
  api.saveOtherCli.mockResolvedValue({ id: 'new' });
  api.removeOtherCli.mockResolvedValue();
  Reflect.set(window, 'api', api);
  otherClis.set([]);
});
afterEach(() => {
  cleanup();
  otherClis.set([]);
  Reflect.deleteProperty(window, 'api');
});

test('with none it says what the level is, and lists one as soon as it is there', () => {
  render(<OtherClisSection />);
  expect(screen.getByText('Other CLIs').className).toBe('settings-section-title');
  expect(screen.getByText('Start only. Axiboard opens it in a terminal: no history, status, usage or Axiboard tools.')).toBeTruthy();
  expect(screen.getAllByRole('button').map((button) => button.textContent)).toEqual(['Add a CLI…']);
  act(() => otherClis.set([MINE]));
  expect(screen.getByText('Mine').className).toBe('settings-label');
  expect(screen.getByText('mine --fast').tagName).toBe('CODE');
});

test('a CLI is added with a name and a command; no option is written for the user, and the field says so', async () => {
  render(<OtherClisSection />);
  await press('Add a CLI…');
  expect([field('Name').value, field('Command').value]).toEqual(['', '']);
  const help = document.getElementById(field('Command').getAttribute('aria-describedby') ?? '');
  expect(help?.textContent).toBe('One line, as you would type it in your terminal. No keys or tokens here: put them in local.sh.' + 'Axiboard adds no options and sets no permissions. This CLI follows its own settings.');
  expect(field('Name').getAttribute('aria-describedby')).toBeNull();
  type('Name', 'Mine');
  type('Command', 'mine --fast');
  await press('Add');
  expect(api.saveOtherCli.mock.calls).toEqual([[null, { name: 'Mine', command: 'mine --fast' }]]);
  expect(dialog()).toBeNull();
});

test('what main refuses is said in the dialog, which stays open', async () => {
  api.saveOtherCli.mockResolvedValue({ error: 'Another CLI has this name.' });
  render(<OtherClisSection />);
  await press('Add a CLI…');
  await press('Add');
  expect(dialog()?.textContent).toContain('Another CLI has this name.');
  await press('Cancel');
  expect(dialog()).toBeNull();
});

test('one is changed from its own values, by its id', async () => {
  otherClis.set([MINE]);
  render(<OtherClisSection />);
  await press('Edit: Mine');
  expect([field('Name').value, field('Command').value]).toEqual(['Mine', 'mine --fast']);
  type('Command', 'mine');
  await press('Save');
  expect(api.saveOtherCli.mock.calls).toEqual([['mine', { name: 'Mine', command: 'mine' }]]);
});

test('one is removed once the user confirms', async () => {
  otherClis.set([MINE]);
  render(<OtherClisSection />);
  fns.confirm.mockReturnValueOnce(false).mockReturnValueOnce(true);
  await press('Remove: Mine');
  expect(fns.confirm).toHaveBeenCalledWith('Remove Mine? Sessions already open go on.');
  expect(api.removeOtherCli).not.toHaveBeenCalled();
  await press('Remove: Mine');
  expect(api.removeOtherCli.mock.calls).toEqual([['mine']]);
});

test('the focus is back on the button that opened the dialog: after Add, Save and Escape', async () => {
  otherClis.set([MINE]);
  render(<OtherClisSection />);
  expect(document.activeElement).toBe(document.body);
  for (const [opener, end] of [
    ['Add a CLI…', () => press('Add')],
    ['Edit: Mine', () => press('Save')],
    ['Edit: Mine', () => act(() => fireEvent.keyDown(document, { key: 'Escape' }))],
  ] as const) {
    await press(opener);
    expect(document.activeElement).toBe(field('Name'));
    await end();
    expect(dialog()).toBeNull();
    expect(document.activeElement).toBe(screen.getByRole('button', { name: opener }));
  }
});

test('the focus goes from a removed CLI to the next one, and from the last to Add a CLI', async () => {
  const other: SavedCli = { id: 'other', name: 'Other', command: 'other' };
  otherClis.set([MINE, other]);
  render(<OtherClisSection />);
  fns.confirm.mockReturnValue(true);
  for (const [name, left, next] of [
    ['Mine', [other], 'Edit: Other'],
    ['Other', [], 'Add a CLI…'],
  ] as const) {
    screen.getByRole('button', { name: `Remove: ${name}` }).focus();
    await press(`Remove: ${name}`);
    act(() => otherClis.set([...left]));
    expect(document.activeElement).toBe(screen.getByRole('button', { name: next }));
  }
});
