// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// shared/src/factory-state-text.ts, which the phone and the terminal draw from.
const paths = require('../testing/paths');
const assert = require('node:assert/strict');
const { describe, it } = require('node:test');
const { LEVEL_LABELS, STOP_ALL, autopilotLine, canStopAll, pauseRequest, proposalConfirmation, stateLine } = require(paths.file('shared/src/factory-state-text'));
const { makeJob } = require('../testing/factory-jobs');

describe('requests', () => {
  it('pauses, resumes and stops all', () => {
    assert.deepStrictEqual(pauseRequest(true), { op: 'pause', on: true });
    assert.deepStrictEqual(pauseRequest(false), { op: 'pause', on: false });
    assert.deepStrictEqual(STOP_ALL, { op: 'stop-all' });
  });
  it('has something to stop while a job is not final', () => {
    assert.strictEqual(canStopAll([makeJob({ stage: 'merged' }), makeJob({ stage: 'stopped' }), makeJob({ stage: 'rejected' })]), false);
    assert.strictEqual(canStopAll([makeJob({ stage: 'merged' }), makeJob({ stage: 'queued' })]), true);
    assert.strictEqual(canStopAll([]), false);
  });
});
describe('texts', () => {
  it("has the desktop's words for the levels", () => {
    assert.strictEqual(LEVEL_LABELS.pr, 'To the pull request');
  });
  it('says the state of the factory', () => {
    const base = { enabled: true, paused: false, running: 0, concurrency: 2, quota: null };
    assert.strictEqual(stateLine({ ...base, enabled: false }), 'Off for this project');
    assert.strictEqual(stateLine({ ...base, paused: true }), 'Paused');
    const quota = { sessionPercent: 90, weekPercent: 10, resetsAt: null };
    assert.strictEqual(stateLine({ ...base, quota: { ...quota, pausedBy: 'quota' } }), 'Waiting for the usage window');
    assert.strictEqual(stateLine({ ...base, quota: { ...quota, pausedBy: 'unreadable' } }), 'Waiting: the usage cannot be read');
    assert.strictEqual(stateLine({ ...base, quota: { ...quota, pausedBy: null } }), 'Idle');
    assert.strictEqual(stateLine({ ...base, running: 1 }), 'Running 1 of 2');
  });
  it('says the autopilot is read only', () => {
    assert.strictEqual(autopilotLine(true), 'Autopilot: on (set on the computer)');
    assert.strictEqual(autopilotLine(false), 'Autopilot: off (set on the computer)');
  });
});
describe('proposalConfirmation', () => {
  it("confirms what the engine wrote of the action, not the label of the judge that read strangers' texts", () => {
    const proposal = { label: 'Pause', description: 'Reject the job "Add the thing" and close its pull request.', action: { op: 'job' } };
    assert.deepStrictEqual(proposalConfirmation(proposal), { title: 'Run this action?', message: 'Reject the job "Add the thing" and close its pull request.' });
    assert.ok(!proposalConfirmation(proposal).message.includes('Pause'));
  });
});
