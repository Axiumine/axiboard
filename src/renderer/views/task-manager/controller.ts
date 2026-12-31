// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The Task Manager's state and refresh loop, as process-viewer.js keeps them:
// the last measurement, what was asked of each session and process, the
// rings' colours and the slice under the pointer, and the timer that asks
// again every 3 s (6 s on Windows) while the view is on screen. The React
// view (TaskManager.tsx) draws a snapshot of it; render() makes a new
// snapshot exactly where the legacy view drew, so the api calls, timers and
// ring colours follow the same steps.
import type * as UsageChartModule from '../../../../shared/src/usage-chart';
import { appGlobals, legacy } from './legacy';
import { hideAgentViewer, restoreAgentViewer } from '../../app/shell/agent-viewer';
import { DiskDirs, dirOfRow, entriesShown } from '../../../../shared/src/disk-tree';
import type { DiskDirState, DiskFolderAnswer } from '../../../../shared/src/disk-tree';
import type { Owner, ProcessUsage, ProjectDisk, TaskManagerHost, OwnerRef } from './types';
import { alertOnTarget, confirmOnTarget } from '../../ui/overlay-target';
import { withGraphs } from '../../../../shared/src/graph-groups';
import { present } from '../../../common/present';
import { reasonOf } from '../../../common/unknown-values';
import { GraphStore } from './graph-store';
import { LayoutStore } from './layout-store';
import type { GraphsSnapshot } from './graph-store';
import type { Layout } from './layout-store';

type Colors = UsageChartModule.Colors;
type Slice = UsageChartModule.Slice<Owner>;

export type Snapshot = {
  /** False until the first render(): the main window's body stays empty until it is opened. */
  drawn: boolean;
  data: ProcessUsage | null;
  error: string | null;
  expanded: ReadonlySet<string>;
  stopAsked: ReadonlySet<string>;
  stopInFlight: ReadonlySet<string>;
  killAsked: ReadonlySet<string>;
  activeSlice: string | null;
  projectDisk: ProjectDisk | null;
  openLegend: ReadonlySet<string>;
  /** The folders opened in the disk legend, by path. */
  diskDirs: ReadonlyMap<string, DiskDirState>;
  layout: Layout;
  graphs: GraphsSnapshot;
  /** The memory ring, made when the legacy view drew it. */
  mem: { slices: Slice[] } | null;
  /** The disk ring of the first disk, likewise. */
  disk: { slices: UsageChartModule.Slice[]; level: 'low' | 'mid' | 'high' } | null;
};

interface TaskManagerApi {
  getProcessUsage(): Promise<ProcessUsage | null>;
  getProjectDiskUsage?: (again?: boolean) => Promise<ProjectDisk | null>;
  getDiskFolderChildren?: (dir: string, again?: boolean, limit?: number) => Promise<DiskFolderAnswer | null>;
  stopOwner(ref: OwnerRef): Promise<{ ok?: boolean; error?: string } | null>;
  forceStopOwner(ref: OwnerRef): Promise<{ ok?: boolean; error?: string } | null>;
  killOwnedProcess(ref: OwnerRef, pid: number, force: boolean): Promise<{ ok?: boolean; error?: string } | null>;
}

const api = (): TaskManagerApi => window.api;

export function ownerKey(owner: Pick<Owner, 'kind' | 'id' | 'projectPath' | 'label'>): string {
  return owner.kind === 'task' ? `task:${owner.projectPath}|${owner.label}` : `session:${owner.id}`;
}

export function ownerRef(owner: Owner): OwnerRef {
  return owner.kind === 'task' ? { kind: 'task', projectPath: owner.projectPath, label: owner.label } : { kind: 'session', id: owner.id };
}

export function kindLabel(owner: Owner): string {
  if (owner.kind === 'task') return 'Task';
  if (owner.type === 'terminal') return 'Terminal';
  const runtime = owner.runtime || 'claude';
  const g = legacy();
  return g.LAUNCH_CLIS.includes(runtime) ? g.harnessLabel(runtime) : runtime.charAt(0).toUpperCase() + runtime.slice(1);
}

export function ownerTitle(host: TaskManagerHost, owner: Owner): string {
  if (owner.kind === 'task') return owner.label || '';
  const session = host.sessionFor(owner.id || '');
  const name = session ? legacy().cleanDisplayName(session.name || session.aiTitle || session.summary) : '';
  if (name) return name;
  if (owner.type === 'terminal') return 'Terminal';
  return `${kindLabel(owner)} session`;
}

