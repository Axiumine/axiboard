// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { afterEach, beforeEach, describe, expect, it, jest } from '@jest/globals';

import { asked, newDesktop, unmountAll } from '@/agents/testing/desktop';
import { computer, later, profile, watchAlerts } from '@/agents/testing/roster-words';
import { dropDraft, hasDraft, saveDraft, setDraft, tryDraftFirst } from '@/agents/words/drafts';

jest.mock('@/store/connection', () => jest.requireActual<typeof import('@/agents/testing/desktop')>('@/agents/testing/desktop').connection);
const mockPrefs: { saved: Record<string, unknown> } = { saved: {} };
// Written before the store is made: what a closed app had left.
jest.mock('@/store/prefs', () => ({
  loadPrefs: () => ({ agentInstructionDrafts: { left: { text: 'Kept over a restart.', base: 'Old.' }, broken: 3 } }),
  savePrefs: (patch: Record<string, unknown>) => Object.assign(mockPrefs.saved, patch),
}));

beforeEach(newDesktop);
afterEach(async () => {
  dropDraft('a1');
  await unmountAll();
  jest.restoreAllMocks();
});

const kept = () => mockPrefs.saved.agentInstructionDrafts as Record<string, { text: string; base: string }>;

describe('the instructions not saved', () => {
  it('are there again after the app closed, and every change is written down', () => {
    expect([hasDraft('left'), hasDraft('broken')]).toEqual([true, false]);
    setDraft('a1', 'New.', 'Old.');
    expect(kept().a1).toEqual({ text: 'New.', base: 'Old.' });
    setDraft('a1', 'Old.', 'Old.');
    expect(kept().a1).toBeUndefined();
  });

  it('are saved with exactly the instructions, once, and dropped', async () => {
    const answer = later();
    computer({ 'update-agent-profile': () => answer.promise });
    setDraft('a1', 'New.', 'Old.');
    const first = saveDraft('a1');
    expect(await saveDraft('a1')).toBe(false);
    answer.give(profile({ instructions: 'New.' }));
    expect(await first).toBe(true);
    expect(asked('update-agent-profile')).toEqual([['a1', { instructions: 'New.' }]]);
    expect(hasDraft('a1')).toBe(false);
    expect(await saveDraft('a1')).toBe(true);
    expect(asked('update-agent-profile')).toHaveLength(1);
  });

  it('keep what was typed while the save was on its way, even typed back to the old text', async () => {
    const answer = later();
    computer({ 'update-agent-profile': () => answer.promise });
    setDraft('a1', 'New.', 'Old.');
    const save = saveDraft('a1');
    setDraft('a1', 'Old.', 'Old.');
    answer.give(profile({ instructions: 'New.' }));
    await save;
    expect(kept().a1).toEqual({ text: 'Old.', base: 'New.' });
  });

  it('are kept when the computer refuses, with the reason told', async () => {
    const alerts = watchAlerts();
    computer({ 'update-agent-profile': () => ({ error: 'Too long.' }) });
    setDraft('a1', 'New.', 'Old.');
    expect(await saveDraft('a1')).toBe(false);
    expect(alerts.last()).toEqual(['The instructions are not saved.', 'Too long.']);
    expect(kept().a1).toEqual({ text: 'New.', base: 'Old.' });
  });

  it('are no draft when typed back to the saved text while a save that failed was tried', async () => {
    watchAlerts();
    const answer = later();
    computer({ 'update-agent-profile': () => answer.promise });
    setDraft('a1', 'New.', 'Old.');
    const save = saveDraft('a1');
    setDraft('a1', 'Old.', 'Old.');
    answer.fail(new Error('Connection lost'));
    expect(await save).toBe(false);
    expect(hasDraft('a1')).toBe(false);
  });

  it('wait as a proposal with Try it first, unless typed on meanwhile', async () => {
    const answer = later();
    computer({ 'propose-agent-instructions': () => answer.promise });
    await tryDraftFirst('a1');
    expect(asked('propose-agent-instructions')).toEqual([]);
    setDraft('a1', 'New.', 'Old.');
    let going = tryDraftFirst('a1');
    answer.give({});
    await going;
    expect(asked('propose-agent-instructions')).toEqual([['a1', 'New.']]);
    expect(hasDraft('a1')).toBe(false);
    const slow = later();
    computer({ 'propose-agent-instructions': () => slow.promise });
    setDraft('a1', 'New.', 'Old.');
    going = tryDraftFirst('a1');
    setDraft('a1', 'New, and more.', 'Old.');
    slow.give({});
    await going;
    expect(kept().a1!.text).toBe('New, and more.');
  });

  it('are kept when the proposal is refused', async () => {
    const alerts = watchAlerts();
    computer({ 'propose-agent-instructions': () => ({ error: 'A proposal waits already.' }) });
    setDraft('a1', 'New.', 'Old.');
    await tryDraftFirst('a1');
    expect(alerts.last()).toEqual(['That did not work', 'A proposal waits already.']);
    expect(hasDraft('a1')).toBe(true);
  });
});
