// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// A job and a state of the phone's factory for the tests of the Factory tab's models.
const NOW = Date.parse('2026-12-18T12:00:00Z');
function makeJob(over = {}) {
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
function makeState(over = {}) {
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

module.exports = { NOW, makeJob, makeState };
