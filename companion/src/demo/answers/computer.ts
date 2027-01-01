// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import type { Answers } from '../types';
import { DEMO_APP_VERSION, type DemoWorld } from '../world';

// What the demo says of its "computer": usage, statistics, processes and disk, all made up.

const GB = 1024 ** 3;
const MB = 1024 ** 2;

const limits = (session: number, week: number) => ({
  limits: [
    { label: 'Current session', percent: session, reset: 'in 2 hours' },
    { label: 'Week (all models)', percent: week, reset: 'on Monday' },
  ],
});

function stats(world: DemoWorld) {
  const day = (back: number) => new Date(world.now - back * 86_400_000).toISOString().slice(0, 10);
  const messages = [42, 65, 18, 0, 0, 88, 120, 74, 51, 96, 12, 0, 67, 103];
  return {
    totalSessions: 128,
    totalMessages: 4210,
    firstSessionDate: day(90),
    lastComputedDate: day(0),
    dailyActivity: messages.map((messageCount, index) => ({ date: day(messages.length - 1 - index), messageCount, sessionCount: Math.ceil(messageCount / 30) })),
  };
}

function owner(world: DemoWorld, id: string, index: number) {
  const session = world.sessions.find((s) => s.sessionId === id);
  const rssBytes = (640 - index * 120) * MB;
  const command = session?.type === 'terminal' ? 'node' : 'claude';
  return {
    kind: 'session',
    id,
    pid: 4100 + index,
    type: session?.type === 'terminal' ? 'terminal' : 'cli',
    runtime: session?.runtime,
    projectPath: session?.projectPath ?? null,
    startedAt: world.now - (index + 1) * 900_000,
    busy: world.running[id].busy,
    stopRequested: false,
    rssBytes,
    cpu: world.running[id].busy ? 34 : 1,
    processCount: 1,
    processes: [{ pid: 4100 + index, name: command, label: command, rssBytes, cpu: 1 }],
  };
}

function processes(world: DemoWorld) {
  const owners = Object.keys(world.running).map((id, index) => owner(world, id, index));
  return {
    platform: 'linux',
    totalMemBytes: 32 * GB,
    usedMemBytes: 11 * GB,
    memoryMeasure: 'rss',
    app: { rssBytes: 420 * MB, cpu: 3, processCount: 6 },
    axiboard: { rssBytes: 420 * MB + owners.reduce((sum, o) => sum + o.rssBytes, 0), processCount: 6 + owners.length },
    cpuPercent: 23,
    disks: [{ name: 'System', mount: '/', totalBytes: 512 * GB, freeBytes: 236 * GB, primary: true }],
    owners,
    sampledAt: Date.now(),
  };
}

function disk(world: DemoWorld) {
  const sizes = [1.8, 0.9, 0.2];
  const projects = world.projects.map((p, index) => {
    // A project made in the demo is empty.
    const bytes = (sizes[index] ?? 0.01) * GB;
    return { id: p.id, name: p.name, status: p.status, bytes, ringBytes: bytes, folders: p.folders.map(({ path }) => ({ path, name: path.split('/').at(-1), bytes, isRoot: false, inside: null, alsoIn: [] })) };
  });
  return { ok: true, measuring: false, measuredAt: world.now, projects, totalBytes: projects.reduce((sum, p) => sum + p.bytes, 0) };
}

export const COMPUTER: Answers = {
  'get-app-version': () => DEMO_APP_VERSION,
  'get-usage': () => limits(34, 58),
  'get-codex-usage': () => limits(12, 21),
  'get-stats': ({ world }) => stats(world),
  'get-process-usage': ({ world }) => processes(world),
  'get-project-disk-usage': ({ world }) => disk(world),
};
