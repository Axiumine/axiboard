// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { describe, expect, it } from '@jest/globals';

import { REAL_SLOTS, SLOT, rowLabel, share, slotWidth, timelineOf } from '../gantt-model';
import { NOW, makeJob } from '../testing/jobs';

describe('the Timeline', () => {
  it('is empty for no job', () => {
    expect(timelineOf([], NOW)).toMatchObject({ rows: [], slots: 0 });
  });

  it('has a row for each job, with the stages it went through as bars and the ones to come as slots', () => {
    const job = makeJob({
      stage: 'build',
      createdAt: '2026-12-18T10:00:00Z',
      stages: [
        { stage: 'intake', startedAt: '2026-12-18T10:00:00Z', endedAt: '2026-12-18T10:30:00Z' },
        { stage: 'build', startedAt: '2026-12-18T10:30:00Z' },
      ],
    });
    const { rows, ticks, slots } = timelineOf([job], NOW);
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ id: job.id, title: 'Add the thing', stage: 'Build', running: true });
    const bars = rows[0]?.bars ?? [];
    expect(bars.map((bar) => [bar.kind, bar.text])).toEqual([
      ['done', 'Intake'],
      ['running', 'Build'],
      ['planned', 'Gate'],
      ['planned', 'Review'],
      ['planned', 'Approve'],
      ['planned', 'PR ready'],
    ]);
    expect(bars[0]).toMatchObject({ from: 0, span: 0.25, slot: 0 });
    expect(bars[2]).toMatchObject({ slot: 0, title: 'Gate: still to come' });
    expect(bars[5]).toMatchObject({ slot: 3 });
    expect(slots).toBe(4);
    expect(ticks.map((tick) => tick.label)).toEqual(['2h ago', '1h 30m ago', '1h ago', '30m ago', 'now']);
  });

  it("is drawn by an engine with no toSorted and no toReversed, as the phone's Hermes is", () => {
    const copy = ['toSorted', 'toReversed'].map((name) => [name, Object.getOwnPropertyDescriptor(Array.prototype, name)] as const);
    for (const [name] of copy) Reflect.deleteProperty(Array.prototype, name);
    try {
      const jobs = [makeJob({ id: '001-a', seq: 1, createdAt: '2026-12-18T10:00:00Z' }), makeJob({ id: '002-b', seq: 2, createdAt: '2026-12-18T11:00:00Z' })];
      expect(timelineOf(jobs, NOW).rows.map((row) => row.id)).toEqual(['002-b', '001-a']);
    } finally {
      for (const [name, descriptor] of copy) if (descriptor) Reflect.defineProperty(Array.prototype, name, descriptor);
    }
  });

  it('names a stage only when its bar is wide enough', () => {
    const job = makeJob({
      stage: 'spec',
      createdAt: '2026-12-18T10:00:00Z',
      stages: [
        { stage: 'intake', startedAt: '2026-12-18T10:00:00Z', endedAt: '2026-12-18T10:01:00Z' },
        { stage: 'spec', startedAt: '2026-12-18T10:01:00Z' },
      ],
    });
    expect(timelineOf([job], NOW).rows[0]?.bars[0]?.text).toBeNull();
  });

  it('rounds a share to five places', () => {
    expect(share(1 / 3)).toBe(0.33333);
  });
});

describe('the width of a slot', () => {
  it('is the full slot where there is room, and leaves the real stages the room of three slots at least where there is not', () => {
    expect(slotWidth(1000, 7)).toBe(SLOT);
    expect(slotWidth(328, 0)).toBe(SLOT);
    for (const width of [320, 360, 411]) {
      for (const slots of [1, 4, 5, 6, 7]) {
        const slot = slotWidth(width, slots);
        expect(width - slots * slot).toBeGreaterThanOrEqual(REAL_SLOTS * slot - 1);
        expect(slot).toBeLessThanOrEqual(SLOT);
      }
    }
    expect(slotWidth(328, 7)).toBe(32);
  });

  it('is never below a readable bar, whatever the width', () => {
    expect(slotWidth(40, 7)).toBe(8);
    expect(slotWidth(0, 7)).toBe(8);
  });
});

describe('a row read by a screen reader', () => {
  it('says the job, its stage and every bar with how long it took or that it is still to come', () => {
    const job = makeJob({
      stage: 'build',
      createdAt: '2026-12-18T10:00:00Z',
      stages: [
        { stage: 'intake', startedAt: '2026-12-18T10:00:00Z', endedAt: '2026-12-18T10:30:00Z' },
        { stage: 'build', startedAt: '2026-12-18T10:30:00Z' },
      ],
    });
    const row = timelineOf([job], NOW).rows[0];
    const label = rowLabel(row as NonNullable<typeof row>);
    expect(label.startsWith('Add the thing. Build. ')).toBe(true);
    for (const bar of (row as NonNullable<typeof row>).bars) expect(label).toContain(bar.title);
  });
});
