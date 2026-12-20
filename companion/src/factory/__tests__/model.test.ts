// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { describe, expect, it } from '@jest/globals';

import { LEVEL_LABELS, STOP_ALL, autopilotLine, canStopAll, pauseRequest, proposalConfirmation, stateLine } from '../model';
import { makeJob } from '../testing/jobs';

describe('requests', () => {
  it('pauses, resumes and stops all', () => {
    expect(pauseRequest(true)).toEqual({ op: 'pause', on: true });
    expect(pauseRequest(false)).toEqual({ op: 'pause', on: false });
    expect(STOP_ALL).toEqual({ op: 'stop-all' });
  });

  it('has something to stop while a job is not final', () => {
    expect(canStopAll([makeJob({ stage: 'merged' }), makeJob({ stage: 'stopped' }), makeJob({ stage: 'rejected' })])).toBe(false);
    expect(canStopAll([makeJob({ stage: 'merged' }), makeJob({ stage: 'queued' })])).toBe(true);
    expect(canStopAll([])).toBe(false);
  });
});

describe('texts', () => {
  it('has the desktop\'s words for the levels', () => {
    expect(LEVEL_LABELS.pr).toBe('To the pull request');
  });

  it('says the state of the factory', () => {
    const base = { enabled: true, paused: false, running: 0, concurrency: 2, quota: null };
    expect(stateLine({ ...base, enabled: false })).toBe('Off for this project');
    expect(stateLine({ ...base, paused: true })).toBe('Paused');
    const quota = { sessionPercent: 90, weekPercent: 10, resetsAt: null };
    expect(stateLine({ ...base, quota: { ...quota, pausedBy: 'quota' } })).toBe('Waiting for the usage window');
    expect(stateLine({ ...base, quota: { ...quota, pausedBy: 'unreadable' } })).toBe('Waiting: the usage cannot be read');
    expect(stateLine({ ...base, quota: { ...quota, pausedBy: null } })).toBe('Idle');
    expect(stateLine({ ...base, running: 1 })).toBe('Running 1 of 2');
  });

  it('says the autopilot is read only', () => {
    expect(autopilotLine(true)).toBe('Autopilot: on (set on the computer)');
    expect(autopilotLine(false)).toBe('Autopilot: off (set on the computer)');
  });
});

describe('proposalConfirmation', () => {
  it('confirms what the engine wrote of the action, not the label of the judge that read strangers\' texts', () => {
    const proposal = { label: 'Pause', description: 'Reject the job "Add the thing" and close its pull request.', action: { op: 'job' } };
    expect(proposalConfirmation(proposal)).toEqual({ title: 'Run this action?', message: 'Reject the job "Add the thing" and close its pull request.' });
    expect(proposalConfirmation(proposal).message).not.toContain('Pause');
  });
});
