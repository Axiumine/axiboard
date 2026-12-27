// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// format.ts: the states of GitLab in the buckets of the Actions icons, durations, sizes and the words for what started a pipeline.
import { describe, expect, test } from 'vitest';
import { pipeline, job } from '../../../../../testing/pipelines-kit';
import { SOURCE_FILTERS, STATUS_FILTERS, bytes, isActive, isFinished, plural, refOf, seconds, shortSha, sourceWords, stateOf, titleOf, took } from './format';

describe('states', () => {
  test('each GitLab status has its bucket and its words', () => {
    expect(stateOf('success')).toMatchObject({ bucket: 'success', label: 'Passed', key: 'success' });
    expect(stateOf('failed')).toMatchObject({ bucket: 'failure', label: 'Failed' });
    expect(stateOf('running').bucket).toBe('running');
    expect(['pending', 'created', 'preparing'].map((s) => stateOf(s).bucket)).toEqual(['queued', 'queued', 'queued']);
    expect(['waiting_for_resource', 'scheduled'].map((s) => stateOf(s).bucket)).toEqual(['waiting', 'waiting']);
    expect(stateOf('manual').bucket).toBe('action');
    expect(['canceled', 'cancelled'].map((s) => stateOf(s).label)).toEqual(['Canceled', 'Canceled']);
    expect(stateOf('canceling').bucket).toBe('running');
    expect(stateOf('skipped').bucket).toBe('skipped');
  });

  test('a job that failed but may is told apart, and a status nobody knows is neutral with its own name', () => {
    expect(stateOf('failed', true)).toMatchObject({ bucket: 'neutral', label: 'Failed (allowed)' });
    expect(stateOf('success', true).bucket).toBe('success');
    expect(stateOf('weird')).toMatchObject({ bucket: 'neutral', label: 'weird', verb: 'is weird' });
    expect(stateOf('')).toMatchObject({ bucket: 'neutral', label: 'Unknown', a11y: 'unknown', verb: 'is unknown' });
  });

  test('active and finished', () => {
    expect(['running', 'pending', 'created', 'preparing', 'waiting_for_resource', 'scheduled', 'canceling'].every(isActive)).toBe(true);
    expect(['success', 'failed', 'manual', 'skipped', 'canceled', 'x'].some(isActive)).toBe(false);
    expect(['success', 'failed', 'canceled', 'cancelled', 'skipped'].every(isFinished)).toBe(true);
    expect(['running', 'manual'].some(isFinished)).toBe(false);
  });
});

describe('time and size', () => {
  const now = new Date('2026-12-18T20:20:00Z');

  test('a finished item says what GitLab measured, a running one the time since it started', () => {
    expect(took(pipeline(1, { duration: 572 }), now)).toBe('9m 32s');
    expect(took(job(1, { status: 'running', duration: null, startedAt: '2026-12-18T20:19:00Z', finishedAt: null }), now)).toBe('1m 0s');
    expect(took(job(1, { status: 'running', duration: 5, startedAt: '2026-12-18T20:19:30Z', finishedAt: null }), now)).toBe('30s');
    expect(took(job(1, { status: 'pending', duration: null, startedAt: null, finishedAt: null }), now)).toBe('');
  });

  test('seconds and bytes', () => {
    expect([seconds(null), seconds(65), bytes(null), bytes(2048)]).toEqual(['', '1m 5s', '', '2 KB']);
    expect([plural(1, 'test'), plural(3, 'test'), shortSha('0123456789abcdef')]).toEqual(['1 test', '3 tests', '01234567']);
  });
});

describe('words', () => {
  test('what started a pipeline', () => {
    expect([sourceWords('push'), sourceWords('merge_request_event'), sourceWords('ondemand_dast_scan'), sourceWords('')]).toEqual(['Push', 'Merge request', 'Ondemand dast scan', 'Unknown']);
  });

  test('the name of a pipeline, and its ref', () => {
    expect(titleOf(pipeline(2005, { name: 'Nightly build' }))).toBe('Nightly build');
    expect(titleOf(pipeline(2005, { mrIid: 12 }))).toBe('Merge request !12');
    expect(titleOf(pipeline(2005))).toBe('Pipeline #1005');
    expect(titleOf(pipeline(2005, { iid: null }))).toBe('Pipeline #2005');
    expect([refOf(pipeline(1, { ref: 'dev' })), refOf(pipeline(1, { mrIid: 4 }))]).toEqual(['dev', '!4']);
  });

  test('the filters offered', () => {
    expect(STATUS_FILTERS[0]).toEqual({ value: 'running', label: 'Running' });
    expect(STATUS_FILTERS.map((f) => f.value)).toContain('waiting_for_resource');
    expect(SOURCE_FILTERS.find((f) => f.value === 'merge_request_event')?.label).toBe('Merge request');
  });
});
