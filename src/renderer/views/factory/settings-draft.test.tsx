// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { describe, expect, test } from 'vitest';
import { defaultFolderSettings } from '../../../common/factory/settings';
import { settingsOf } from './panels.scenarios';
import { draftOf, folderDraftOf, settingsPatch } from './settings-draft';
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
