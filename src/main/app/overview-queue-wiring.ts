// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The sources of a project's merge queue and software factory (overview/readers/queue.ts and factory.ts), put together from
// what main.ts has. overview-wiring.ts gives them to the hub with the others.
import { FactoryStore } from '../factory/store';
import type { DbModule } from '../main-types';
import type { ProjectSessions } from '../overview/project-sessions';
import { factoryReader } from '../overview/readers/factory';
import { queueReader } from '../overview/readers/queue';
import type { SourceReaders } from '../overview/reading';

export function queueReaders(db: Pick<DbModule, 'database'>, sessions: ProjectSessions): Pick<SourceReaders, 'queue' | 'factory'> {
  const factory = new FactoryStore(db.database);
  return {
    queue: queueReader(sessions),
    factory: factoryReader({ isOn: (projectId) => factory.settings(projectId).enabled }),
  };
}
