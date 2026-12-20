// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { describe, expect, test } from 'vitest';
import { COMPOSERS, SPEC_HELP, drawerActions, isSpecReview, questionOf, reasonOf, rowActions } from '../../../../shared/src/factory-job-actions';
import type { JobAsk } from '../../../../shared/src/factory-job-actions';

/** A job with a worktree, or with none (`bare`). */
const job = (over: Partial<JobAsk> & { bare?: true }): JobAsk => {
  const { bare, ...rest } = over;
  return { stage: 'needs-human', ...(bare ? {} : { worktree: '/w' }), ...rest };
};

describe('the buttons of the inbox', () => {
  test.each([
    [job({ stage: 'needs-info', bare: true }), ['answer', 'reject']],
    [job({ humanReason: 'spec-review' }), ['approve-spec', 'changes', 'reject']],
    [job({ humanReason: 'error' }), ['retry', 'feedback', 'reject']],
    [job({ humanReason: 'gate' }), ['feedback', 'reject']],
    [job({ humanReason: 'gate', bare: true }), ['reject']],
    [job({ stage: 'pr-ready', prNumber: 4 }), ['feedback', 'reject']],
    [job({ stage: 'pr-ready', bare: true, hasWorktree: true }), ['feedback', 'reject']],
  ])('%j offers %j', (one, expected) => expect(rowActions(one)).toEqual(expected));
});

describe('the buttons of a job\'s panel', () => {
  test.each([
    [job({ stage: 'build' }), ['stop', 'reject']],
    [job({ stage: 'needs-human', humanReason: 'error' }), ['stop', 'retry', 'feedback', 'reject']],
    [job({ stage: 'stopped', bare: true }), ['retry', 'reject']],
    [job({ stage: 'merged', bare: true }), []],
    [job({ stage: 'rejected', worktree: '/w' }), []],
  ])('%j offers %j', (one, expected) => expect(drawerActions(one)).toEqual(expected));
});

describe('what a job waiting for the user says', () => {
  test('why it waits', () => {
    expect(reasonOf(job({ stage: 'needs-info' }))).toBe('Question');
    expect(reasonOf(job({ stage: 'pr-ready', prNumber: 4 }))).toBe('Ready for review');
    expect(reasonOf(job({ stage: 'pr-ready' }))).toBe('Branch ready');
    expect(reasonOf(job({ humanReason: 'gate' }))).toBe('The checks still fail');
    expect(reasonOf(job({}))).toBe('Needs you');
  });

  test('what it asks', () => {
    expect(questionOf(job({ stage: 'pr-ready' }))).toBe('Ready for your review and merge.');
    expect(questionOf(job({ question: 'Which one?', error: 'x' }))).toBe('Which one?');
    expect(questionOf(job({ error: 'It failed.' }))).toBe('It failed.');
    expect(questionOf(job({}))).toBeUndefined();
  });

  test('spec review, and the words of each box', () => {
    expect(isSpecReview(job({ humanReason: 'spec-review' }))).toBe(true);
    expect(isSpecReview(job({ stage: 'needs-info', humanReason: 'spec-review' }))).toBe(false);
    expect(Object.keys(COMPOSERS)).toEqual(['answer', 'feedback', 'changes', 'reject']);
    expect(SPEC_HELP).toContain('written again');
  });
});
