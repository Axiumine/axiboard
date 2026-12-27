// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What everything Axiboard runs costs (process-monitor.ts): each owner's process tree, and the app's own.

import type { MeasuredOwner, MonitorContext, Usage } from './process-monitor-context';
import type { ProcessTable } from './process-monitor-parsers';
import { commandLines, footprints, snapshot } from './process-monitor-read';
import { collectTree, friendlyName, summarizeTree, type TreeProcess } from './process-monitor-tree';

/** The app's own tree, less the owners in it. */
function appTree(table: ProcessTable, appPid: number | null, ownerPids: Set<number>): TreeProcess[] {
  if (!appPid) return [];
  // The `ps` of this very snapshot is a child of the app too.
  return collectTree(table, appPid).filter((proc) => !ownerPids.has(proc.pid) && !(proc.name === 'ps' && proc.ppid === appPid));
}

/** The terminal hosts above the owners' trees count as the app, but not the other programs they run. */
function addHosts(table: ProcessTable, roots: (TreeProcess | undefined)[], hostNames: string[], { app, taken }: { app: TreeProcess[]; taken: Set<number> }): void {
  for (const root of roots) {
    let parent = root ? table.get(root.ppid) : null;
    while (parent && hostNames.includes(parent.name) && !taken.has(parent.pid)) {
      app.push({ ...parent, depth: 0 });
      taken.add(parent.pid);
      parent = table.get(parent.ppid);
    }
  }
}

/** The name of the measure: what each process's memory number is. */
function measureName(platform: string, sizes: Map<number, number>): Usage<{ pid?: number | null }>['measure'] {
  if (platform === 'win32') return 'working-set';
  return platform === 'darwin' && sizes.size ? 'footprint' : 'rss';
}

/** The command line of each process of the owners, and the name shown for it. */
async function nameProcesses(ctx: MonitorContext, procs: TreeProcess[], pids: Set<number>): Promise<void> {
  const lines = await commandLines(ctx, [...pids]);
  for (const proc of procs) {
    proc.command = lines.get(proc.pid) || null;
    proc.label = friendlyName(proc.name, proc.command);
  }
}

/** The owners, the app and both together. */
function totals<O extends { pid?: number | null }>(owners: MeasuredOwner<O>[], appProcs: TreeProcess[], measure: Usage<O>['measure']): Usage<O> {
  const app = summarizeTree(appProcs);
  const ownersBytes = owners.reduce((sum, owner) => sum + owner.rssBytes, 0);
  const ownersCount = owners.reduce((sum, owner) => sum + owner.processCount, 0);
  return {
    owners,
    app: { rssBytes: app.rssBytes, cpu: app.cpu, processCount: app.processCount },
    total: { rssBytes: app.rssBytes + ownersBytes, processCount: app.processCount + ownersCount },
    measure,
  };
}

/**
 * What everything Axiboard runs costs. Each owner ({ pid, ...anything })
 * is measured over its process tree and comes back with rssBytes (its
 * memory, see measureName), cpu, processCount and its processes; owners are
 * heaviest first, and one whose pid is unknown or gone measures zero.
 *
 * `appPid` is the app's own process: its tree, less the owners in it (PTYs
 * started by the app), is the app (window, GPU, helpers). Terminal hosts
 * that run sessions outside the app's tree (herdr-core), named in
 * `hostNames`, count as the app too, but not the other programs they run.
 * `total` is the app and every owner together.
 */
export async function usage<O extends { pid?: number | null }>(ctx: MonitorContext, owners: O[], { appPid = null, hostNames = [] }: { appPid?: number | null; hostNames?: string[] } = {}): Promise<Usage<O>> {
  const table = await snapshot(ctx);
  const trees = owners.map((owner) => ({ owner, tree: collectTree(table, owner.pid) }));
  const ownerProcs = trees.flatMap(({ tree }) => tree);
  const ownerPids = new Set(ownerProcs.map((proc) => proc.pid));
  const appProcs = appTree(table, appPid, ownerPids);
  const taken = new Set([...ownerPids, ...appProcs.map((proc) => proc.pid)]);
  addHosts(
    table,
    trees.map(({ tree }) => tree.at(0)),
    hostNames,
    { app: appProcs, taken },
  );

  const sizes = await footprints(ctx, [...ownerProcs, ...appProcs]);
  for (const proc of [...ownerProcs, ...appProcs]) {
    proc.rssBytes = sizes.get(proc.pid) ?? proc.rssBytes;
  }

  const measured: MeasuredOwner<O>[] = trees.map(({ owner, tree }) => ({ ...owner, ...summarizeTree(tree), processes: tree, found: tree.length > 0 }));
  await nameProcesses(ctx, ownerProcs, ownerPids);
  measured.sort((a, b) => b.rssBytes - a.rssBytes);
  return totals(measured, appProcs, measureName(ctx.platform, sizes));
}
