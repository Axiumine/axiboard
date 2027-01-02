// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { act } from 'react';
import { afterEach, beforeEach, describe, expect, it, jest } from '@jest/globals';
import { Alert } from 'react-native';
import { createRoot } from 'test-renderer';

import { pressLabel, pressText } from '@/activity/testing/press';
import { TimeoutError } from '@/remote/client';
import { doubtOf, useDrafts } from '@/sessions/drafts';
import { CommandsPanel } from '../CommandsSheet';

// Run in the Commands panel, and an installer's prompt run from it: the command and its Enter go as a Send does, so
// one with no answer is in doubt, and the next Send asks before it types.

let mockInstall: (prompt: string) => void;

jest.mock('@expo/vector-icons/Ionicons', () => ({ __esModule: true, default: () => null }));
jest.mock('expo-clipboard', () => ({}));
jest.mock('@/store/connection', () => ({ useCapability: () => false, request: () => Promise.resolve() }));
jest.mock('@/components/ModalKeyboard', () => ({ ModalKeyboard: () => null }));
jest.mock('@/agents/queries', () => ({ useSessionAgents: () => [] }));
jest.mock('@/catalog/installers', () => ({ useInstallersSupported: () => true, useSkillUsage: () => undefined }));
jest.mock('@/catalog/queries', () => {
  const data = { cli: 'claude', target: 'agent', version: {}, docs: {}, entries: [{ id: 'c', cli: 'claude', kind: 'slash', command: '/compact', name: 'compact', description: 'Summarize', source: 'official-docs' }] };
  return { useCommandCatalog: () => ({ data, isLoading: false, error: null }) };
});
jest.mock('@/components/composer/InstallersPanel', () => ({
  InstallersPanel: ({ run }: { run: (prompt: string) => void }) => {
    mockInstall = run;
    return null;
  },
}));

const write = jest.fn<(data: string) => Promise<unknown>>();
const onRan = jest.fn();
const alert = jest.spyOn(Alert, 'alert').mockImplementation(() => {});
const renderer = { at: undefined as ReturnType<typeof createRoot> | undefined };
/** The Enter comes a moment after the command. */
const entered = () => act(async () => void (await new Promise((done) => setTimeout(done, 150))));
const written = () => write.mock.calls.map(([data]) => data);

async function show() {
  const at = createRoot();
  renderer.at = at;
  await act(async () => at.render(<CommandsPanel mode="sheet" sessionId="run1" state="running" isTerminal={false} clis={['claude']} write={write} onInsert={() => {}} onRan={onRan} />));
  return at;
}

async function run() {
  const panel = await show();
  expect(await pressLabel(panel, '/compact. Summarize')).toBe(true);
  expect(await pressText(panel, 'Run')).toBe(true);
  await entered();
}

beforeEach(() => {
  useDrafts.setState({ bySession: {} });
  write.mockReset().mockResolvedValue(null);
  onRan.mockClear();
  alert.mockClear();
});
afterEach(async () => {
  await act(async () => renderer.at?.unmount());
});

describe('Run in the Commands panel', () => {
  it('types the command with its Enter', async () => {
    await run();
    expect(written()).toEqual(['/compact', '\r']);
    expect(onRan).toHaveBeenCalledTimes(1);
    expect(doubtOf('run1')).toBeUndefined();
  });

  it('is in doubt when the computer does not answer', async () => {
    write.mockRejectedValueOnce(new TimeoutError('The computer took too long to answer.'));
    await run();
    expect(written()).toEqual(['/compact']);
    expect(onRan).not.toHaveBeenCalled();
    expect(alert.mock.calls.map(([title]) => title)).toEqual(['No answer']);
    expect(doubtOf('run1')).toMatchObject({ enter: false });
  });

  it('does the same with the prompt of an installer', async () => {
    const panel = await show();
    expect(await pressLabel(panel, 'Installers')).toBe(true);
    write.mockResolvedValueOnce(null).mockRejectedValueOnce(new TimeoutError('The computer took too long to answer.'));
    await act(async () => mockInstall('Install the skill '));
    await entered();
    expect(written()).toEqual(['Install the skill', '\r']);
    expect(doubtOf('run1')).toMatchObject({ enter: true });
  });
});
