// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Settings › Voice › Without asking: each kind is turned on by itself, and all of them at once.
import { act, fireEvent, render, screen } from '@testing-library/react';
import { beforeEach, expect, test, vi } from 'vitest';
import { VoicePermissions } from './VoicePermissions';
import { FieldState } from './field-state';
import type { SaveSettings } from './saved-settings';

const save = vi.fn<SaveSettings>();
const KEYS = ['voiceMayWrite', 'voiceMayStart', 'voiceMayStop', 'voiceMayCarryOut', 'voiceMayUseScreen', 'voiceMayDoLasting', 'voiceMayWhenUnsure'];
const all = (isOn: boolean) => Object.fromEntries(KEYS.map((key) => [key, isOn]));
beforeEach(() => {
  save.mockClear();
});

const open = (values: Record<string, unknown> = {}, fields = new FieldState()) => {
  render(<VoicePermissions values={values} save={save} fields={fields} />);
};

test('all of it is off at first, and one is turned on by itself', () => {
  open();
  const switches = screen.getAllByRole('switch');
  expect(switches).toHaveLength(KEYS.length);
  for (const one of switches) expect(one).not.toBeChecked();
  expect(screen.queryByRole('button', { name: 'Always ask' })).toBeNull();
  fireEvent.click(screen.getByRole('switch', { name: 'Write' }));
  expect(save.mock.calls).toEqual([['voiceMayWrite', { voiceMayWrite: true }]]);
});

test('all of them are allowed with one click, and asked about again with another', () => {
  open({ voiceMayStop: true });
  expect(screen.getByRole('switch', { name: 'Stop sessions' })).toBeChecked();
  fireEvent.click(screen.getByRole('button', { name: 'Allow all' }));
  fireEvent.click(screen.getByRole('button', { name: 'Always ask' }));
  expect(save.mock.calls).toEqual([
    ['voiceMayAll', all(true)],
    ['voiceMayAll', all(false)],
  ]);
});

test('with all of them on there is nothing left to allow, and what was not saved is said', () => {
  const fields = new FieldState();
  open(all(true), fields);
  expect(screen.queryByRole('button', { name: 'Allow all' })).toBeNull();
  act(() => {
    fields.noteError('voiceMayAll', 'Not saved');
  });
  expect(screen.getByText('Not saved')).toBeInTheDocument();
});
