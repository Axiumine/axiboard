// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import type { Project, Session } from '@axiboard/shared/remote/dto';

// The made-up projects and sessions of the demo. Every name and path here is invented.

export const HOME = '/home/demo';
export const ROOTS = {
  trail: `${HOME}/code/trail-notes`,
  bakery: `${HOME}/code/bakery-website`,
  weather: `${HOME}/code/weather-cli`,
};

type Seed = { id: string; name: string; projectId: string; path: string; prompt: string; minutes: number; runtime?: string; type?: string; starred?: number; launchedBy?: string; agent?: string };

const SEEDS: Seed[] = [
  { id: 'demo-offline-maps', name: 'Add offline maps', projectId: 'trail', path: ROOTS.trail, prompt: 'Let hikers download a trail map and use it without a signal.', minutes: 2, starred: 1, agent: 'Planner' },
  { id: 'demo-date-crash', name: 'Fix date picker crash', projectId: 'trail', path: ROOTS.trail, prompt: 'The app crashes when a note is dated on 29 February.', minutes: 9, launchedBy: 'demo-offline-maps', agent: 'Reviewer' },
  { id: 'demo-order-form', name: 'Online order form', projectId: 'bakery', path: ROOTS.bakery, prompt: 'Add an order form for birthday cakes.', minutes: 34, launchedBy: 'demo-deleted' },
  { id: 'demo-dev-server', name: 'Dev server', projectId: 'bakery', path: ROOTS.bakery, prompt: '', minutes: 50, type: 'terminal' },
  { id: 'demo-release-notes', name: 'Write release notes', projectId: 'trail', path: ROOTS.trail, prompt: 'Write the notes for version 2.1.', minutes: 26 * 60, launchedBy: 'demo-offline-maps' },
  { id: 'demo-gallery', name: 'Speed up photo gallery', projectId: 'bakery', path: ROOTS.bakery, prompt: 'The gallery page is slow on old phones.', minutes: 50 * 60, runtime: 'codex' },
  { id: 'demo-tile-sizes', name: 'Measure tile sizes', projectId: 'trail', path: ROOTS.trail, prompt: 'Say how much space a trail takes.', minutes: 15, launchedBy: 'demo-date-crash' },
  { id: 'demo-json-output', name: 'Add JSON output', projectId: 'weather', path: ROOTS.weather, prompt: 'Add a --json flag to the forecast command.', minutes: 75 * 60 },
];

export const ago = (now: number, minutes: number) => new Date(now - minutes * 60_000).toISOString();

export function demoSession(seed: Seed, now: number): Session {
  return {
    sessionId: seed.id,
    name: seed.name,
    firstPrompt: seed.prompt || null,
    created: ago(now, seed.minutes + 40),
    modified: ago(now, seed.minutes),
    messageCount: seed.type === 'terminal' ? 0 : 12,
    projectPath: seed.path,
    projectId: seed.projectId,
    runtime: seed.runtime ?? 'claude',
    ...(seed.type ? { type: seed.type } : {}),
    starred: seed.starred ?? 0,
    archived: 0,
    trackId: null,
    ...(seed.launchedBy ? { launchedBy: seed.launchedBy } : {}),
    ...(seed.agent ? { agentName: seed.agent } : {}),
  };
}

export const demoSessions = (now: number): Session[] => SEEDS.map((seed) => demoSession(seed, now));

export const demoProject = (id: string, name: string, root: string, extra: Partial<Project> = {}): Project => ({
  id,
  name,
  root: `${HOME}/Axiboard/${id}`,
  status: 'active',
  snoozedUntil: null,
  defaultCwd: root,
  icon: null,
  slug: id,
  folders: [{ path: root, mode: 'in-place' }],
  tracks: [],
  schedules: [],
  sessions: [],
  ...extra,
});

export function demoProjects(): Project[] {
  return [
    demoProject('trail', 'Trail Notes', ROOTS.trail, {
      starred: true,
      schedules: [
        {
          id: 'demo-schedule',
          name: 'Morning dependency check',
          prompt: 'List the outdated packages and what would break.',
          projectId: 'trail',
          trackId: null,
          cwd: ROOTS.trail,
          every: 'weekdays',
          atHour: 8,
          atMinute: 30,
          weekday: null,
          cron: null,
          cli: 'claude',
          enabled: true,
          lastRunAt: null,
        },
      ],
    }),
    demoProject('bakery', 'Bakery Website', ROOTS.bakery),
    demoProject('weather', 'Weather CLI', ROOTS.weather),
  ];
}
