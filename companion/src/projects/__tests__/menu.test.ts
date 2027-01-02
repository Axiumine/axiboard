// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { describe, expect, it } from '@jest/globals';

import { projectMenu } from '../menu';
import type { Project } from '../model';

const NOW = Date.parse('2026-03-10T12:00:00Z');

const project = (extra: Partial<Project> = {}): Project => ({
  id: 'p1',
  name: 'Web',
  root: '/Users/alex/Axiboard/web',
  status: 'active',
  snoozedUntil: null,
  defaultCwd: null,
  folders: [],
  tracks: [],
  schedules: [],
  sessions: [],
  ...extra,
});

const labels = (p: Project) => projectMenu(p, NOW).map((entry) => entry.label);

describe('projectMenu', () => {
  it('lists the actions of an active project in the order of its menu', () => {
    expect(labels(project())).toEqual(['New session…', 'Rename…', 'New track…', 'New squad…', 'Note', 'Tasks…', 'Export plan…', 'Attach a folder…', 'Star', 'Snooze…', 'Remove icon', 'Stop all sessions', 'Mark as done', 'Settings', 'Remove project…']);
  });

  it('edits the Overview only with a computer that saves one, whatever became of the project', () => {
    expect(
      projectMenu(project(), NOW, true)
        .map((entry) => entry.label)
        .slice(7, 10),
    ).toEqual(['Attach a folder…', 'Edit overview', 'Star']);
    expect(projectMenu(project({ status: 'done' }), NOW, true).map((entry) => entry.action)).toContain('edit-overview');
    expect(labels(project())).not.toContain('Edit overview');
  });

  it('unstars a starred project', () => {
    expect(labels(project({ starred: true }))).toContain('Unstar');
    expect(labels(project({ starred: true }))).not.toContain('Star');
  });

  it('wakes a snoozed project, or snoozes it again', () => {
    const snoozed = labels(project({ snoozedUntil: '2026-03-11T08:00:00Z' }));
    expect(snoozed.slice(snoozed.indexOf('Wake now')).slice(0, 2)).toEqual(['Wake now', 'Snooze again…']);
    expect(snoozed).not.toContain('Snooze…');
    // A snooze that has ended is over.
    expect(labels(project({ snoozedUntil: '2026-03-09T08:00:00Z' }))).toContain('Snooze…');
  });

  it('has no snooze on a done project, and reopens it', () => {
    const done = labels(project({ status: 'done', snoozedUntil: '2026-03-11T08:00:00Z' }));
    expect(done).not.toContain('Snooze…');
    expect(done).not.toContain('Wake now');
    expect(done).toContain('Reopen');
    expect(done).not.toContain('Mark as done');
  });

  it('marks only removing the project as destructive', () => {
    expect(
      projectMenu(project(), NOW)
        .filter((entry) => entry.destructive)
        .map((entry) => entry.action),
    ).toEqual(['remove']);
  });
});
