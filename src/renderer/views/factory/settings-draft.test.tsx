// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { describe, expect, test } from 'vitest';
import { builtInProtectedPaths } from '../../../common/factory/protected-paths';
import { defaultFolderSettings, normalizeFactorySettings } from '../../../common/factory/settings';
import type { FolderView } from '../../../common/factory/types';
import { settingsOf, storedSettingsOf } from './panels.scenarios';
import { blankFields, draftOf, folderBlock, folderDraftOf, rebase, settingsPatch } from '../../../../shared/src/factory-settings-draft';
import type { Draft } from '../../../../shared/src/factory-settings-draft';

const A = '/work/app';
const B = '/work/lib';

describe('the protected paths of a folder', () => {
  const plain: FolderView = { path: A, baseBranch: 'main', baseAuto: false, checkCommand: '', checkAuto: false, submodules: false };
  const view = { ...plain, builtInPaths: ['.github/**', '.githooks/**'] };

  test("the box holds only the user's own paths when the engine says which are built in, also in a saved list that still holds built-in ones", () => {
    const held = settingsOf({ folders: { [A]: { ...defaultFolderSettings(), protectedPaths: ['.github/**', 'docs/**', '.githooks/**', 'secrets/**'] } } });
    expect(folderDraftOf(held, A, view).protectedPaths).toBe('docs/**\nsecrets/**');
    expect(draftOf(held, [A], [view]).folders).toMatchObject({ [A]: { protectedPaths: 'docs/**\nsecrets/**' } });
  });

  test('a folder with only built-in paths has an empty box', () => {
    expect(folderDraftOf(settingsOf(), A, { ...view, builtInPaths: defaultFolderSettings().protectedPaths }).protectedPaths).toBe('');
  });

  test('the box shows the whole list as it is saved while the engine does not say (no builtInPaths, or no view)', () => {
    const held = settingsOf({ folders: { [A]: { ...defaultFolderSettings(), protectedPaths: ['docs/**', 'secrets/**'] } } });
    expect(folderDraftOf(held, A, plain).protectedPaths).toBe('docs/**\nsecrets/**');
    expect(folderDraftOf(held, A).protectedPaths).toBe('docs/**\nsecrets/**');
  });

  test("a list an earlier build saved with the built-in paths copied into it shows only the user's own, as the engine normalizes it and as the folder view lists the built-in ones", () => {
    const saved = [...builtInProtectedPaths(), 'local.sh', '.my-baseline.json', 'docs/**'];
    const held = normalizeFactorySettings({ folders: { [A]: { protectedPaths: saved } } });
    expect(Object.values(held.folders).map((folder) => folder.protectedPaths)).toEqual([['.my-baseline.json', 'docs/**']]);
    const found: FolderView = { ...plain, builtInPaths: builtInProtectedPaths() };
    expect(folderDraftOf(held, A, found).protectedPaths).toBe('.my-baseline.json\ndocs/**');
    expect(folderDraftOf(held, A, plain).protectedPaths).toBe('.my-baseline.json\ndocs/**');
  });
});

