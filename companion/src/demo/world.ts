// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import type { UserNotification } from '@axiboard/shared/notifications-model';
import type { Project, Session } from '@axiboard/shared/remote/dto';

import { demoTranscripts, type Entry } from './sample/conversations';
import { demoFiles, type Tree } from './sample/files';
import { demoNotifications } from './sample/notifications';
import { demoPlans, type DemoPlan } from './sample/plans';
import { demoProjects, demoSessions } from './sample/projects';

// Everything one demo holds, made when it starts and dropped when it is left.

/** A session with a process: the others are closed. */
export type Running = { busy: boolean; attention: boolean; tokens: number };

export type DemoWorld = {
  now: number;
  projects: Project[];
  sessions: Session[];
  running: Record<string, Running>;
  /** Sessions finished and not looked at yet. */
  ready: Set<string>;
  transcripts: Record<string, Entry[]>;
  /** What each terminal shows, and what is typed in it and not sent yet. */
  screens: Record<string, string>;
  typed: Record<string, string>;
  size: { cols: number; rows: number };
  seq: number;
  plans: Record<string, DemoPlan>;
  files: Tree;
  notifications: UserNotification[];
};

/** The computer's version the demo says it is. */
export const DEMO_APP_VERSION = '1.0.0';

export function createWorld(now: number): DemoWorld {
  return {
    now,
    projects: demoProjects(),
    sessions: demoSessions(now),
    running: {
      'demo-offline-maps': { busy: true, attention: false, tokens: 68_000 },
      'demo-date-crash': { busy: false, attention: true, tokens: 41_000 },
      'demo-order-form': { busy: false, attention: false, tokens: 23_000 },
      'demo-dev-server': { busy: false, attention: false, tokens: 0 },
    },
    ready: new Set(['demo-order-form']),
    transcripts: demoTranscripts(now),
    screens: {},
    typed: {},
    size: { cols: 50, rows: 30 },
    seq: 0,
    plans: demoPlans(),
    files: demoFiles(),
    notifications: demoNotifications(now),
  };
}
