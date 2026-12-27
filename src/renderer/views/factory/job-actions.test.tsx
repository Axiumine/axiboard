// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { describe, expect, test } from 'vitest';
import { COMPOSERS, DRAWER_ACTION_LABELS, MODE_OF, OPEN_LABEL, ROW_ACTION_LABELS, SPEC_HELP, SPEC_LABELS, builtOnClaude, builtOnNote, drawerActions, factsOf, goneText, isSpecReview, questionOf, reasonOf, rejectedNote, rowActions, specToggleLabel, wordsOf } from '../../../../shared/src/factory-job-actions';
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

describe("the buttons of a job's panel", () => {
  test.each([
    [job({ stage: 'build' }), ['stop', 'feedback', 'reject']],
    [job({ stage: 'build', bare: true, hasWorktree: true }), ['stop', 'feedback', 'reject']],
    [job({ stage: 'build', bare: true }), ['stop', 'reject']],
    [job({ stage: 'review' }), ['stop', 'reject']],
    [job({ stage: 'needs-human', humanReason: 'error' }), ['stop', 'retry', 'feedback', 'reject']],
    [job({ stage: 'stopped', bare: true }), ['retry', 'reject']],
    [job({ stage: 'merged', bare: true }), []],
    [job({ stage: 'rejected', worktree: '/w' }), []],
  ])('%j offers %j', (one, expected) => expect(drawerActions(one)).toEqual(expected));

  test('a computer that takes no message for a builder at work is not offered one', () => {
    expect(drawerActions(job({ stage: 'build' }), { messages: false })).toEqual(['stop', 'reject']);
    expect(drawerActions(job({ stage: 'pr-ready' }), { messages: false })).toContain('feedback');
  });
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

  test('that it is no longer there to answer, for who opens it from a list read before', () => {
    const question = job({ stage: 'needs-info' });
    const spec = job({ humanReason: 'spec-review' });
    expect([goneText(undefined), goneText(undefined, 'answer')]).toEqual(['This job is no longer there.', 'This job is no longer there.']);
    expect([goneText(question), goneText(question, 'answer'), goneText(spec, 'spec')]).toEqual([null, null, null]);
    expect(goneText(spec, 'answer')).toMatch(/^This question is no longer open/);
    expect([goneText(question, 'spec'), goneText(job({ humanReason: 'error' }), 'spec')]).toEqual(Array(2).fill('This spec no longer waits for your approval.'));
  });
});

describe('the words on the buttons', () => {
  test('are the ones of the inbox and of the panel', () => {
    expect(ROW_ACTION_LABELS).toEqual({ answer: 'Answer', 'approve-spec': 'Approve spec', changes: 'Ask for changes', retry: 'Retry', feedback: 'Feedback', reject: 'Reject' });
    expect(DRAWER_ACTION_LABELS).toEqual({ stop: 'Stop', retry: 'Retry', feedback: 'Feedback', reject: 'Reject' });
    expect(OPEN_LABEL).toBe('Open');
  });

  test('a button that takes words opens its box of words', () => {
    expect(MODE_OF).toEqual({ answer: 'answer', changes: 'changes', feedback: 'feedback', reject: 'reject' });
  });

  test('what a person writes is what the engine takes', () => {
    expect(wordsOf('answer', 'yes')).toEqual({ op: 'answer', text: 'yes' });
    expect(wordsOf('reject', 'no')).toEqual({ op: 'reject', reason: 'no' });
    expect(wordsOf('feedback', 'more')).toEqual({ op: 'feedback', text: 'more' });
    expect(wordsOf('changes', 'less')).toEqual({ op: 'feedback', text: 'less' });
  });

  test('the spec has its words', () => {
    expect([specToggleLabel(false), specToggleLabel(true), SPEC_LABELS.missing]).toEqual(['Show the spec', 'Hide the spec', 'The spec is not there.']);
  });
});

describe('who built a job', () => {
  test('Claude Code is the builder unless the job says another', () => {
    expect(builtOnClaude({})).toBe(true);
    expect(builtOnClaude({ builderProvider: 'claude' })).toBe(true);
    expect(builtOnClaude({ builderProvider: 'codex' })).toBe(false);
    expect(builtOnNote({})).toBeNull();
    expect(builtOnNote({ builderProvider: 'codex' })).toBe('Built on Codex');
  });

  test('a rejected job tells why', () => {
    expect(rejectedNote({ stage: 'rejected', question: 'Too big' })).toBe('Rejected: Too big');
    expect(rejectedNote({ stage: 'rejected' })).toBeNull();
    expect(rejectedNote({ stage: 'build', question: 'Too big' })).toBeNull();
  });
});

describe('the facts of a job', () => {
  const base = { stage: 'build' as const, level: 'pr' as const, costUsd: 0.5 };

  test('are listed with what the job has', () => {
    expect(factsOf({ ...base, folder: '/work/app', branch: 'job/1', pr: { number: 4, url: 'https://x/4' } })).toEqual([
      { label: 'Stage', value: 'Build' },
      { label: 'Level', value: 'To the pull request' },
      { label: 'Folder', value: '/work/app', path: true },
      { label: 'Branch', value: 'job/1', path: true },
      { label: 'Pull request', value: 'PR #4', url: 'https://x/4' },
      { label: 'Cost', value: '$0.50' },
    ]);
  });

  test('leave out what the job has not, and read the pull request of the phone', () => {
    expect(factsOf(base).map((fact) => fact.label)).toEqual(['Stage', 'Level', 'Cost']);
    expect(factsOf({ ...base, prNumber: 7, prUrl: 'https://x/7' }).find((fact) => fact.label === 'Pull request')).toEqual({ label: 'Pull request', value: 'PR #7', url: 'https://x/7' });
    expect(factsOf({ ...base, prNumber: 7 }).find((fact) => fact.label === 'Pull request')).toEqual({ label: 'Pull request', value: 'PR #7' });
  });
});