describe('the draft of the settings', () => {
  test('a settings with no hours, no default folder and no folder block gets the defaults', () => {
    const draft = draftOf(settingsOf(), [A]);
    expect(draft).toMatchObject({
      defaultFolder: '',
      issueLabel: 'factory',
      trustedBots: '',
      concurrency: '3',
      anyHours: true,
      hoursFrom: '9',
      hoursTo: '18',
      judgeUsd: '2',
      buildUsd: '10',
    });
    expect(draft.folders[A]).toMatchObject({ baseBranch: '' });
    expect(draft.folders[A]).toEqual(folderDraftOf(settingsOf(), A));
    expect(folderDraftOf(settingsOf(), A).protectedPaths).toBe('');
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

describe('the new fields of the draft', () => {
  test("are read from the settings, with the engine's own values when they hold none", () => {
    expect(draftOf(storedSettingsOf(), [A])).toMatchObject({ maxConcurrency: '8', maxLoadPerCpu: '', minFreeMemoryMb: '', gantt: true });
    expect(draftOf(settingsOf(), [A])).toMatchObject({ maxConcurrency: '8', maxLoadPerCpu: '0.9', minFreeMemoryMb: '1024', gantt: true });
    const set = settingsOf({ maxConcurrency: 9, resources: { maxLoadPerCpu: 1.5, minFreeMemoryMb: 2048 }, gantt: false });
    expect(draftOf(set, [A])).toMatchObject({ maxConcurrency: '9', maxLoadPerCpu: '1.5', minFreeMemoryMb: '2048', gantt: false });
  });

  test("a folder's base branch and check command that were found are blank", () => {
    const held = { ...defaultFolderSettings(), baseBranch: 'main', checkCommand: 'npm test' };
    const settings = settingsOf({ folders: { [A]: held } });
    expect(folderDraftOf(settingsOf(), B)).toMatchObject({ baseBranch: '', checkCommand: '' });
    const view: FolderView = { path: A, baseBranch: 'trunk', baseAuto: true, checkCommand: 'make', checkAuto: false, submodules: false };
    expect(folderDraftOf(settings, A, view)).toMatchObject({ baseBranch: '', checkCommand: 'npm test' });
    expect(folderDraftOf(settings, A, { ...view, baseAuto: false, checkAuto: true })).toMatchObject({ baseBranch: 'main', checkCommand: '' });
    expect(folderDraftOf(settings, A)).toMatchObject({ baseBranch: 'main', checkCommand: 'npm test' });
    const draft = draftOf(settings, [A, B], [view]);
    expect(draft.folders).toMatchObject({ [A]: { baseBranch: '' }, [B]: { baseBranch: '' } });
    expect(folderBlock({ ...draft, folders: {} }, settings, A, view).baseBranch).toBe('');
  });

  test('make the patch of the highest concurrency and the Gantt switch', () => {
    const settings = settingsOf();
    const base = draftOf(settings, [A]);
    expect(settingsPatch(base, { ...base, maxConcurrency: '12', gantt: false }, settings)).toEqual({ maxConcurrency: 12, gantt: false });
    expect(settingsPatch(base, { ...base, maxConcurrency: '' }, settings)).toEqual({});
  });

  test('a default folder cleared is sent as blank', () => {
    const settings = settingsOf({ defaultFolder: B });
    const base = draftOf(settings, [A, B]);
    expect(settingsPatch(base, { ...base, defaultFolder: '' }, settings)).toEqual({ defaultFolder: '' });
  });

  test('the machine room goes whole, a blank field keeps the stored number, and with none stored a lone number waits', () => {
    const held = settingsOf({ resources: { maxLoadPerCpu: 2, minFreeMemoryMb: 1024 } });
    const base = draftOf(held, [A]);
    expect(settingsPatch(base, { ...base, maxLoadPerCpu: '3' }, held)).toEqual({ resources: { maxLoadPerCpu: 3, minFreeMemoryMb: 1024 } });
    expect(settingsPatch(base, { ...base, minFreeMemoryMb: '', maxLoadPerCpu: '4' }, held)).toEqual({ resources: { maxLoadPerCpu: 4, minFreeMemoryMb: 1024 } });
    expect(settingsPatch(base, { ...base, maxLoadPerCpu: '', minFreeMemoryMb: '2' }, held)).toEqual({ resources: { maxLoadPerCpu: 2, minFreeMemoryMb: 2 } });
    const none = storedSettingsOf();
    const blank = draftOf(none, [A]);
    expect(settingsPatch(blank, { ...blank, maxLoadPerCpu: '1' }, none)).toEqual({});
    expect(settingsPatch(blank, { ...blank, minFreeMemoryMb: '9' }, none)).toEqual({});
    expect(settingsPatch(blank, { ...blank, maxLoadPerCpu: '1', minFreeMemoryMb: '9' }, none)).toEqual({ resources: { maxLoadPerCpu: 1, minFreeMemoryMb: 9 } });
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
    expect(patch({ concurrency: '2', maxRounds: '5', dailyJobs: '9', quotaPausePercent: '50', runWithoutQuota: true })).toEqual({ concurrency: 2, maxRounds: 5, dailyJobs: 9, quotaPausePercent: 50, runWithoutQuota: true });
  });

  test('a blank or a word in a number box, and a blank label, change nothing', () => {
    expect(patch({ concurrency: '', maxRounds: 'many', issueLabel: '  ', defaultFolder: '' })).toEqual({});
  });

  test('a comma is a decimal point, as a phone keyboard types it in many languages', () => {
    expect(patch({ judgeUsd: '0,5', buildUsd: '3,5' })).toEqual({ budgets: { judgeUsd: 0.5, buildUsd: 3.5 } });
    expect(patch({ maxLoadPerCpu: '0,9', minFreeMemoryMb: '2048' })).toEqual({ resources: { maxLoadPerCpu: 0.9, minFreeMemoryMb: 2048 } });
    expect(patch({ judgeUsd: '1,2,3', buildUsd: '3' })).toEqual({});
  });

  test('the fields a save leaves as they were are the blank ones and the ones that are no number, never a number with a comma', () => {
    const full = draftOf(settingsOf({ resources: { maxLoadPerCpu: 0.8, minFreeMemoryMb: 1024 } }), [A]);
    expect(blankFields({ ...full, judgeUsd: '0,5', buildUsd: ' 3 ', hoursFrom: '9' })).toEqual([]);
    expect(blankFields({ ...full, issueLabel: ' ', concurrency: '', dailyJobs: 'many', judgeUsd: '1,2,3' })).toEqual(['Issue label', 'Concurrency', 'Daily jobs', 'Judge budget']);
    expect(blankFields({ ...full, anyHours: false, hoursFrom: '9', hoursTo: 'late' })).toEqual(['Hours']);
    expect(blankFields({ ...full, anyHours: false, hoursFrom: '', hoursTo: '18' })).toEqual(['Hours']);
    expect(blankFields({ ...full, anyHours: true, hoursFrom: '', hoursTo: 'late' })).toEqual([]);
  });

  test('the models and the budgets', () => {
    expect(patch({ models: { ...base.models, build: 'opus' } })).toEqual({ models: { ...settings.models, build: 'opus' } });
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
  test("is the draft's, or what the settings hold for a folder the draft was made without", () => {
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

describe('rebase of a field that holds a value for each of several parts', () => {
  const was = settingsOf({ providers: { spec: 'codex', build: 'codex' }, providerModels: { spec: 'gpt-5.5' } });
  const saved = draftOf(was, [A, B]);

  test('the models the user did not change follow the stored ones, so a change made elsewhere is not undone', () => {
    const form = { saved, draft: { ...saved, models: { ...saved.models, build: 'fable' as const } } };
    const fresh = draftOf(settingsOf({ models: { ...was.models, intake: 'haiku' } }), [A, B]);
    const next = rebase(form, fresh);
    expect(next.draft.models).toEqual({ ...was.models, intake: 'haiku', build: 'fable' });
    expect(settingsPatch(next.saved, next.draft, settingsOf())).toEqual({ models: { ...was.models, intake: 'haiku', build: 'fable' } });
  });

  test('the stage a user took off Codex stays off, the one they gave a model stays, and the others follow the stored ones', () => {
    const form = { saved, draft: { ...saved, providers: { spec: 'codex' as const }, providerModels: { spec: 'gpt-5.5', build: 'gpt-6.2-sol' } } };
    const fresh = draftOf(settingsOf({ providers: { spec: 'codex', build: 'codex', review: 'codex' }, providerModels: { spec: 'gpt-6-luna' } }), [A, B]);
    const next = rebase(form, fresh);
    expect(next.draft.providers).toEqual({ spec: 'codex', review: 'codex' });
    expect(next.draft.providerModels).toEqual({ spec: 'gpt-6-luna', build: 'gpt-6.2-sol' });
  });

  test('a folder keeps the fields the user changed and takes the others from the stored block', () => {
    const edited = { ...folderDraftOf(was, A), checkCommand: 'npm test' };
    const form = { saved, draft: { ...saved, folders: { ...saved.folders, [A]: edited } } };
    const held = { ...defaultFolderSettings(), baseBranch: 'trunk', setupCommand: 'npm ci' };
    const next = rebase(form, draftOf(settingsOf({ folders: { [A]: held } }), [A, B]));
    expect(next.draft.folders[A]).toMatchObject({ checkCommand: 'npm test', baseBranch: 'trunk', setupCommand: 'npm ci' });
    // A folder the form did not have yet comes as it is stored.
    const another = rebase({ saved, draft: { ...saved, folders: { ...saved.folders, '/work/new': edited } } }, draftOf(settingsOf({ folders: { [A]: held } }), [A, B, '/work/new']));
    expect(another.draft.folders['/work/new']).toMatchObject({ checkCommand: 'npm test' });
  });
});

describe('the providers of the stages', () => {
  test('are read from the settings, none when the settings hold none', () => {
    expect(draftOf(settingsOf(), [A])).toMatchObject({ providers: {}, providerModels: {} });
    const draft = draftOf(settingsOf({ providers: { spec: 'codex' }, providerModels: { spec: 'gpt-5.5' } }), [A]);
    expect(draft).toMatchObject({ providers: { spec: 'codex' }, providerModels: { spec: 'gpt-5.5' } });
  });

  test('make a patch only when they changed, whatever the order the stages were set in', () => {
    const saved = draftOf(settingsOf({ providers: { spec: 'codex', intake: 'codex' } }), [A]);
    expect(settingsPatch(saved, { ...saved, providers: { intake: 'codex', spec: 'codex' } }, settingsOf())).toEqual({});
    expect(settingsPatch(saved, { ...saved, providers: { spec: 'codex' }, providerModels: { spec: 'gpt-5.5' } }, settingsOf())).toEqual({
      providers: { spec: 'codex' },
      providerModels: { spec: 'gpt-5.5' },
    });
  });

  test('a stage taken back to Claude Code leaves the others', () => {
    const saved = draftOf(settingsOf({ providers: { spec: 'codex', build: 'codex' } }), [A]);
    expect(settingsPatch(saved, { ...saved, providers: { build: 'codex' } }, settingsOf())).toEqual({ providers: { build: 'codex' } });
  });
});

describe('the code graph of a folder', () => {
  test('is part of the folder block (off when the settings hold none), and is saved when it changes', () => {
    const held = { ...defaultFolderSettings(), worktreeGraph: true };
    const settings = settingsOf({ folders: { [A]: held } });
    const saved = draftOf(settings, [A]);
    expect(saved.folders).toMatchObject({ [A]: { worktreeGraph: true } });
    expect(draftOf(settingsOf(), [A]).folders).toMatchObject({ [A]: { worktreeGraph: false } });
    const off = { ...saved, folders: { [A]: { ...folderDraftOf(settings, A), worktreeGraph: false } } };
    expect(settingsPatch(saved, off, settings)).toMatchObject({ folders: { [A]: { worktreeGraph: false } } });
    expect(settingsPatch(saved, saved, settings)).toEqual({});
  });
});
