// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { describe, expect, it } from '@jest/globals';

import { draftOf } from '@axiboard/shared/factory-settings-draft';
import { defaultFactorySettings } from '@axiboard/shared/factory-settings';
import type { FactoryPreflight, FactorySettings, FolderView } from '@axiboard/shared/factory-types';
import { currentForm, defaultFolderChoices, editDraft, editFolder, folderFields, folderOf, preflightView, saveNotes, savePatch, savedForm, saveResultOf } from '../settings-model';

const settings = (over: Partial<FactorySettings> = {}): FactorySettings => ({ ...defaultFactorySettings(), enabled: true, ...over });
const view = (over: Partial<FolderView> = {}): FolderView => ({ path: '/r', baseBranch: 'develop', baseAuto: true, checkCommand: 'npm test', checkAuto: true, submodules: false, ...over });
const FOLDERS = ['/r', '/s'];

describe('the form', () => {
  it('starts from the settings, with a block for each folder', () => {
    const form = currentForm(null, settings(), FOLDERS, [view()]);
    expect(form.draft).toEqual(form.saved);
    expect(Object.keys(form.draft.folders)).toEqual(FOLDERS);
    expect(form.draft.concurrency).toBe('3');
  });

  it('keeps what the user typed when the stored settings change under it, and follows them for the rest', () => {
    const held = editDraft(currentForm(null, settings(), FOLDERS, []), { issueLabel: 'ship-it' });
    const next = currentForm(held, settings({ dailyJobs: 9 }), FOLDERS, []);
    expect(next.draft.issueLabel).toBe('ship-it');
    expect(next.draft.dailyJobs).toBe('9');
  });

  it('changes a field of the draft, and leaves what was saved as it was', () => {
    const form = currentForm(null, settings(), FOLDERS, []);
    const edited = editDraft(form, { concurrency: '5' });
    expect(edited.draft.concurrency).toBe('5');
    expect(edited.saved).toBe(form.saved);
  });

  it('changes a field of a folder, starting from what the settings hold for it', () => {
    const form = currentForm(null, settings(), FOLDERS, [view()]);
    const edited = editFolder(form, settings(), '/r', view(), { setupCommand: 'npm ci' });
    expect(folderOf(edited, settings(), '/r', view())).toMatchObject({ setupCommand: 'npm ci', baseBranch: '', checkCommand: '' });
    expect(folderOf(edited, settings(), '/s', undefined).setupCommand).toBe('');
  });

  it('makes the patch of what the user changed, and only that', () => {
    const form = currentForm(null, settings(), FOLDERS, []);
    expect(savePatch(form, settings())).toEqual({});
    expect(savePatch(editDraft(form, { concurrency: '5', trustedBots: 'sentry[bot], renovate[bot]' }), settings())).toEqual({
      concurrency: 5,
      trustedBots: ['sentry[bot]', 'renovate[bot]'],
    });
  });

  it('starts again from what the computer kept after a save', () => {
    const kept = settings({ concurrency: 2 });
    const form = savedForm(kept, FOLDERS, []);
    expect(form.draft.concurrency).toBe('2');
    expect(form.saved).toEqual(form.draft);
    expect(form.saved).toEqual(draftOf(kept, FOLDERS, []));
  });
});

describe('what a save did', () => {
  it('says the numbers the computer fitted to its limits, and the fields that were blank', () => {
    const before = settings({ concurrency: 5 });
    const draft = { ...draftOf(before, FOLDERS, []), issueLabel: ' ', concurrency: '40' };
    const result = saveResultOf({ concurrency: 40 }, draft, settings({ concurrency: 32 }), before);
    expect(result).toEqual({ left: ['Issue label'], adjusted: ['Concurrency 40 to 32'] });
    expect(saveNotes(result)).toEqual(['Saved', 'Changed to fit the limits: Concurrency 40 to 32.', 'Left as it was, because it was blank: Issue label.']);
  });

  it('says only that it saved when nothing was fitted or blank', () => {
    expect(saveNotes({ left: [], adjusted: [] })).toEqual(['Saved']);
  });
});

describe('the default folder', () => {
  it('offers the automatic choice, naming the folder the factory would pick, then each folder', () => {
    expect(defaultFolderChoices(FOLDERS, '/r')).toEqual([
      { key: '', label: 'Automatic: /r' },
      { key: '/r', label: '/r' },
      { key: '/s', label: '/s' },
    ]);
    expect(defaultFolderChoices(['/r'], null)[0]).toEqual({ key: '', label: 'Automatic' });
  });
});

describe('folderFields', () => {
  const draft = (over = {}) => ({ ...draftOf(settings(), ['/r'], [view()]).folders['/r']!, ...over });

  it('says what an empty base branch and an empty check command mean for this folder', () => {
    const fields = folderFields(draft(), view());
    expect(fields.baseHint).toBe('Automatic: develop, found in the repository. Type a branch to override it.');
    expect(fields.basePlaceholder).toBe('develop');
    expect(fields.checkPlaceholder).toBe('npm test');
    expect(fields.checkHint).toMatch(/Automatic: npm test, found in the repository\./);
  });

  it('says the plain rule once the user sets them', () => {
    const fields = folderFields(draft({ baseBranch: 'main', checkCommand: 'make' }), view());
    expect(fields.baseHint).toBe('The branch jobs start from and their pull requests go to. Empty means automatic.');
    expect(fields.basePlaceholder).toBe('');
    expect(fields.checkPlaceholder).toBe('');
  });

  it('lists the built-in protected paths apart, folded, with their count', () => {
    expect(folderFields(draft(), view({ builtInPaths: ['.github/**', '.env'] }))).toMatchObject({
      protectedHint: expect.stringMatching(/Your own paths, one per line/),
      builtIn: { title: 'Built-in paths, always on (2)', paths: ['.github/**', '.env'] },
    });
    expect(folderFields(draft(), view()).builtIn).toBeNull();
    expect(folderFields(draft(), undefined).protectedHint).toMatch(/^One per line/);
  });

  it('offers the two commit styles', () => {
    expect(folderFields(draft(), view()).commitStyles).toEqual([
      { key: 'conventional', label: 'Conventional (type(scope): subject)' },
      { key: 'free', label: 'Free' },
    ]);
  });
});

describe('preflightView', () => {
  const result = (over: Partial<FactoryPreflight> = {}): FactoryPreflight => ({
    ok: true,
    local: false,
    maxLevel: 'merge',
    repo: 'a/b',
    items: [
      { key: 'a', ok: true, text: 'The repository is clean' },
      { key: 'b', ok: false, blocking: false, text: 'No protection' },
      { key: 'c', ok: false, text: 'No check command' },
    ],
    ...over,
  });

  it('marks each finding as passed, a note or failed, and says how far jobs may go', () => {
    expect(preflightView(result())).toEqual({
      items: [
        { key: 'a', kind: 'ok', mark: '✓', text: 'The repository is clean' },
        { key: 'b', kind: 'note', mark: 'i', text: 'No protection' },
        { key: 'c', kind: 'failed', mark: '✗', text: 'No check command' },
      ],
      note: null,
      level: 'Highest level: Merge when approved',
    });
  });

  it('says what a folder with no GitHub remote means, and when no job can run', () => {
    const view = preflightView(result({ local: true, maxLevel: null }));
    expect(view.note).toBe('No GitHub remote: jobs end at a ready branch.');
    expect(view.level).toBe('No job can run here yet.');
  });
});
