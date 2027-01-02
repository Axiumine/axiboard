// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The scheduled tasks, the sessions and the factory's jobs of a project as tables, only to read: each is changed where it
// is shown already.
import { describeTiming } from '../../../../common/schedule-timing';
import type { FactoryJob } from '../../../../../shared/src/factory-types';
import type { ScheduleRow } from '../../../db-types';
import { fixed, localMoment, optionsOf, recordsOf, sourceDef, type Source } from './source';

export interface SessionSeen {
  id: string;
  title: string;
  state: 'working' | 'open' | 'closed';
  cli: string;
  modified: string | number | null;
}

const title = (name: string) => fixed('title', name, 'title');

export function scheduleSource(list: (projectId: string) => readonly (Omit<ScheduleRow, 'sessionConfig'> | null)[]): Source {
  const id = 'axiboard:schedules';
  const properties = [title('Task'), fixed('when', 'When', 'text'), fixed('on', 'On', 'checkbox'), fixed('cli', 'CLI', 'text'), fixed('last', 'Last run', 'date')];
  const rows = (projectId: string) =>
    list(projectId)
      .filter((task) => task !== null)
      .map((task) => ({ id: task.id, values: { title: task.name, when: describeTiming(task), on: task.enabled === 1, cli: task.cli, last: localMoment(task.lastRunAt) } }));
  return { id, read: (projectId) => ({ def: sourceDef(id, properties), records: recordsOf(rows(projectId)) }), count: (projectId) => rows(projectId).length };
}

export function sessionSource(list: (projectId: string) => readonly SessionSeen[]): Source {
  const id = 'axiboard:sessions';
  const states = optionsOf([
    ['working', 'Working', 'blue'],
    ['open', 'Open', 'green'],
    ['closed', 'Closed', 'gray'],
  ]);
  const properties = [title('Session'), fixed('state', 'State', 'select', states), fixed('cli', 'CLI', 'text'), fixed('last', 'Last activity', 'date')];
  const views = [
    { id: 'table', name: 'Table', type: 'table', sorts: [{ property: 'last', dir: 'desc' as const }] },
    { id: 'board', name: 'Board', type: 'board', group: 'state' },
  ];
  return {
    id,
    read: (projectId) => ({ def: sourceDef(id, properties, views), records: recordsOf(list(projectId).map((seen) => ({ id: seen.id, values: { title: seen.title, state: seen.state, cli: seen.cli, last: localMoment(seen.modified) } }))) }),
  };
}

export function jobSource(list: (projectId: string) => readonly FactoryJob[]): Source {
  const id = 'axiboard:jobs';
  const rows = (projectId: string) => {
    const jobs = list(projectId);
    const stages = [...new Set(jobs.map((job) => job.stage))];
    return { stages: optionsOf(stages.map((stage) => [stage, stage.replace('-', ' ').replace(/^./, (first) => first.toUpperCase()), 'gray'])), jobs };
  };
  return {
    id,
    read: (projectId) => {
      const { stages, jobs } = rows(projectId);
      const properties = [title('Job'), fixed('stage', 'Stage', 'select', stages), fixed('pr', 'Pull request', 'url'), fixed('started', 'Started', 'date')];
      const records = recordsOf(jobs.map((job) => ({ id: job.id, values: { title: job.item.title, stage: job.stage, pr: job.pr?.url, started: localMoment(job.startedAt) } })));
      return {
        def: sourceDef(id, properties, [
          { id: 'table', name: 'Table', type: 'table' },
          { id: 'board', name: 'Board', type: 'board', group: 'stage' },
        ]),
        records,
      };
    },
    count: (projectId) => list(projectId).length,
  };
}
