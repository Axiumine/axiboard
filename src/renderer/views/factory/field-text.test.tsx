// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { describe, expect, test } from 'vitest';
import {
  CHECK_RULE, COMMIT_STYLE_OPTIONS, FIELD_LIMITS, FIELD_TEXT, SWITCH_TEXT, automaticText, baseHint, blankNote, builtInOf, builtInTitle, checkHint, concurrencyHint, foundBase, foundCheck, limitsText,
  preflightKind, preflightLevelText, protectedHint,
} from '../../../../shared/src/factory-field-text';
import type { FolderView } from '../../../common/factory/types';

const view = (over: Partial<FolderView> = {}): FolderView => ({ path: '/r', baseBranch: 'develop', baseAuto: true, checkCommand: 'npm test', checkAuto: true, submodules: false, ...over });

describe('the words of the form', () => {
  test('every field has a label, and the limits say their range', () => {
    expect(Object.values(FIELD_TEXT).every(field => field.label.length > 0)).toBe(true);
    expect(FIELD_TEXT.maxRounds.hint).toContain(`${FIELD_LIMITS.maxRounds.min}-${FIELD_LIMITS.maxRounds.max}`);
    expect(limitsText(1, 5, 1)).toBe('1 to 5, whole numbers');
    expect(limitsText(0.1, 4, 0.1)).toBe('0.1 to 4');
    expect(concurrencyHint(6)).toBe('Jobs that run at once (1-6).');
    expect(automaticText(null)).toBe('Automatic');
    expect(automaticText('/r')).toBe('Automatic: /r');
    expect(SWITCH_TEXT.gantt).toBe('Offer the Gantt view');
    expect(COMMIT_STYLE_OPTIONS.map(option => option.value)).toEqual(['conventional', 'free']);
  });

  test('a save that left blank fields says which', () => {
    expect(blankNote(['Max rounds'])).toBe('Left as it was, because it was blank: Max rounds.');
    expect(blankNote(['Max rounds', 'Hours'])).toBe('Left as they were, because they were blank: Max rounds, Hours.');
  });
});

describe('what an empty field means in a folder', () => {
  test('an empty base branch is the one the factory found, else the plain rule', () => {
    expect(foundBase({ baseBranch: '', checkCommand: '' }, view())).toBe('develop');
    expect(baseHint({ baseBranch: '', checkCommand: '' }, view())).toBe('Automatic: develop, found in the repository. Type a branch to override it.');
    expect(foundBase({ baseBranch: 'main', checkCommand: '' }, view())).toBe('');
    expect(foundBase({ baseBranch: '', checkCommand: '' }, undefined)).toBe('');
    expect(baseHint({ baseBranch: 'main', checkCommand: '' }, view({ baseAuto: false }))).toBe('The branch jobs start from and their pull requests go to. Empty means automatic.');
  });

  test('an empty check command is the one found, that none was found, or the plain rule', () => {
    expect(foundCheck({ baseBranch: '', checkCommand: '' }, view())).toBe('npm test');
    expect(foundCheck({ baseBranch: '', checkCommand: 'make' }, view())).toBe('');
    expect(checkHint({ baseBranch: '', checkCommand: '' }, view())).toBe(`${CHECK_RULE} Automatic: npm test, found in the repository.`);
    expect(checkHint({ baseBranch: '', checkCommand: '' }, view({ checkCommand: '' }))).toBe(`${CHECK_RULE} No command was found in the repository: set one to run checks.`);
    expect(checkHint({ baseBranch: '', checkCommand: 'make' }, view())).toBe(`${CHECK_RULE} Empty means automatic.`);
    expect(checkHint({ baseBranch: '', checkCommand: '' }, undefined)).toBe(`${CHECK_RULE} Empty means automatic.`);
  });

  test('the protected paths say whether the built-in ones are listed apart', () => {
    expect(builtInOf(view({ builtInPaths: ['.github/**'] }))).toEqual(['.github/**']);
    expect(builtInOf(view())).toEqual([]);
    expect(builtInOf(undefined)).toEqual([]);
    expect(protectedHint(['.github/**'])).toContain('Your own paths');
    expect(protectedHint([])).toContain('One per line');
    expect(builtInTitle(3)).toBe('Built-in paths, always on (3)');
  });
});

describe('the check of a folder', () => {
  test('marks a finding as passed, a note or failed, and says how far jobs may go', () => {
    expect(preflightKind({ key: 'a', ok: true, text: 't' })).toBe('ok');
    expect(preflightKind({ key: 'a', ok: false, text: 't', blocking: false })).toBe('note');
    expect(preflightKind({ key: 'a', ok: false, text: 't' })).toBe('failed');
    expect(preflightLevelText(null, String)).toBe('No job can run here yet.');
    expect(preflightLevelText('pr', level => `<${level}>`)).toBe('Highest level: <pr>');
  });
});
