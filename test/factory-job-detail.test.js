// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// shared/src/factory-job-detail.ts, which the phone and the terminal draw from.
const paths = require('../testing/paths');
const assert = require('node:assert/strict');
const { describe, it } = require('node:test');
const { detailOf, detailRequest, fileView, namesView, runRows, takesMessages } = require(paths.file('shared/src/factory-job-detail'));
const { makeJob } = require('../testing/factory-jobs');

const claude = { stage: 'spec', provider: 'claude', model: 'opus', costUsd: 0.5, at: '2026-12-18T10:00:00Z' };
const codex = { stage: 'build', provider: 'codex', model: 'gpt', costUsd: 0, costNotMeasured: true, tokens: { input: 1500, output: 120 }, at: '2026-12-18T10:30:00Z' };
describe('the runs of a job', () => {
  it('say who ran each stage, on which model, and what it cost, "not measured" for a provider that reports none', () => {
    assert.deepStrictEqual(runRows(makeJob({ runs: [claude, { ...codex }, { ...claude, stage: 'review', at: 'x', costEstimated: true }] })), [
      { key: '2026-12-18T10:00:00Z:spec', stage: 'spec', provider: 'Claude Code', model: 'opus', cost: '$0.50', at: '2026-12-18T10:00:00Z' },
      { key: '2026-12-18T10:30:00Z:build', stage: 'build', provider: 'Codex', model: 'gpt', cost: 'not measured (1.5k in, 120 out)', at: '2026-12-18T10:30:00Z' },
      { key: 'x:review', stage: 'review', provider: 'Claude Code', model: 'opus', cost: '$0.50 (estimate)', at: 'x' },
    ]);
  });
  it('are none for a job that has not got the field', () => {
    assert.deepStrictEqual(runRows(makeJob()), []);
  });
});
describe('the screen of a job', () => {
  it('has its facts, runs and the buttons that fit it', () => {
    const detail = detailOf(makeJob({ stage: 'needs-human', humanReason: 'error', hasWorktree: true, folder: '/work/app', branch: 'job/1', builderSessionId: 's1' }));
    assert.strictEqual(detail.title, 'Add the thing');
    assert.deepStrictEqual(
      detail.facts.map((fact) => fact.label),
      ['Stage', 'Level', 'Folder', 'Branch', 'Cost'],
    );
    assert.deepStrictEqual(detail.buttons, [
      { action: 'stop', label: 'Stop', mode: null },
      { action: 'retry', label: 'Retry', mode: null },
      { action: 'feedback', label: 'Feedback', mode: 'feedback' },
      { action: 'reject', label: 'Reject', mode: 'reject' },
    ]);
    assert.partialDeepStrictEqual(detail, { rejected: null, merge: null, sessionId: 's1', builtOn: null });
  });
  it('opens the session of a builder that is Claude Code, and names another provider instead', () => {
    assert.strictEqual(detailOf(makeJob({ builderProvider: 'claude', builderSessionId: 's1' })).sessionId, 's1');
    assert.strictEqual(detailOf(makeJob({ builderProvider: 'claude' })).sessionId, null);
    assert.partialDeepStrictEqual(detailOf(makeJob({ builderProvider: 'codex', builderSessionId: 's1' })), { sessionId: null, builtOn: 'Built on Codex' });
  });
  it('says why a job was rejected, and how to merge a branch by hand', () => {
    assert.strictEqual(detailOf(makeJob({ stage: 'rejected', question: 'Too big' })).rejected, 'Rejected: Too big');
    assert.strictEqual(detailOf(makeJob({ stage: 'pr-ready', branch: 'job/1', baseBranch: 'main' })).merge?.command, 'git merge --no-ff job/1');
  });
});
describe("what a button of the job's screen sends", () => {
  it('is a request for Stop and Retry, and words first for the others', () => {
    const job = makeJob({ id: 'j', stage: 'build' });
    assert.deepStrictEqual(detailRequest(job, 'stop'), { op: 'job', jobId: 'j', action: { op: 'stop' }, stage: 'build' });
    assert.deepStrictEqual(detailRequest(job, 'retry'), { op: 'job', jobId: 'j', action: { op: 'retry' }, stage: 'build' });
    assert.strictEqual(detailRequest(job, 'feedback'), null);
    assert.strictEqual(detailRequest(job, 'reject'), null);
  });
});
describe('the files of a job', () => {
  it('lists the names, or says why it cannot', () => {
    assert.deepStrictEqual(namesView(null), { kind: 'note', text: 'Loading…', error: false });
    assert.deepStrictEqual(namesView({ error: 'No' }), { kind: 'note', text: 'No', error: true });
    assert.deepStrictEqual(namesView({ names: [], text: null }), { kind: 'note', text: 'No files yet.', error: false });
    assert.deepStrictEqual(namesView({ names: ['spec.md'], text: null }), { kind: 'names', names: ['spec.md'] });
  });
  it('shows a file as Markdown for a .md file and as text for the others, with a note when it was cut', () => {
    assert.deepStrictEqual(fileView('spec.md', null), { kind: 'note', text: 'Loading…', error: false });
    assert.deepStrictEqual(fileView('spec.md', { error: 'No' }), { kind: 'note', text: 'No', error: true });
    assert.deepStrictEqual(fileView('spec.md', { names: [], text: null }), { kind: 'note', text: 'This file is not there.', error: false });
    assert.partialDeepStrictEqual(fileView('spec.md', { names: [], text: null }, 'The spec is not there.'), { text: 'The spec is not there.' });
    assert.deepStrictEqual(fileView('spec.md', { names: [], text: '# Spec' }), { kind: 'text', text: '# Spec', markdown: true, cut: null });
    assert.deepStrictEqual(fileView('diff.patch', { names: [], text: '+a', truncated: true }), { kind: 'text', text: '+a', markdown: false, cut: '…(cut: the end of the file is on the computer)' });
  });
});
describe('a message to a builder at work', () => {
  const building = makeJob({ stage: 'build', hasWorktree: true });
  const actions = (messages) => detailOf(building, messages).buttons.map(({ action }) => action);
  it('is offered only for a computer that takes it, which one with rules in its settings does', () => {
    assert.deepStrictEqual(actions(true), ['stop', 'feedback', 'reject']);
    assert.deepStrictEqual(actions(false), ['stop', 'reject']);
    assert.strictEqual(takesMessages({}), false);
  });
});

describe('whether the computer takes messages', () => {
  it('is told by the rules of its settings', () => {
    assert.strictEqual(takesMessages({ settings: {} }), false);
    assert.strictEqual(takesMessages({ settings: { rules: {} } }), true);
  });
});
