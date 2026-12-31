// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { act } from 'react';
import { afterEach, beforeEach, describe, expect, it, jest } from '@jest/globals';

import { changeCase, closeCase, isCaseUnsaved, openCase, useOpenCase } from '@/agents/away/case-store';
import { useWorkProjects } from '@/agents/away/places';
import { useAwayCommands } from '@/agents/away/useAwayCommands';
import { useBlurSave, type Saved } from '@/agents/away/useBlurSave';
import { useHandOverOptions } from '@/agents/away/useHandOverOptions';
import { takeHandoff } from '@/agents/handoff';
import { desktop, hook, newDesktop, settle, unmountAll } from '@/agents/testing/desktop';
import { goOffline, watchAlerts, dialogs, answerDialog } from '@/agents/testing/quality-away';
import { AWAY_WORDS } from '@axiboard/shared/agents-away-unattended';

const mockPush = jest.fn();
const mockComputer = new Set<() => void>();
jest.mock('@/store/connection', () => ({
  ...jest.requireActual<typeof import('@/agents/testing/quality-away')>('@/agents/testing/quality-away').connection,
  onComputerChange: (listener: () => void) => mockComputer.add(listener),
}));
jest.mock('expo-router', () => ({ router: { push: (to: unknown) => mockPush(to) } }));

const draft = { name: 'n', request: 'r', projectId: 'p', folder: '/demo/shop', commit: 'HEAD', expectations: [] };

beforeEach(() => {
  newDesktop();
  closeCase();
  mockPush.mockClear();
  watchAlerts();
});
afterEach(async () => {
  await unmountAll();
  jest.restoreAllMocks();
});

describe('the case being written', () => {
  it('is unsaved when changed, and when it was filled in for the user', () => {
    expect(isCaseUnsaved()).toBe(false);
    openCase('a1', draft, draft);
    expect(isCaseUnsaved()).toBe(false);
    changeCase({ name: 'other' });
    expect(isCaseUnsaved()).toBe(true);
    closeCase();
    changeCase({ name: 'nothing open' });
    expect(useOpenCase.getState().open).toBeNull();
    openCase('a1', draft);
    expect(isCaseUnsaved()).toBe(true);
  });

  it('asks before another takes its place', async () => {
    const opened = jest.fn();
    openCase('a1', draft);
    openCase('a2', draft, draft, opened);
    expect([useOpenCase.getState().open?.agentId, opened.mock.calls.length, dialogs.length]).toEqual(['a1', 0, 1]);
    await answerDialog('Discard');
    expect([useOpenCase.getState().open?.agentId, opened.mock.calls.length]).toEqual(['a2', 1]);
  });

  it('goes when another computer is in use', () => {
    openCase('a1', draft, draft);
    mockComputer.forEach((heard) => heard());
    expect(useOpenCase.getState().open).toBeNull();
  });
});

describe('a setting saved as its field is left', () => {
  async function probe(save: (text: string) => Saved) {
    let saved = 'old';
    const got = await hook(() => useBlurSave(saved, save));
    const type = async (text: string) => act(async () => got.current.setText(text));
    const leave = async () => {
      await act(async () => got.current.commit());
      await settle();
    };
    const computerSays = async (text: string) => {
      saved = text;
      await got.again();
    };
    return { got, type, leave, computerSays };
  }

  it('sends a change once, and nothing that did not change', async () => {
    const save = jest.fn((_text: string) => Promise.resolve(true));
    const { type, leave } = await probe(save);
    await leave();
    await type('new');
    await leave();
    await leave();
    expect(save.mock.calls).toEqual([['new']]);
  });

  it('sends a refused text again when the field is left again, not when the screen is', async () => {
    const save = jest.fn((_text: string) => Promise.resolve(false));
    const { type, leave } = await probe(save);
    await type('new');
    await leave();
    await leave();
    expect(save).toHaveBeenCalledTimes(2);
    await unmountAll();
    expect(save).toHaveBeenCalledTimes(2);
  });

  it('sends what was typed when the screen goes without the field being left', async () => {
    const save = jest.fn((_text: string) => {});
    const { type } = await probe(save);
    await type('typed');
    await unmountAll();
    expect(save.mock.calls).toEqual([['typed']]);
  });

  it('takes the value the computer says now', async () => {
    const save = jest.fn((_text: string) => {});
    const { got, leave, computerSays } = await probe(save);
    await computerSays('from the computer');
    expect(got.current.text).toBe('from the computer');
    await leave();
    expect(save).not.toHaveBeenCalled();
  });
});

describe('the ways in', () => {
  it('lists the projects that are not done, by name', async () => {
    desktop.answers['get-project-tree'] = () => ({
      projects: [
        { id: 't', name: 'Tidewater API' },
        { id: 'd', name: 'Done one', status: 'done' },
        { id: 'f', name: 'Fernwood Shop', status: 'archived' },
      ],
    });
    const got = await hook(useWorkProjects);
    expect([got.current.read, got.current.projects.map((one) => one.id)]).toEqual([true, ['f', 't']]);
  });

  it('are in the palette and on a plan item only where the computer can', async () => {
    const got = await hook(() => ({ commands: useAwayCommands(), rows: useHandOverOptions('p') }));
    expect([got.current.commands, got.current.rows('Fix it')]).toEqual([[], []]);
    desktop.methods.add('hand-over-tonight').add('get-unattended-state');
    await got.again();
    expect(got.current.commands.map((one) => one.label)).toEqual([`${AWAY_WORDS.handOver}…`, AWAY_WORDS.away]);
    got.current.commands.forEach((one) => one.run());
    got.current.rows('Fix it')[0].onPress();
    expect(takeHandoff('handOver')).toEqual({ itemText: 'Fix it' });
    expect(mockPush.mock.calls).toEqual([[{ pathname: '/agents/hand-over', params: {} }], ['/agents/unattended'], [{ pathname: '/agents/hand-over', params: { projectId: 'p' } }]]);
    goOffline();
    await got.again();
    expect(got.current.commands).toEqual([]);
  });
});
