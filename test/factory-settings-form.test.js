// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// shared/src/factory-settings-form.ts, which the phone and the terminal draw from.
const paths = require('../testing/paths');
const assert = require('node:assert/strict');
const { describe, it } = require('node:test');
const { draftOf } = require(paths.file('shared/src/factory-settings-draft'));
const { defaultFactorySettings } = require(paths.file('shared/src/factory-settings'));
const { currentForm, defaultFolderChoices, editDraft, folderEdited, folderFields, folderOf, preflightView, saveNotes, savePatch, savedForm, saveResultOf } = require(paths.file('shared/src/factory-settings-form'));

const editFolder = (...[form, settings, folder, view, patch]) => folderEdited(form, settings, { folder, view, patch });

const settings = (over = {}) => ({ ...defaultFactorySettings(), enabled: true, ...over });
const view = (over = {}) => ({ path: '/r', baseBranch: 'develop', baseAuto: true, checkCommand: 'npm test', checkAuto: true, submodules: false, ...over });
const FOLDERS = ['/r', '/s'];
describe('the form', () => {
  it('starts from the settings, with a block for each folder', () => {
    const form = currentForm(null, settings(), FOLDERS, [view()]);
    assert.deepStrictEqual(form.draft, form.saved);
    assert.deepStrictEqual(Object.keys(form.draft.folders), FOLDERS);
    assert.strictEqual(form.draft.concurrency, '3');
  });
  it('keeps what the user typed when the stored settings change under it, and follows them for the rest', () => {
    const held = editDraft(currentForm(null, settings(), FOLDERS, []), { issueLabel: 'ship-it' });
    const next = currentForm(held, settings({ dailyJobs: 9 }), FOLDERS, []);
    assert.strictEqual(next.draft.issueLabel, 'ship-it');
    assert.strictEqual(next.draft.dailyJobs, '9');
  });
  it('changes a field of the draft, and leaves what was saved as it was', () => {
    const form = currentForm(null, settings(), FOLDERS, []);
    const edited = editDraft(form, { concurrency: '5' });
    assert.strictEqual(edited.draft.concurrency, '5');
    assert.strictEqual(edited.saved, form.saved);
  });
  it('changes a field of a folder, starting from what the settings hold for it', () => {
    const form = currentForm(null, settings(), FOLDERS, [view()]);
    const edited = editFolder(form, settings(), '/r', view(), { setupCommand: 'npm ci' });
    assert.partialDeepStrictEqual(folderOf(edited, settings(), '/r', view()), { setupCommand: 'npm ci', baseBranch: '', checkCommand: '' });
    assert.strictEqual(folderOf(edited, settings(), '/s', undefined).setupCommand, '');
  });
  it('makes the patch of what the user changed, and only that', () => {
    const form = currentForm(null, settings(), FOLDERS, []);
    assert.deepStrictEqual(savePatch(form, settings()), {});
    assert.deepStrictEqual(savePatch(editDraft(form, { concurrency: '5', trustedBots: 'sentry[bot], renovate[bot]' }), settings()), {
      concurrency: 5,
      trustedBots: ['sentry[bot]', 'renovate[bot]'],
    });
  });
  it('starts again from what the computer kept after a save', () => {
    const kept = settings({ concurrency: 2 });
    const form = savedForm(kept, FOLDERS, []);
    assert.strictEqual(form.draft.concurrency, '2');
    assert.deepStrictEqual(form.saved, form.draft);
    assert.deepStrictEqual(form.saved, draftOf(kept, FOLDERS, []));
  });
});
describe('what a save did', () => {
  it('says the numbers the computer fitted to its limits, and the fields that were blank', () => {
    const before = settings({ concurrency: 5 });
    const draft = { ...draftOf(before, FOLDERS, []), issueLabel: ' ', concurrency: '40' };
    const result = saveResultOf({ concurrency: 40 }, draft, settings({ concurrency: 32 }), before);
    assert.deepStrictEqual(result, { left: ['Issue label'], adjusted: ['Concurrency 40 to 32'] });
    assert.deepStrictEqual(saveNotes(result), ['Saved', 'Changed to fit the limits: Concurrency 40 to 32.', 'Left as it was, because it was blank: Issue label.']);
  });
  it('says only that it saved when nothing was fitted or blank', () => {
    assert.deepStrictEqual(saveNotes({ left: [], adjusted: [] }), ['Saved']);
  });
});
describe('the default folder', () => {
  it('offers the automatic choice, naming the folder the factory would pick, then each folder', () => {
    assert.deepStrictEqual(defaultFolderChoices(FOLDERS, '/r'), [
      { key: '', label: 'Automatic: /r' },
      { key: '/r', label: '/r' },
      { key: '/s', label: '/s' },
    ]);
    assert.deepStrictEqual(defaultFolderChoices(['/r'], null)[0], { key: '', label: 'Automatic' });
  });
});
describe('folderFields', () => {
  const draft = (over = {}) => ({ ...draftOf(settings(), ['/r'], [view()]).folders['/r'], ...over });
  it('says what an empty base branch and an empty check command mean for this folder', () => {
    const fields = folderFields(draft(), view());
    assert.strictEqual(fields.baseHint, 'Automatic: develop, found in the repository. Type a branch to override it.');
    assert.strictEqual(fields.basePlaceholder, 'develop');
    assert.strictEqual(fields.checkPlaceholder, 'npm test');
    assert.match(fields.checkHint, /Automatic: npm test, found in the repository\./);
  });
  it('says the plain rule once the user sets them', () => {
    const fields = folderFields(draft({ baseBranch: 'main', checkCommand: 'make' }), view());
    assert.strictEqual(fields.baseHint, 'The branch jobs start from and their pull requests go to. Empty means automatic.');
    assert.strictEqual(fields.basePlaceholder, '');
    assert.strictEqual(fields.checkPlaceholder, '');
  });
  it('lists the built-in protected paths apart, folded, with their count', () => {
    const fields = folderFields(draft(), view({ builtInPaths: ['.github/**', '.env'] }));
    assert.match(fields.protectedHint, /Your own paths, one per line/);
    assert.partialDeepStrictEqual(fields, {
      builtIn: { title: 'Built-in paths, always on (2)', paths: ['.github/**', '.env'] },
    });
    assert.strictEqual(folderFields(draft(), view()).builtIn, null);
    assert.match(folderFields(draft(), undefined).protectedHint, /^One per line/);
  });
  it('offers the two commit styles', () => {
    assert.deepStrictEqual(folderFields(draft(), view()).commitStyles, [
      { key: 'conventional', label: 'Conventional (type(scope): subject)' },
      { key: 'free', label: 'Free' },
    ]);
  });
});
describe('preflightView', () => {
  const result = (over = {}) => ({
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
    assert.deepStrictEqual(preflightView(result()), {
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
    assert.strictEqual(view.note, 'No GitHub remote: jobs end at a ready branch.');
    assert.strictEqual(view.level, 'No job can run here yet.');
  });
});