function stopPrompt(owner: Owner, title: string): string {
  const what = owner.kind === 'task' ? 'task' : 'session';
  const count = `${owner.processCount} process${owner.processCount === 1 ? '' : 'es'}`;
  const formatBytes = legacy().UsageChart.formatBytes;
  return `Stop the ${what} “${title}”?\n\nIt uses ${formatBytes(owner.rssBytes)} across ${count}. All of them are ended, including any started in the background.`;
}

function killPrompt(proc: Owner['processes'][number], pid: number, force: boolean): string {
  const name = proc.label || proc.name;
  return force ? `“${name}” (PID ${pid}) is still running. Send SIGKILL?` : `End “${name}” (PID ${pid}), ${legacy().UsageChart.formatBytes(proc.rssBytes)}?\n\nThe session keeps running; only this process ends.`;
}

/** The folders of the disk legend; `redraw` when one of them changes. */
function diskDirsStore(redraw: () => void): DiskDirs {
  return new DiskDirs((dir, again, limit) => api().getDiskFolderChildren?.(dir, again, limit), redraw);
}

function showStatus(statusEl: HTMLElement, error: string | null, data: ProcessUsage | null, intervalMs: number): void {
  if (error) {
    statusEl.textContent = 'Refresh failed';
    statusEl.className = 'pm-status pm-status-error';
    return;
  }
  const time = data ? new Date(data.sampledAt).toLocaleTimeString() : '';
  statusEl.textContent = data ? `Live · every ${intervalMs / 1000}s · ${time}` : '';
  statusEl.className = 'pm-status';
}

/** Drops what was asked of, and opened for, the owners and processes a new measurement no longer holds. */
function forgetGone(owners: Owner[], stops: Set<string>, expanded: Set<string>, kills: Set<string>): void {
  const live = new Set(owners.map(ownerKey));
  for (const key of [...stops]) if (!live.has(key)) stops.delete(key);
  for (const key of [...expanded]) if (!live.has(key)) expanded.delete(key);
  const livePids = new Set(owners.flatMap((owner) => owner.processes.map((proc) => `${ownerKey(owner)}#${proc.pid}`)));
  for (const key of [...kills]) if (!livePids.has(key)) kills.delete(key);
}

/** In the main window: hide the other viewers and show this one. */
function showViewer(viewer: HTMLElement | null): void {
  for (const id of ['placeholder', 'terminal-area', 'plan-viewer', 'stats-viewer', 'memory-viewer', 'jsonl-viewer', 'settings-viewer']) {
    const el = document.getElementById(id);
    if (el) el.style.display = 'none';
  }
  hideAgentViewer();
  if (viewer) viewer.style.display = 'flex';
}

export class TaskManagerController {
  readonly host: TaskManagerHost;
  private readonly statusEl: HTMLElement | null;
  private readonly refreshBtn: HTMLElement | null;
  private readonly viewer: HTMLElement | null;
  readonly graphs = new GraphStore(() => {
    this.render();
  });
  readonly layout = new LayoutStore(() => {
    this.render();
  });

  data: ProcessUsage | null = null;
  error: string | null = null;
  private timer: ReturnType<typeof setTimeout> | null = null;
  private inFlight = false;
  private readonly expanded = new Set<string>();
  private readonly stopAsked = new Set<string>();
  private readonly stopInFlight = new Set<string>();
  private readonly killAsked = new Set<string>();
  private ringColors: Colors | null = null;
  private diskColors: Colors | null = null;
  private activeSlice: string | null = null;
  private projectDisk: ProjectDisk | null = null;
  private readonly openLegend = new Set<string>();
  private readonly diskDirs = diskDirsStore(() => {
    this.render();
  });

  private snapshot: Snapshot;
  private readonly listeners = new Set<() => void>();
  private readonly cleanups: (() => void)[] = [];

  constructor(host: TaskManagerHost, els: { viewer?: HTMLElement | null; status: HTMLElement | null; refresh: HTMLElement | null }) {
    this.host = host;
    this.viewer = els.viewer || null;
    this.statusEl = els.status;
    this.refreshBtn = els.refresh;
    this.snapshot = { ...this.makeSnapshot(null, null), drawn: false };
  }

