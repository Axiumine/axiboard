// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { describe, expect, test } from 'vitest';
import { defaultFolderSettings } from '../../../common/factory/settings';
import { settingsOf } from './panels.scenarios';
import { draftOf, folderBlock, folderDraftOf, rebase, settingsPatch } from './settings-draft';
import type { Draft } from './settings-draft';

const A = '/work/app';
const B = '/work/lib';

describe('the draft of the settings', () => {
  test('a settings with no hours, no default folder and no folder block gets the defaults', () => {
    const draft = draftOf(settingsOf(), [A]);
    expect(draft).toMatchObject({
      defaultFolder: '', issueLabel: 'factory', trustedBots: '', concurrency: '1', anyHours: true, hoursFrom: '9', hoursTo: '18', judgeUsd: '2', buildUsd: '10',
    });
    expect(draft.folders[A]).toMatchObject({ baseBranch: 'main' });
    expect(draft.folders[A]).toEqual(folderDraftOf(settingsOf(), A));
    expect(folderDraftOf(settingsOf(), A).protectedPaths.split('\n')).toContain('.github/**');
  });

  test('hours, bots, the default folder and a folder block are read as they are', () => {
    const held = { ...defaultFolderSettings(), checkCommand: 'npm test', protectedPaths: ['a', 'b'], commitStyle: 'conventional' as const };
    const settings = settingsOf({ hours: { from: 7, to: 20 }, trustedBots: ['sentry', 'bot2'], defaultFolder: B, folders: { [A]: held } });
    const draft = draftOf(settings, [A, B]);
    expect(draft).toMatchObject({ anyHours: false, hoursFrom: '7', hoursTo: '20', trustedBots: 'sentry, bot2', defaultFolder: B });
    expect(draft.folders[A]).toMatchObject({ checkCommand: 'npm test', protectedPaths: 'a\nb', commitStyle: 'conventional' });
    expect(folderDraftOf(settings, B).checkCommand).toBe('');
  });
});

describe('the patch', () => {
  const settings = settingsOf();
  const base = draftOf(settings, [A, B]);
  const patch = (over: Partial<Draft>, from: Draft = base): ReturnType<typeof settingsPatch> => settingsPatch(from, { ...from, ...over }, settings);

  test('nothing changed, nothing to save', () => {
    expect(patch({})).toEqual({});
  });

  test('the text and number fields that changed', () => {
    expect(patch({ defaultFolder: B, issueLabel: ' bots ', trustedBots: 'a, b ,, c' })).toEqual({ defaultFolder: B, issueLabel: 'bots', trustedBots: ['a', 'b', 'c'] });
    expect(patch({ concurrency: '3', maxRounds: '5', dailyJobs: '9', quotaPausePercent: '50', runWithoutQuota: true }))
      .toEqual({ concurrency: 3, maxRounds: 5, dailyJobs: 9, quotaPausePercent: 50, runWithoutQuota: true });
  });

  test('a blank or a word in a number box, and a blank label, change nothing', () => {
    expect(patch({ concurrency: '', maxRounds: 'many', issueLabel: '  ', defaultFolder: '' })).toEqual({});
  });

  test('the models and the budgets', () => {
    expect(patch({ models: { ...base.models, build: 'sonnet' } })).toEqual({ models: { ...settings.models, build: 'sonnet' } });
    expect(patch({ judgeUsd: '3.5', buildUsd: '12' })).toEqual({ budgets: { judgeUsd: 3.5, buildUsd: 12 } });
    expect(patch({ judgeUsd: '', buildUsd: '12' })).toEqual({});
    expect(patch({ judgeUsd: '3', buildUsd: 'x' })).toEqual({});
  });

  test('the hours: a window, any time again, and a half-typed window', () => {
    const window = patch({ anyHours: false, hoursFrom: '8', hoursTo: '17' });
    expect(window).toEqual({ hours: { from: 8, to: 17 } });
    const set = draftOf(settingsOf({ hours: { from: 8, to: 17 } }), [A]);
    expect(settingsPatch(set, { ...set, anyHours: true }, settings)).toEqual({ hours: null });
    expect(patch({ anyHours: false, hoursFrom: '', hoursTo: '17' })).toEqual({});
    expect(patch({ anyHours: false, hoursFrom: '8', hoursTo: 'x' })).toEqual({});
  });

  test('a folder that changed goes with the folders the settings already hold', () => {
    const held = { ...defaultFolderSettings(), checkCommand: 'npm test' };
    const current = settingsOf({ folders: { [A]: held } });
    const from = draftOf(current, [A, B]);
    const edited = { ...from, folders: { ...from.folders, [B]: { ...folderDraftOf(current, B), checkCommand: 'make', protectedPaths: ' x \n\n y ' } } };
    expect(settingsPatch(from, edited, current)).toEqual({
      folders: { [A]: held, [B]: { ...defaultFolderSettings(), checkCommand: 'make', protectedPaths: ['x', 'y'] } },
    });
  });

  test('a folder with no draft before is a change', () => {
    const before = { ...base, folders: {} };
    expect(settingsPatch(before, base, settings)).toEqual({ folders: { [A]: settings.folders[A] ?? defaultFolderSettings(), [B]: defaultFolderSettings() } });
  });
});

describe('the block of a folder', () => {
  test('is the draft\'s, or what the settings hold for a folder the draft was made without', () => {
    const draft = draftOf(settingsOf(), [A]);
    expect(folderBlock(draft, settingsOf(), A)).toBe(draft.folders[A]);
    expect(folderBlock(draft, settingsOf(), B)).toEqual(folderDraftOf(settingsOf(), B));
  });
});

describe('rebase', () => {
  const was = settingsOf({ issueLabel: 'factory', concurrency: 1 });
  const saved = draftOf(was, [A, B]);

  test('the same stored settings change nothing', () => {
    const form = { saved, draft: { ...saved, issueLabel: 'typed' } };
    expect(rebase(form, draftOf(was, [A, B]))).toBe(form);
  });

  test('what the user did not touch follows the stored settings, what they typed stays', () => {
    const form = { saved, draft: { ...saved, issueLabel: 'typed' } };
    const fresh = draftOf(settingsOf({ issueLabel: 'robot', concurrency: 3 }), [A, B]);
    const next = rebase(form, fresh);
    expect(next.saved).toBe(fresh);
    expect(next.draft).toMatchObject({ issueLabel: 'typed', concurrency: '3' });
    expect(settingsPatch(next.saved, next.draft, settingsOf())).toEqual({ issueLabel: 'typed' });
  });

  test('a folder block the user edited stays, the others follow, a new folder comes in and a gone one goes', () => {
    const edited = { ...folderDraftOf(was, A), checkCommand: 'npm test' };
    const form = { saved, draft: { ...saved, folders: { [A]: edited, [B]: folderDraftOf(was, B) } } };
    const held = { ...defaultFolderSettings(), baseBranch: 'trunk' };
    const fresh = draftOf(settingsOf({ folders: { [B]: held } }), [A, B, '/work/new']);
    const next = rebase(form, fresh);
    expect(next.draft.folders[A]).toBe(edited);
    expect(next.draft.folders[B]).toMatchObject({ baseBranch: 'trunk' });
    expect(Object.keys(next.draft.folders)).toEqual([A, B, '/work/new']);
    expect(Object.keys(rebase(form, draftOf(was, [B])).draft.folders)).toEqual([B]);
  });
});
