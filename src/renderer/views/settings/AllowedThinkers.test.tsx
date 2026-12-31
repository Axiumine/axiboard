// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The CLIs that got the user's yes to think about their tasks, and how it is
// taken back, in Settings › CLIs & sessions.
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import type { AllowedThinker } from '../../../common/ipc/voice-plan-api';
import { AllowedThinkers } from './AllowedThinkers';

const CLAUDE = { provider: 'claude', label: 'Claude Code' };
const CODEX = { provider: 'codex', label: 'Codex' };

const listeners: ((allowed: AllowedThinker[]) => void)[] = [];
const tell = (allowed: AllowedThinker[]): void => {
  listeners.at(-1)?.(allowed);
};
const api = {
  getVoiceThinkers: vi.fn<() => Promise<AllowedThinker[]>>(),
  disallowVoiceThinker: vi.fn<(provider: string) => Promise<void>>(),
  onVoiceThinkersChanged: vi.fn((listener: (allowed: AllowedThinker[]) => void) => {
    listeners.push(listener);
    return () => undefined;
  }),
};
const settle = (): Promise<void> =>
  act(async () => {
    for (let turn = 0; turn < 8; turn++) await Promise.resolve();
  });
const show = async (): Promise<void> => {
  render(<AllowedThinkers />);
  await settle();
};
const names = (): string[] => [...document.querySelectorAll('.voice-engine-name')].map((name) => name.textContent);
const press = async (name: string): Promise<void> => {
  fireEvent.click(screen.getByRole('button', { name }));
  await settle();
};

beforeEach(() => {
  vi.clearAllMocks();
  api.getVoiceThinkers.mockResolvedValue([CLAUDE, CODEX]);
  api.disallowVoiceThinker.mockImplementation((provider) => {
    tell([CLAUDE, CODEX].filter((each) => each.provider !== provider));
    return Promise.resolve();
  });
  Reflect.set(window, 'api', api);
});
afterEach(() => {
  cleanup();
  Reflect.deleteProperty(window, 'api');
});

test('each CLI with a yes is there, and gives it back with a click', async () => {
  await show();
  expect(names()).toEqual(['Claude Code', 'Codex']);
  await press('Stop allowing Claude Code');
  expect(api.disallowVoiceThinker).toHaveBeenCalledExactlyOnceWith('claude');
  expect([names(), screen.getByRole('status').textContent]).toEqual([['Codex'], 'Claude Code gets nothing more until you say yes again.']);
});

test('with the last one gone, it still says what was done', async () => {
  await show();
  act(() => {
    tell([CODEX]);
  });
  api.disallowVoiceThinker.mockImplementation(() => {
    tell([]);
    return Promise.resolve();
  });
  await press('Stop allowing Codex');
  expect([names(), screen.getByRole('status').textContent]).toEqual([[], 'Codex gets nothing more until you say yes again.']);
});

test('one that could not be taken back stays, and it is said', async () => {
  api.disallowVoiceThinker.mockRejectedValue(new Error('no'));
  await show();
  await press('Stop allowing Codex');
  expect([names(), screen.getByRole('status').textContent]).toEqual([['Claude Code', 'Codex'], 'Codex still has your yes: it could not be taken back. Try again.']);
});

test('nothing is shown with no yes, and a yes given meanwhile comes by itself, whatever is read later', async () => {
  const reads: ((allowed: AllowedThinker[]) => void)[] = [];
  api.getVoiceThinkers.mockReturnValue(
    new Promise((resolve) => {
      reads.push(resolve);
    }),
  );
  await show();
  expect(document.body.textContent).toBe('');
  act(() => {
    tell([CODEX]);
  });
  for (const read of reads) read([]);
  await settle();
  expect(names()).toEqual(['Codex']);
});

test('where it cannot be read there is nothing', async () => {
  api.getVoiceThinkers.mockRejectedValue(new Error('no'));
  await show();
  expect(document.body.textContent).toBe('');
  cleanup();
  Reflect.deleteProperty(window, 'api');
  await show();
  expect(document.body.textContent).toBe('');
});