  // --- The store React reads ---

  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  };

  getSnapshot = (): Snapshot => this.snapshot;

  isOpen(): boolean {
    return this.host.standalone || (!!this.viewer && this.viewer.style.display !== 'none');
  }

  intervalMs(): number {
    return this.data?.platform === 'win32' ? 6000 : 3000;
  }

  findOwner(key: string | undefined): Owner | null {
    return this.data?.owners.find((owner) => ownerKey(owner) === key) || null;
  }

  private makeSnapshot(mem: Snapshot['mem'], disk: Snapshot['disk']): Snapshot {
    return {
      drawn: true,
      data: this.data,
      error: this.error,
      expanded: new Set(this.expanded),
      stopAsked: new Set(this.stopAsked),
      stopInFlight: new Set(this.stopInFlight),
      killAsked: new Set(this.killAsked),
      activeSlice: this.activeSlice,
      projectDisk: this.projectDisk,
      openLegend: new Set(this.openLegend),
      diskDirs: this.diskDirs.snapshot(),
      layout: this.layout.snapshot(),
      graphs: this.graphs.snapshot(),
      mem,
      disk,
    };
  }

  /** Where the legacy view drew: forget what is gone, make the rings, and draw. */
  render(): void {
    let mem: Snapshot['mem'] = null;
    let disk: Snapshot['disk'] = null;
    if (this.data) {
      forgetGone(this.data.owners, this.stopAsked, this.expanded, this.killAsked);
      const UsageChart = legacy().UsageChart;
      const memory = UsageChart.memorySlices(this.data, { labelFor: (owner: Owner) => ownerTitle(this.host, owner), previous: this.ringColors });
      this.ringColors = memory.colors;
      mem = { slices: memory.slices };
      const disks = this.data.disks || [];
      if (disks.length) {
        const ring = UsageChart.diskSlices(present(disks[0], 'disk'), { projects: this.projectDisk?.projects, previous: this.diskColors });
        this.diskColors = ring.colors;
        disk = { slices: withGraphs(ring.slices, this.graphs.snapshot().usage?.totalBytes ?? null), level: ring.level };
      }
    }
    this.snapshot = this.makeSnapshot(mem, disk);
    for (const listener of [...this.listeners]) listener();
  }

  setStatus(): void {
    if (this.statusEl) showStatus(this.statusEl, this.error, this.data, this.intervalMs());
  }

  // --- Refresh loop: only while the viewer is on screen ---

  async refresh(): Promise<void> {
    if (this.inFlight) return;
    this.inFlight = true;
    this.refreshBtn?.classList.add('spinning');
    try {
      const [usage, disk] = await Promise.all([
        api().getProcessUsage(),
        api()
          .getProjectDiskUsage?.()
          .catch(() => null),
        this.graphs.load(),
      ]);
      this.data = usage;
      if (disk?.ok) this.projectDisk = disk;
      this.error = null;
    } catch (err) {
      this.error = reasonOf(err);
    } finally {
      this.inFlight = false;
      this.refreshBtn?.classList.remove('spinning');
    }
    if (!this.isOpen()) return;
    this.render();
    this.setStatus();
  }

  schedule(delay = this.intervalMs()): void {
    if (this.timer !== null) clearTimeout(this.timer);
    this.timer = setTimeout(() => {
      void this.tick();
    }, delay);
  }

  private async tick(): Promise<void> {
    this.timer = null;
    if (!this.isOpen()) return;
    if (!document.hidden) await this.refresh();
    if (this.isOpen()) this.schedule();
  }

  /** Soon after an action, to show its effect without waiting a full interval. */
  refreshSoon(): void {
    this.schedule(700);
  }

  stop(): void {
    if (this.timer !== null) clearTimeout(this.timer);
    this.timer = null;
  }

  // --- Actions ---

  async stopOwner(owner: Owner): Promise<void> {
    const key = ownerKey(owner);
    if (!confirmOnTarget(stopPrompt(owner, ownerTitle(this.host, owner)))) return;
    this.stopAsked.add(key);
    this.stopInFlight.add(key);
    this.render();
    const stopping = api()
      .stopOwner(ownerRef(owner))
      .finally(() => this.stopInFlight.delete(key));
    this.host.stopRequested(owner);
    this.refreshSoon();
    const result = await stopping;
    if (!result?.ok && result?.error) alertOnTarget(result.error);
    this.host.stopped(owner);
    if (this.isOpen()) void this.refresh();
  }

  async forceStopOwner(owner: Owner): Promise<void> {
    if (!confirmOnTarget(`Force kill “${ownerTitle(this.host, owner)}”?\n\nEvery process in it gets SIGKILL right away: anything unsaved in them is lost.`)) return;
    const result = await api().forceStopOwner(ownerRef(owner));
    if (!result?.ok && result?.error) alertOnTarget(result.error);
    this.host.forceStopped(owner);
    this.refreshSoon();
  }

  async killProcess(owner: Owner, pid: number): Promise<void> {
    const proc = owner.processes.find((p) => p.pid === pid);
    if (!proc) return;
    const killKey = `${ownerKey(owner)}#${pid}`;
    const force = this.killAsked.has(killKey);
    if (!confirmOnTarget(killPrompt(proc, pid, force))) return;
    const result = await api().killOwnedProcess(ownerRef(owner), pid, force);
    if (!result?.ok) {
      if (result?.error) alertOnTarget(result.error);
      return;
    }
    this.killAsked.add(killKey);
    this.refreshSoon();
  }

  openOwner(owner: Owner): void {
    this.host.openOwner(ownerRef(owner));
  }

  toggle(owner: Owner): void {
    const key = ownerKey(owner);
    if (this.expanded.has(key)) this.expanded.delete(key);
    else this.expanded.add(key);
    this.render();
  }

  /** The rings: pointing at a slice or a legend row lights both. */
  pointAt(slice: string | null): void {
    if (slice === this.activeSlice) return;
    this.activeSlice = slice;
    this.render();
  }

  toggleLegend(id: string): void {
    const opening = !this.openLegend.has(id);
    if (opening) this.openLegend.add(id);
    else this.openLegend.delete(id);
    const dir = opening ? dirOfRow(id, this.diskMount()) : null;
    if (dir) void this.diskDirs.load(dir, entriesShown(this.openLegend, dir));
    this.render();
  }

  /** The mount point of the disk the ring draws: "Other files" opens it. */
  private diskMount(): string | null {
    return this.data?.disks?.[0]?.mount ?? null;
  }

  async measureDisks(): Promise<void> {
    const [disk] = await Promise.all([
      api()
        .getProjectDiskUsage?.(true)
        .catch(() => null),
      this.graphs.load(true),
    ]);
    if (disk?.ok) this.projectDisk = disk;
    void this.diskDirs.refresh(this.openLegend, this.diskMount());
    this.render();
  }

  /** In its own window it is always on screen: draw, ask, and keep asking. */
  start(): void {
    const onRefresh = () => {
      void this.refresh();
      this.schedule();
    };
    this.refreshBtn?.addEventListener('click', onRefresh);
    this.cleanups.push(() => this.refreshBtn?.removeEventListener('click', onRefresh));
    if (!this.host.standalone) return;
    this.render();
    onRefresh();
    const onVisible = () => {
      if (!document.hidden) onRefresh();
    };
    document.addEventListener('visibilitychange', onVisible);
    this.cleanups.push(() => document.removeEventListener('visibilitychange', onVisible));
  }

  /** The main window: hide the other viewers, show this one, draw, ask, and keep asking. */
  openViewer(): void {
    const g = appGlobals();
    g.hideProjectChrome();
    showViewer(this.viewer);
    this.render();
    void this.refresh();
    this.schedule();
    g.noteScreen(); // the mouse's back button (nav-back.js)
  }

  /** Back to whatever the viewer covered: the active session, the grid, or the placeholder. */
  closeViewer(): void {
    const g = appGlobals();
    this.stop();
    if (this.viewer) this.viewer.style.display = 'none';
    if (g.reopenCoveredOverview()) return;
    restoreCovered(g);
  }

  dispose(): void {
    this.stop();
    for (const cleanup of this.cleanups.splice(0)) cleanup();
  }
}

/** The terminal area of the active session or of the grid, or the placeholder. */
function restoreCovered(g: ReturnType<typeof appGlobals>): void {
  if (restoreAgentViewer()) return;
  const terminalArea = document.getElementById('terminal-area');
  const terminalHeader = document.getElementById('terminal-header');
  if (g.activeSessionId && g.openSessions.has(g.activeSessionId)) {
    if (terminalArea) terminalArea.style.display = '';
    if (terminalHeader) terminalHeader.style.display = '';
  } else if (g.gridViewActive) {
    if (terminalArea) terminalArea.style.display = '';
  } else {
    const placeholder = document.getElementById('placeholder');
    if (placeholder) placeholder.style.display = '';
  }
}
