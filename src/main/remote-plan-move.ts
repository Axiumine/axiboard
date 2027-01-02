// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The move of a project's plan from its old files into the database, from a paired device: tried again after one that
// failed, and told when a session still writes one of those files after it.

import { allow, allowEvent } from './remote-api';
import { isString } from './remote-checks';
import { doneOrWhy } from './remote-session-folders';

allow('retry-plan-migration', [isString(200)], { local: true });

// The project, with the name of the file and the id of the session: no path.
allowEvent('project-plan-straggler');

/** The local method for createRemoteApi, over the window's handler (`change`). */
export function createPlanMove({ change }: { change: (channel: 'retry-plan-migration', projectId: string) => unknown }) {
  return {
    'retry-plan-migration': async (_client: unknown, projectId: string) => doneOrWhy(await change('retry-plan-migration', projectId)),
  };
}
