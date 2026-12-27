// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// How the process monitor (process-monitor.ts) ends processes, and only those still under the root they were seen under.

import { messageOf } from '../common/unknown-values';
import type { KillResult, MonitorContext, StopResult } from './process-monitor-context';
import { snapshot } from './process-monitor-read';
import { collectTree, killOrder, type TreeProcess } from './process-monitor-tree';

/**
 * Signal one process, but only one that is still under `rootPid` right now:
 * a pid from an older snapshot may since have been reused by anything.
 */
export async function killInTree(ctx: MonitorContext, rootPid: number, pid: number, signal = 'SIGTERM'): Promise<KillResult> {
  const tree = collectTree(await snapshot(ctx), rootPid);
  if (!tree.some((proc) => proc.pid === pid)) return { ok: false, error: 'That process is no longer part of this session' };
  const { kill } = ctx;
  try {
    kill(pid, signal);
    return { ok: true };
  } catch (err) {
    return { ok: false, error: messageOf(err) };
  }
}

/** Signal each of them, deepest first; returns how many took it. */
function signalAll({ kill }: MonitorContext, procs: TreeProcess[], signal: string): number {
  let sent = 0;
  for (const proc of killOrder(procs)) {
    try {
      kill(proc.pid, signal);
      sent++;
    } catch {
      /* it ended on its own */
    }
  }
  return sent;
}

/** SIGKILL the whole tree under `rootPid`, root included. */
export async function killTree(ctx: MonitorContext, rootPid: number): Promise<{ ok: false; error: string } | { ok: true; killed: number }> {
  const tree = collectTree(await snapshot(ctx), rootPid);
  if (!tree.length) return { ok: false, error: 'The process has already ended' };
  return { ok: true, killed: signalAll(ctx, tree, 'SIGKILL') };
}

/** The tree as it was before the stop, and why it could not be checked since. */
interface Stopping {
  rootPid: number;
  tree: TreeProcess[];
  unchecked: string[];
}

async function survivors(ctx: MonitorContext, { rootPid, tree, unchecked }: Stopping): Promise<TreeProcess[]> {
  try {
    const now = await snapshot(ctx);
    return tree.filter((proc) => now.get(proc.pid)?.name === proc.name);
  } catch (err) {
    // Nothing says which of them are the same processes now: the root, which the user asked to stop, is all that is signalled.
    unchecked.push(messageOf(err));
    return tree.filter((proc) => proc.pid === rootPid);
  }
}

/** SIGTERM what is still there after `graceMs`, then SIGKILL what is after `termMs` more. */
async function endSurvivors(ctx: MonitorContext, stopping: Stopping, { graceMs, termMs }: { graceMs: number; termMs: number }): Promise<StopResult> {
  const { sleep } = ctx;
  await sleep(graceMs);
  let left = await survivors(ctx, stopping);
  signalAll(ctx, left, 'SIGTERM');
  const terminated = left.length;
  if (!left.length) return { ok: true, terminated: 0, killed: 0 };
  await sleep(termMs);
  left = await survivors(ctx, stopping);
  signalAll(ctx, left, 'SIGKILL');
  if (stopping.unchecked.length) return { ok: false, error: `Stopped it, but could not check what was left of it: ${stopping.unchecked[0]}` };
  return { ok: true, terminated, killed: left.length };
}

/**
 * Stop an owner and make sure nothing of it is left behind. `stop` is its
 * own way out (the PTY hangup, the task stop); a child that ignores the
 * hangup, or runs in the background, would otherwise outlive the session as
 * an orphan nobody sees. So whatever of the tree taken before the stop is
 * still there after `graceMs` gets SIGTERM, and after `termMs` more SIGKILL.
 * A survivor must still carry its name, so a reused pid is never hit.
 */
export async function stopTree(ctx: MonitorContext, rootPid: number, stop: () => unknown, { graceMs = 2500, termMs = 1500 }: { graceMs?: number; termMs?: number } = {}): Promise<StopResult> {
  let tree: TreeProcess[];
  try {
    tree = collectTree(await snapshot(ctx), rootPid);
  } catch (err) {
    // Without the table of processes only the owner's own stop can be done; the window is told the rest was not.
    await stop();
    return { ok: false, error: `Stopped it, but could not list what it started: ${messageOf(err)}` };
  }
  await stop();
  if (!tree.length) return { ok: true, terminated: 0, killed: 0 };
  return endSurvivors(ctx, { rootPid, tree, unchecked: [] }, { graceMs, termMs });
}
