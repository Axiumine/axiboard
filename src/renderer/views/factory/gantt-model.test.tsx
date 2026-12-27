// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { describe, expect, test } from 'vitest';
import { formatDuration, ganttModel, PIPELINE, PLANNED_SLOTS, plannedStages } from '../../../../shared/src/factory-gantt-model';
import type { GanttRow } from '../../../../shared/src/factory-gantt-model';
import { makeJob, NOW } from './factory.scenarios';

function firstRow(jobs: Parameters<typeof ganttModel>[0]): GanttRow {
  const row = ganttModel(jobs, NOW).rows.at(0);
  if (row === undefined) throw new Error('no row');
  return row;
}

const at = (minutesAgo: number): string => new Date(NOW - minutesAgo * 60000).toISOString();

describe('formatDuration', () => {
  test.each([
    [0, 'under 1m'],
    [59_000, 'under 1m'],
    [Number.NaN, 'under 1m'],
    [60_000, '1m'],
    [59 * 60_000, '59m'],
    [60 * 60_000, '1h'],
    [130 * 60_000, '2h 10m'],
    [24 * 60 * 60_000, '1d'],
    [27 * 60 * 60_000, '1d 3h'],
  ])('%d ms reads %s', (ms, text) => expect(formatDuration(ms)).toBe(text));
});

describe('plannedStages', () => {
  test('a queued job has every stage but its own left, a ready one none', () => {
    expect(plannedStages(makeJob({ stage: 'queued' }))).toEqual(PIPELINE.slice(1));
    expect(PLANNED_SLOTS).toBe(PIPELINE.length - 1);
    expect(plannedStages(makeJob({ stage: 'build' }))).toEqual(['gate', 'review', 'approve', 'pr-ready']);
    expect(plannedStages(makeJob({ stage: 'pr-ready' }))).toEqual([]);
  });

  test('a finished job and a merging one have none', () => {
    for (const stage of ['merged', 'rejected', 'stopped', 'merging'] as const) expect(plannedStages(makeJob({ stage }))).toEqual([]);
  });

  test('a job that waits for a person goes on from the stage it resumes in, or the last one it went through', () => {
    expect(plannedStages(makeJob({ stage: 'needs-human', resumeStage: 'review' }))).toEqual(['approve', 'pr-ready']);
    const spans = [
      { stage: 'queued', startedAt: at(30), endedAt: at(20) },
      { stage: 'spec', startedAt: at(20), endedAt: at(10) },
      { stage: 'needs-info', startedAt: at(10) },
    ] as const;
    expect(plannedStages(makeJob({ stage: 'needs-info', stages: [...spans] }))).toEqual(['build', 'gate', 'review', 'approve', 'pr-ready']);
  });

  test('a job that waits for a person with nothing in the pipeline behind it has none', () => {
    expect(plannedStages(makeJob({ stage: 'needs-info', stages: [{ stage: 'needs-info', startedAt: at(5) }] }))).toEqual([]);
  });
});

