// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import type { FactoryJobDto, FactoryStateDto } from '@axiboard/shared/remote/dto-factory';

// A job and a state of the phone's factory for the tests of the Factory tab's models.

export const NOW = Date.parse('2026-12-18T12:00:00Z');

export function makeJob(over: Partial<FactoryJobDto> = {}): FactoryJobDto {
  return {
    id: '001-add-the-thing',
    seq: 1,
    title: 'Add the thing',
    source: 'todo',
    stage: 'build',
    level: 'pr',
    round: 1,
    roundLimit: 3,
    reviews: {},
    costUsd: 0.5,
    active: false,
    updatedAt: '2026-12-18T11:00:00Z',
    ...over,
  };
}

export function makeState(over: Partial<FactoryStateDto> = {}): FactoryStateDto {
  return {
    projectId: 'p1',
    rev: '1',
    enabled: true,
    level: 'pr',
    paused: false,
    autopilot: false,
    running: 0,
    concurrency: 3,
    startedToday: 0,
    dailyJobs: 5,
    quota: null,
    jobs: [],
    ...over,
  };
}
