// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { describe, expect, it } from '@jest/globals';

import { detailOf, detailRequest, fileView, namesView, runRows, takesMessages } from '../job-model';
import { makeJob } from '../testing/jobs';

const claude = { stage: 'spec', provider: 'claude' as const, model: 'opus', costUsd: 0.5, at: '2026-12-18T10:00:00Z' };
const codex = { stage: 'build', provider: 'codex' as const, model: 'gpt', costUsd: 0, costNotMeasured: true as const, tokens: { input: 1500, output: 120 }, at: '2026-12-18T10:30:00Z' };

describe('the runs of a job', () => {
  it('say who ran each stage, on which model, and what it cost, "not measured" for a provider that reports none', () => {
    expect(runRows(makeJob({ runs: [claude, { ...codex }, { ...claude, stage: 'review', at: 'x', costEstimated: true }] }))).toEqual([
      { key: '2026-12-18T10:00:00Z:spec', stage: 'spec', provider: 'Claude Code', model: 'opus', cost: '$0.50', at: '2026-12-18T10:00:00Z' },
      { key: '2026-12-18T10:30:00Z:build', stage: 'build', provider: 'Codex', model: 'gpt', cost: 'not measured (1.5k in, 120 out)', at: '2026-12-18T10:30:00Z' },
      { key: 'x:review', stage: 'review', provider: 'Claude Code', model: 'opus', cost: '$0.50 (estimate)', at: 'x' },
    ]);
  });

  it('are none for a job that has not got the field', () => {
    expect(runRows(makeJob())).toEqual([]);
  });
});

describe('the screen of a job', () => {
  it('has its facts, runs and the buttons that fit it', () => {
    const detail = detailOf(makeJob({ stage: 'needs-human', humanReason: 'error', hasWorktree: true, folder: '/work/app', branch: 'job/1', builderSessionId: 's1' }));
    expect(detail.title).toBe('Add the thing');
    expect(detail.facts.map((fact) => fact.label)).toEqual(['Stage', 'Level', 'Folder', 'Branch', 'Cost']);
    expect(detail.buttons).toEqual([
      { action: 'stop', label: 'Stop', mode: null },
      { action: 'retry', label: 'Retry', mode: null },
      { action: 'feedback', label: 'Feedback', mode: 'feedback' },
      { action: 'reject', label: 'Reject', mode: 'reject' },
    ]);
    expect(detail).toMatchObject({ rejected: null, merge: null, sessionId: 's1', builtOn: null });
  });

  it('opens the session of a builder that is Claude Code, and names another provider instead', () => {
    expect(detailOf(makeJob({ builderProvider: 'claude', builderSessionId: 's1' })).sessionId).toBe('s1');
    expect(detailOf(makeJob({ builderProvider: 'claude' })).sessionId).toBeNull();
    expect(detailOf(makeJob({ builderProvider: 'codex', builderSessionId: 's1' }))).toMatchObject({ sessionId: null, builtOn: 'Built on Codex' });
  });

  it('says why a job was rejected, and how to merge a branch by hand', () => {
    expect(detailOf(makeJob({ stage: 'rejected', question: 'Too big' })).rejected).toBe('Rejected: Too big');
    expect(detailOf(makeJob({ stage: 'pr-ready', branch: 'job/1', baseBranch: 'main' })).merge?.command).toBe('git merge --no-ff job/1');
  });
});

describe("what a button of the job's screen sends", () => {
  it('is a request for Stop and Retry, and words first for the others', () => {
    const job = makeJob({ id: 'j', stage: 'build' });
    expect(detailRequest(job, 'stop')).toEqual({ op: 'job', jobId: 'j', action: { op: 'stop' }, stage: 'build' });
    expect(detailRequest(job, 'retry')).toEqual({ op: 'job', jobId: 'j', action: { op: 'retry' }, stage: 'build' });
    expect(detailRequest(job, 'feedback')).toBeNull();
    expect(detailRequest(job, 'reject')).toBeNull();
  });
});

describe('the files of a job', () => {
  it('lists the names, or says why it cannot', () => {
    expect(namesView(null)).toEqual({ kind: 'note', text: 'Loading…', error: false });
    expect(namesView({ error: 'No' })).toEqual({ kind: 'note', text: 'No', error: true });
    expect(namesView({ names: [], text: null })).toEqual({ kind: 'note', text: 'No files yet.', error: false });
    expect(namesView({ names: ['spec.md'], text: null })).toEqual({ kind: 'names', names: ['spec.md'] });
  });

  it('shows a file as Markdown for a .md file and as text for the others, with a note when it was cut', () => {
    expect(fileView('spec.md', null)).toEqual({ kind: 'note', text: 'Loading…', error: false });
    expect(fileView('spec.md', { error: 'No' })).toEqual({ kind: 'note', text: 'No', error: true });
    expect(fileView('spec.md', { names: [], text: null })).toEqual({ kind: 'note', text: 'This file is not there.', error: false });
    expect(fileView('spec.md', { names: [], text: null }, 'The spec is not there.')).toMatchObject({ text: 'The spec is not there.' });
    expect(fileView('spec.md', { names: [], text: '# Spec' })).toEqual({ kind: 'text', text: '# Spec', markdown: true, cut: null });
    expect(fileView('diff.patch', { names: [], text: '+a', truncated: true })).toEqual({ kind: 'text', text: '+a', markdown: false, cut: '…(cut: the end of the file is on the computer)' });
  });
});

describe('a message to a builder at work', () => {
  const building = makeJob({ stage: 'build', hasWorktree: true });
  const actions = (messages: boolean) => detailOf(building, messages).buttons.map(({ action }) => action);

  it('is offered only for a computer that takes it, which one with rules in its settings does', () => {
    expect(actions(true)).toEqual(['stop', 'feedback', 'reject']);
    expect(actions(false)).toEqual(['stop', 'reject']);
    expect(takesMessages({})).toBe(false);
  });
});