describe('ganttModel', () => {
  test('a finished span is as long as it took and the running one grows to now', () => {
    const job = makeJob({
      stage: 'build',
      createdAt: at(100),
      stages: [
        { stage: 'queued', startedAt: at(100), endedAt: at(80) },
        { stage: 'intake', startedAt: at(80), endedAt: at(60) },
        { stage: 'build', startedAt: at(60) },
      ],
    });
    const row = firstRow([job]);
    const real = row.bars.filter((bar) => bar.kind !== 'planned');
    expect(real.map((bar) => [bar.stage, bar.kind, bar.from, bar.span])).toEqual([
      ['queued', 'done', 0, 0.2],
      ['intake', 'done', 0.2, 0.2],
      ['build', 'running', 0.4, 0.6],
    ]);
    expect(real.map((bar) => bar.title)).toEqual(['Queued: 20m', 'Intake: 20m', 'Build: 1h so far']);
    expect(row.bars.filter((bar) => bar.kind === 'planned').map((bar) => [bar.stage, bar.slot, bar.title])).toEqual([
      ['gate', 0, 'Gate: still to come'],
      ['review', 1, 'Review: still to come'],
      ['approve', 2, 'Approve: still to come'],
      ['pr-ready', 3, 'PR ready: still to come'],
    ]);
  });

  test('a job saved before the spans existed starts from its creation, in the stage it is in', () => {
    const row = firstRow([makeJob({ stage: 'spec', createdAt: at(30) })]);
    expect(row.bars[0]).toMatchObject({ stage: 'spec', kind: 'running', from: 0, span: 1 });
  });

  test('a finished job ends at its end, or at its last update, and has no running bar nor plan', () => {
    const ended = makeJob({ id: 'a', stage: 'merged', createdAt: at(60), endedAt: at(30), updatedAt: at(10), stages: [{ stage: 'queued', startedAt: at(60), endedAt: at(30) }] });
    const open = makeJob({ id: 'b', stage: 'stopped', createdAt: at(60), updatedAt: at(45) });
    const rows = ganttModel([ended, open], NOW).rows;
    expect(rows.map((row) => row.running)).toEqual([false, false]);
    expect(rows.map((row) => row.bars.map((bar) => [bar.kind, bar.span]))).toEqual([[['done', 0.5]], [['done', 0.25]]]);
  });

  test('running jobs come first, the newest first; finished ones follow, the newest first', () => {
    const rows = ganttModel(
      [
        makeJob({ id: 'old-done', stage: 'merged', createdAt: at(50), endedAt: at(40) }),
        makeJob({ id: 'old-run', stage: 'build', createdAt: at(40) }),
        makeJob({ id: 'new-done', stage: 'rejected', createdAt: at(20), endedAt: at(10) }),
        makeJob({ id: 'new-run', stage: 'queued', createdAt: at(10) }),
        makeJob({ id: 'same-time-later', seq: 9, stage: 'queued', createdAt: at(10) }),
      ],
      NOW,
    ).rows;
    expect(rows.map((row) => row.job.id)).toEqual(['same-time-later', 'new-run', 'old-run', 'new-done', 'old-done']);
  });

  test('the axis runs from the oldest job to now, and is never shorter than a minute', () => {
    const { ticks } = ganttModel([makeJob({ createdAt: at(120) })], NOW);
    expect(ticks).toEqual([
      { at: 0, label: '2h ago' },
      { at: 0.25, label: '1h 30m ago' },
      { at: 0.5, label: '1h ago' },
      { at: 0.75, label: '30m ago' },
      { at: 1, label: 'now' },
    ]);
    const fresh = ganttModel([makeJob({ stage: 'queued', createdAt: at(0) })], NOW);
    expect(fresh.rows[0]?.bars[0]).toMatchObject({ from: 0, span: 0.04 });
    expect(fresh.ticks.map((tick) => tick.label)).toEqual(['1m ago', 'under 1m ago', 'under 1m ago', 'under 1m ago', 'now']);
  });

  test('the axis is a window of the last day: a job finished weeks ago is not drawn and does not shrink the stages of today to specks', () => {
    const day = 24 * 60;
    const old = makeJob({ id: 'old', stage: 'merged', createdAt: at(30 * day), endedAt: at(29 * day), updatedAt: at(29 * day) });
    const run = makeJob({ id: 'run', stage: 'build', createdAt: at(20), stages: [{ stage: 'build', startedAt: at(20) }] });
    const model = ganttModel([old, run], NOW);
    expect(model.rows.map((row) => row.job.id)).toEqual(['run']);
    expect(model.rows.at(0)?.bars.at(0)?.span).toBeGreaterThan(0.9);
    expect(model.ticks.at(0)?.label).toBe('20m ago');
  });

  test('a job that began long ago and is still open is drawn, from the start of the window', () => {
    const day = 24 * 60;
    const stuck = makeJob({
      id: 'stuck',
      stage: 'needs-human',
      createdAt: at(10 * day),
      stages: [
        { stage: 'queued', startedAt: at(10 * day), endedAt: at(9 * day) },
        { stage: 'needs-human', startedAt: at(9 * day) },
      ],
    });
    const model = ganttModel([stuck, makeJob({ id: 'run', stage: 'build', createdAt: at(60) })], NOW);
    expect(model.rows.map((row) => row.job.id)).toEqual(['run', 'stuck']);
    const bars = model.rows[1]?.bars.filter((bar) => bar.kind !== 'planned') ?? [];
    expect(bars.map((bar) => bar.stage)).toEqual(['needs-human']);
    expect(bars[0]).toMatchObject({ from: 0, span: 1 });
    expect(model.ticks.at(0)?.label).toBe('1d ago');
  });

  test('only the ten newest jobs finished within the window are drawn, open jobs always', () => {
    const finished = Array.from({ length: 12 }, (_, n) => makeJob({ id: `d${n}`, seq: n + 1, stage: 'merged', createdAt: at(300 - n), endedAt: at(200 - n), updatedAt: at(200 - n) }));
    const rows = ganttModel([...finished, makeJob({ id: 'open', seq: 99, stage: 'queued', createdAt: at(5) })], NOW).rows;
    expect(rows).toHaveLength(11);
    expect(rows[0]?.job.id).toBe('open');
    expect(rows.map((row) => row.job.id)).not.toContain('d0');
  });

  test('a clock behind the job does not give a negative bar', () => {
    const row = firstRow([makeJob({ stage: 'build', createdAt: new Date(NOW + 60000).toISOString() })]);
    expect(row.bars[0]?.span).toBeCloseTo(0.04, 6);
  });

  test('stages of seconds on a long axis are still bars: none narrower than 4%, none over the one before, only wide ones carry a name', () => {
    const second = 1000;
    const t = (secondsAfterStart: number): string => new Date(NOW - 40 * 60000 + secondsAfterStart * second).toISOString();
    const job = makeJob({
      stage: 'pr-ready',
      createdAt: t(0),
      endedAt: new Date(NOW).toISOString(),
      stages: [
        { stage: 'queued', startedAt: t(0), endedAt: t(1) },
        { stage: 'intake', startedAt: t(1), endedAt: t(9) },
        { stage: 'spec', startedAt: t(9), endedAt: t(40) },
        { stage: 'build', startedAt: t(40), endedAt: t(1500) },
        { stage: 'gate', startedAt: t(1500), endedAt: t(1501) },
        { stage: 'review', startedAt: t(1501), endedAt: t(1503) },
        { stage: 'approve', startedAt: t(1503), endedAt: t(1520) },
        { stage: 'pr-ready', startedAt: t(1520), endedAt: t(1521) },
      ],
    });
    const real = firstRow([job]).bars.filter((bar) => bar.kind !== 'planned');
    expect(real.every((bar) => bar.span >= 0.04)).toBe(true);
    real.slice(1).forEach((bar, n) => expect(bar.from).toBeGreaterThanOrEqual((real[n]?.from ?? 0) + (real[n]?.span ?? 0) - 1e-9));
    expect(real.map((bar) => bar.labelled)).toEqual([false, false, false, true, false, false, false, false]);
    expect(real.at(-1) && (real.at(-1)?.from ?? 0) + (real.at(-1)?.span ?? 0)).toBeLessThanOrEqual(1 + 1e-9);
    expect(real[1]?.title).toBe('Intake: under 1m');
  });

  test('the bars at the end of the axis are pulled back, not drawn past now', () => {
    const t = (minutesAgo: number, seconds = 0): string => new Date(NOW - minutesAgo * 60000 + seconds * 1000).toISOString();
    const job = makeJob({
      stage: 'review',
      createdAt: t(30),
      stages: [
        { stage: 'build', startedAt: t(30), endedAt: t(0, -2) },
        { stage: 'gate', startedAt: t(0, -2), endedAt: t(0, -1) },
        { stage: 'review', startedAt: t(0, -1) },
      ],
    });
    const real = firstRow([job]).bars.filter((bar) => bar.kind !== 'planned');
    const last = real.at(-1);
    expect((last?.from ?? 0) + (last?.span ?? 0)).toBeLessThanOrEqual(1 + 1e-9);
    expect(real.every((bar) => bar.from >= 0)).toBe(true);
  });

  test('no jobs: no rows, and an axis of the minimum length', () => {
    const model = ganttModel([], NOW);
    expect(model.rows).toEqual([]);
    expect(model.ticks).toHaveLength(5);
    expect(model.slots).toBe(0);
  });

  test('the room for the planned stages is the most any row needs: none when no job has a stage left', () => {
    const over = makeJob({ id: 'over', stage: 'merged', createdAt: at(90), endedAt: at(70), stages: [{ stage: 'queued', startedAt: at(90), endedAt: at(70) }] });
    expect(ganttModel([over], NOW).slots).toBe(0);
    const ready = makeJob({ id: 'ready', stage: 'pr-ready', createdAt: at(60), stages: [{ stage: 'pr-ready', startedAt: at(60) }] });
    expect(ganttModel([over, ready], NOW).slots).toBe(0);
  });

  test('the room is that of the row with the most stages left', () => {
    const building = makeJob({ id: 'b', stage: 'build', createdAt: at(60), stages: [{ stage: 'build', startedAt: at(60) }] });
    const queued = makeJob({ id: 'q', stage: 'queued', createdAt: at(30), stages: [{ stage: 'queued', startedAt: at(30) }] });
    expect(ganttModel([building], NOW).slots).toBe(4);
    expect(ganttModel([building, queued], NOW).slots).toBe(PLANNED_SLOTS);
  });
});

describe('a job of the phone, which may carry no creation time', () => {
  test('starts when it was last updated, and its running stage grows to now', () => {
    const job = { seq: 1, stage: 'build' as const, updatedAt: at(30) };
    const row = firstRow([job]);
    expect(row.bars.find((bar) => bar.kind === 'running')?.stage).toBe('build');
    expect(ganttModel([job, { ...job, seq: 2, updatedAt: at(10) }], NOW).rows.map((one) => one.job.seq)).toEqual([2, 1]);
  });
});
