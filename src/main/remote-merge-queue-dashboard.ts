// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The merge queue's live dashboard for a paired device: the same read-only program the Queue tab runs
// (merge-queue/dashboard.ts), in a terminal of the device's own. No shell and no other program can be asked for: the
// device names a project, and what it types goes to that dashboard alone. One for each connection, ended with it.

import { fieldsOf } from '../common/unknown-values';
import { getHandler } from './ipc-registry';
import { createDashboards, type Dashboards } from './merge-queue/dashboard';
import { locateGitMq } from './merge-queue/git-mq-program';
import { allow } from './remote-api';
import { fields, isInt, isString, type Check } from './remote-checks';

/** Past this much still to be received, a device is not keeping up: its dashboard ends, and it opens it again. */
const MOST_WAITING_BYTES = 4 * 1024 * 1024;

interface Device {
  send(message: unknown): void;
  bufferedAmount(): number;
}

const open = new Map<Device, Dashboards>();
const isId = isString(200);
const isSize: Check = fields({ cols: isInt(1, 1000), rows: isInt(1, 1000) }, ['cols', 'rows']);

function dashboardsOf(device: Device): Dashboards {
  const known = open.get(device);
  if (known) return known;
  const made: Dashboards = createDashboards({
    program: () => locateGitMq(),
    emit: (channel, ...args) => {
      if (device.bufferedAmount() <= MOST_WAITING_BYTES) {
        device.send({ event: channel, args });
        return;
      }
      made.close(args[0]);
      device.send({ event: 'merge-queue-dashboard-exit', args: [args[0]] });
    },
  });
  open.set(device, made);
  return made;
}

async function openDashboard(device: Device, projectId: string, size: unknown): Promise<unknown> {
  const state = fieldsOf(await getHandler('get-merge-queue')?.fn(null, projectId));
  const repository = state['repository'];
  if (!state['enabled'] || typeof repository !== 'string') return { error: 'The merge queue of this project is not on.' };
  const dashboards = dashboardsOf(device);
  // A device shows one at a time.
  dashboards.closeAll();
  return dashboards.open(repository, size);
}

/** A device that went away leaves no program running. */
function closeDeviceDashboards(device: Device): void {
  open.get(device)?.closeAll();
  open.delete(device);
}

allow('open-merge-queue-dashboard', [isId, isSize], { run: openDashboard });
allow('merge-queue-dashboard-input', [isId, isString(4096)], {
  run: (device: Device, id: string, data: string) => {
    open.get(device)?.input(id, data);
  },
});
allow('resize-merge-queue-dashboard', [isId, isSize], {
  run: (device: Device, id: string, size: unknown) => {
    open.get(device)?.resize(id, size);
  },
});
allow('close-merge-queue-dashboard', [isId], {
  run: (device: Device, id: string) => {
    open.get(device)?.close(id);
  },
});

export { closeDeviceDashboards };
