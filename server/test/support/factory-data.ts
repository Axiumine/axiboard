// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The software factory of a made-up project.
import { defaultFactorySettings } from '@axiboard/shared/factory-settings';
import type { FactorySettings, FolderView } from '@axiboard/shared/factory-types';
import type { FactoryJobDto, FactoryStateDto, FactoryWorkItemDto } from '@axiboard/shared/remote/dto-factory';

const NOW = Date.now();
const ago = (minutes: number): string => new Date(NOW - minutes * 60_000).toISOString();

export const job = (over: Partial<FactoryJobDto> = {}): FactoryJobDto => ({
  id: '001-add',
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
  updatedAt: ago(60),
  createdAt: ago(90),
  stages: [
    { stage: 'intake', startedAt: ago(90), endedAt: ago(80) },
    { stage: 'build', startedAt: ago(80) },
  ],
  ...over,
});

export const JOBS: FactoryJobDto[] = [
  job({
    id: 'running',
    title: 'Running job',
    active: true,
    builderSessionId: 's1',
    hasWorktree: true,
    runs: [
      { stage: 'intake', provider: 'claude', model: 'opus', costUsd: 0.1, at: ago(80) },
      { stage: 'build', provider: 'claude', model: 'sonnet', costUsd: 0.2, at: '' },
    ],
  }),
  job({ id: 'asks', title: 'Asking job', stage: 'needs-info', question: 'Which file?' }),
  job({ id: 'spec', title: 'Spec job', stage: 'needs-human', humanReason: 'spec-review' }),
  job({ id: 'broken', title: 'Broken job', stage: 'needs-human', humanReason: 'error', error: 'It broke' }),
  job({ id: 'ready', title: 'Ready job', stage: 'pr-ready', prNumber: 4, prUrl: 'https://example.invalid/pr/4' }),
  job({ id: 'local', title: 'Local job', stage: 'pr-ready', branch: 'job/local', baseBranch: 'main', folder: '/p', hasWorktree: true, builderProvider: 'codex' }),
  job({ id: 'gone', title: 'Rejected job', stage: 'rejected', endedAt: ago(10), question: 'Not wanted' }),
];

export const settings = (over: Partial<FactorySettings> = {}): FactorySettings => ({ ...defaultFactorySettings(), enabled: true, ...over });

export const FOLDERS: FolderView[] = [{ path: '/p', baseBranch: 'main', baseAuto: true, checkCommand: 'npm test', checkAuto: true, submodules: false, builtInPaths: ['.env'], reviewSwitches: true, screenshots: true }];

export const state = (over: Partial<FactoryStateDto> = {}): FactoryStateDto => ({
  projectId: 'p1',
  rev: '1',
  enabled: true,
  level: 'pr',
  paused: false,
  autopilot: false,
  running: 1,
  concurrency: 3,
  startedToday: 1,
  dailyJobs: 5,
  quota: null,
  jobs: JOBS,
  settings: settings(),
  marks: ['todo:t1'],
  defaultFolder: '/p',
  folders: FOLDERS,
  platform: 'linux',
  ...over,
});

const item = (source: 'plan' | 'todo', id: string, title: string): FactoryWorkItemDto => ({ key: `${source}:${id}`, source, id, title, provenance: { trusted: true } });

const ISSUE: FactoryWorkItemDto = { key: 'issue:3', source: 'issue', id: '3', title: 'A bot issue', provenance: { author: 'x', authorAssociation: 'NONE', labeledBy: 'robot[bot]', trusted: false } };

export const items = (source: 'plan' | 'todo' | 'issue'): FactoryWorkItemDto[] => {
  if (source === 'issue') return [ISSUE];
  if (source === 'plan') return [item('plan', 'p1', 'A plan item')];
  return [item('todo', 't1', 'A marked todo'), item('todo', 't2', 'Another todo')];
};
