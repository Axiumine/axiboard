// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
const { beforeEach, describe, it } = require('node:test');
const { expect } = require('@playwright/test');
const { canCommitWith, clearCommitDraft, commitDoneText, commitDraft, commitErrorText, commitOutcome, expectedBranch, MAX_MESSAGE, pullError, setCommitDraft } = require('../shared/src/git-commit.ts');

describe('the branch the computer checks', () => {
  it('is the one shown, or HEAD when detached', () => {
    expect(expectedBranch({ branch: 'main' })).toBe('main');
    expect(expectedBranch({ branch: 'feature/a-b', detached: false })).toBe('feature/a-b');
    expect(expectedBranch({ detached: true, branch: 'main' })).toBe('HEAD');
    expect(expectedBranch({ detached: true })).toBe('HEAD');
  });

  it('is HEAD when no branch is known, so a checkout the phone does not know of is refused', () => {
    expect(expectedBranch({})).toBe('HEAD');
  });
});

describe('a commit message', () => {
  it("needs something besides blanks, within the computer's limit", () => {
    expect(canCommitWith('Fix the build')).toBe(true);
    expect(canCommitWith('')).toBe(false);
    expect(canCommitWith(' \n\t ')).toBe(false);
    expect(canCommitWith('x'.repeat(MAX_MESSAGE))).toBe(true);
    expect(canCommitWith('x'.repeat(MAX_MESSAGE + 1))).toBe(false);
  });
});

describe('the draft of a message', () => {
  beforeEach(() => {
    clearCommitDraft('p1', '/work/app');
    clearCommitDraft('p1', '/work/lib');
    clearCommitDraft('p2', '/work/app');
  });

  it('is kept per project and repository, so closing and opening again finds the text', () => {
    expect(commitDraft('p1', '/work/app')).toBe('');
    setCommitDraft('p1', '/work/app', 'Fix the\n\nbuild');
    expect(commitDraft('p1', '/work/app')).toBe('Fix the\n\nbuild');
    expect(commitDraft('p1', '/work/lib')).toBe('');
    expect(commitDraft('p2', '/work/app')).toBe('');
  });

  it('is forgotten when cleared or emptied', () => {
    setCommitDraft('p1', '/work/app', 'text');
    setCommitDraft('p1', '/work/app', '');
    expect(commitDraft('p1', '/work/app')).toBe('');
    setCommitDraft('p1', '/work/app', 'text');
    clearCommitDraft('p1', '/work/app');
    expect(commitDraft('p1', '/work/app')).toBe('');
  });
});

describe('the answer of a commit', () => {
  it('is ok with the new commit', () => {
    expect(commitOutcome({ ok: true, hash: 'a'.repeat(40), branch: 'main' })).toEqual({ ok: true, hash: 'a'.repeat(40) });
    expect(commitOutcome({ ok: true })).toEqual({ ok: true });
  });

  it('says why it did not go through', () => {
    expect(commitOutcome({ error: 'The branch changed' })).toEqual({ ok: false, error: 'The branch changed' });
    expect(commitOutcome({ ok: false })).toEqual({ ok: false, error: 'Git could not commit' });
    expect(commitOutcome(null)).toEqual({ ok: false, error: 'Git could not commit' });
    expect(commitOutcome({})).toEqual({ ok: false, error: 'Git could not commit' });
  });
});

describe('the answer of a pull', () => {
  it('is no error when it went through', () => {
    expect(pullError({ ok: true, branch: 'main', upstream: 'origin/main' })).toBeNull();
    expect(pullError({})).toBeNull();
  });

  it("is the computer's message otherwise", () => {
    expect(pullError({ error: 'Not possible to fast-forward' })).toBe('Not possible to fast-forward');
    expect(pullError({ ok: false })).toBe('Git could not pull');
    expect(pullError(undefined)).toBe('Git could not pull');
  });
});

describe('the answer of a pull', () => {
  it('is nothing when it went through, else why not', () => {
    expect(pullError({ ok: true })).toBeNull();
    expect(pullError({})).toBeNull();
    expect(pullError({ error: 'Diverged' })).toBe('Diverged');
    expect(pullError({ ok: false })).toBe('Git could not pull');
    expect(pullError(undefined)).toBe('Git could not pull');
  });
});

describe('what is said of a commit', () => {
  it('names why it did not go through', () => {
    expect(commitErrorText('')).toBe('Git could not commit.');
    expect(commitErrorText('git-graph: "commitStaged" was cancelled')).toBe('The commit was cancelled.');
    expect(commitErrorText('git-graph: "commitStaged" timed out')).toBe('The commit took too long and was stopped: a hook may be stuck.');
  });

  it('names the new commit, where it went and its first line', () => {
    expect(commitDoneText({ hash: 'abcdef123456', branch: 'main' }, '\n fix \n')).toBe('Committed abcdef12 to main: fix');
    expect(commitDoneText({}, 'x'.repeat(80))).toBe(`Committed  (detached HEAD): ${'x'.repeat(71)}…`);
    expect(commitDoneText({}, '')).toBe('Committed  (detached HEAD): ');
  });
});
