// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// usage-chart.js — memory and disk use as the Task Manager draws them: the
// numbers, the slices of the two rings (memory: the app, each session or task,
// other apps, free; disk: used and free), the SVG geometry of a ring and the
// short line in the status bar.
//
// Shared with the phone app (@axiboard/shared): no DOM, no Node.
import { textOf } from './text-of';
import { donutPaths } from './usage-ring';

/** The parts of a process-usage reply the rings read (see src/processes/model.ts). */
export type UsageOwner = {
  kind: 'session' | 'task';
  id: string;
  rssBytes: number;
  processCount?: number;
};

export type UsageData = {
  platform?: string;
  totalMemBytes: number;
  usedMemBytes?: number;
  /** How busy the processors of the whole computer are, 0 to 100; null when it is not known yet. */
  cpuPercent?: number | null;
  app?: { rssBytes: number; processCount?: number };
  axiboard?: { rssBytes: number; processCount?: number };
  owners?: UsageOwner[];
  disks?: { name: string; mount?: string; totalBytes: number; freeBytes: number; primary?: boolean }[];
};

export type ProjectFolderSize = {
  path: string;
  name: string;
  /** null when it could not be measured. */
  bytes: number | null;
  isRoot: boolean;
  /** The name of the folder of the same project it sits in, counted there. */
  inside: string | null;
  /** Other projects that have it (or a folder holding it). */
  alsoIn: string[];
};

export type ProjectSize = {
  id: string;
  name: string;
  status: string | null;
  /** The project's own size: its folder and attached folders, each byte once. */
  bytes: number;
  /** Its share of the ring: folders shared with a larger project count there. */
  ringBytes: number;
  folders: ProjectFolderSize[];
};

/** The answer of get-project-disk-usage. */
export type ProjectDiskUsage = {
  ok: boolean;
  measuring: boolean;
  measuredAt: number | null;
  projects: ProjectSize[] | null;
  totalBytes: number | null;
};

export type SliceKind = 'app' | 'session' | 'task' | 'other-owners' | 'other-apps' | 'free' | 'used' | 'project' | 'other-projects' | 'other-files';

export type Slice<O = UsageOwner> = {
  key: string;
  kind: SliceKind;
  label: string;
  /** What the slice draws. */
  bytes: number;
  /** What the legend shows when it differs (a project's own size). */
  display?: number;
  color: string;
  owner?: O;
  count?: number;
  project?: ProjectSize;
  projects?: ProjectSize[];
};

export type Colors = Record<string, number>;

type Level = 'low' | 'mid' | 'high';

const MB = 1024 ** 2;
const GB = 1024 ** 3;

// Validated with the dataviz skill's validator on the dark surface #141419
// (lightness band, chroma, adjacent CVD ΔE >= 8.4, normal-vision ΔE >= 19.3,
// contrast >= 3:1): the app keeps the accent, sessions take the categorical
// hues in this fixed order. The two greys are the neutral "Other" folds.
const COLORS: {
  app: string;
  owners: readonly string[];
  otherOwners: string;
  otherApps: string;
  free: string;
  diskLow: string;
  diskMid: string;
  diskHigh: string;
} = Object.freeze({
  app: '#7880f5',
  owners: Object.freeze(['#d95926', '#199e70', '#c98500', '#d55181', '#0ca30c']),
  otherOwners: '#9a9ab0',
  otherApps: '#4e4e62',
  free: 'rgba(255,255,255,0.07)',
  diskLow: '#7880f5',
  diskMid: '#f0a050',
  diskHigh: '#e05070',
});

function formatBytes(bytes: number): string {
  if (!bytes) return '0 MB';
  if (bytes >= GB) return (bytes / GB).toFixed(bytes >= 10 * GB ? 1 : 2) + ' GB';
  if (bytes >= MB) return `${Math.round(bytes / MB)} MB`;
  return `${Math.max(1, Math.round(bytes / 1024))} KB`;
}

/** Disk sizes as the computer shows them: a Mac counts 1000 bytes to the kilobyte, Windows and Linux 1024. */
function formatDisk(bytes: number, platform: string | undefined): string {
  const base = platform === 'darwin' ? 1000 : 1024;
  const gb = base ** 3;
  const tb = base ** 4;
  if (bytes >= tb) return (bytes / tb).toFixed(bytes >= 10 * tb ? 1 : 2) + ' TB';
  if (bytes >= gb) return (bytes / gb).toFixed(bytes >= 100 * gb ? 0 : 1) + ' GB';
  if (bytes >= base ** 2) return `${Math.round(bytes / base ** 2)} MB`;
  return bytes > 0 ? `${Math.max(1, Math.round(bytes / base))} KB` : '0 KB';
}

/** "12%" of a total, '' when the total is unknown. */
function formatPercent(part: number, total: number): string {
  if (!total) return '';
  const share = (part / total) * 100;
  if (share > 0 && share < 0.1) return '<0.1%';
  return `${share >= 10 ? Math.round(share) : share.toFixed(1)}%`;
}

function ownerKey(owner: Pick<UsageOwner, 'kind' | 'id'>): string {
  return owner.kind === 'task' ? `task:${owner.id}` : `session:${owner.id}`;
}

/** The sessions and tasks together: what they use, their processes and how many are sessions. */
function ownerSums(owners: UsageOwner[]): { bytes: number; processes: number; sessions: number } {
  return {
    bytes: owners.reduce((sum, owner) => sum + (owner.rssBytes || 0), 0),
    processes: owners.reduce((sum, owner) => sum + (owner.processCount || 0), 0),
    sessions: owners.filter((owner) => owner.kind === 'session').length,
  };
}

/** What Axiboard and all it runs use: as the desktop measured it, else the app and the sessions and tasks together. */
function ourUse({ app, axiboard }: Partial<UsageData>, owned: { bytes: number; processes: number }): { appBytes: number; ours: number; processes: number } {
  const appBytes = app?.rssBytes || 0;
  return {
    appBytes,
    ours: axiboard?.rssBytes ?? appBytes + owned.bytes,
    processes: axiboard?.processCount ?? owned.processes + (app?.processCount || 0),
  };
}

/** The memory in use on the computer, kept between what Axiboard uses and what is installed; null when not measured. */
function inUse(measured: number | undefined, ours: number, installed: number): number | null {
  return typeof measured === 'number' ? Math.max(ours, Math.min(installed || Infinity, measured)) : null;
}

/**
 * The memory figures behind the card. `used` is null from a desktop too old
 * to measure it; it never falls below what Axiboard uses nor goes past
 * what is installed.
 */
function memoryTotals(data: UsageData | null | undefined): {
  installed: number;
  used: number | null;
  free: number | null;
  ours: number;
  appBytes: number;
  ownersBytes: number;
  processes: number;
  sessions: number;
  tasks: number;
} {
  const given: Partial<UsageData> = data || {};
  const owners = given.owners || [];
  const installed = given.totalMemBytes || 0;
  const owned = ownerSums(owners);
  const { appBytes, ours, processes } = ourUse(given, owned);
  const used = inUse(given.usedMemBytes, ours, installed);
  return {
    installed,
    used,
    free: used === null ? null : Math.max(0, installed - used),
    ours,
    appBytes,
    ownersBytes: owned.bytes,
    processes,
    sessions: owned.sessions,
    tasks: owners.length - owned.sessions,
  };
}

const isInteger = (value: unknown): value is number => Number.isInteger(value);

/** The order sort() gives by default, the same on every computer whatever its language. */
const byCodeUnits = (a: unknown, b: unknown): number => {
  const [x, y] = [textOf(a), textOf(b)];
  return Number(x > y) - Number(x < y);
};

/**
 * Colours follow the session, not its rank: a session keeps its colour while
 * it stays among the largest ones, and a new one takes the first free colour.
 * `previous` is the map this returned last time ({ key: index }); without it
 * colours go by key, so the same set of sessions always gets the same ones.
 */
function assignColors(previous: Colors | null | undefined, keys: string[], count: number): Colors {
  const next: Colors = {};
  const taken = new Set<number>();
  keys = [...keys].sort(byCodeUnits);
  for (const key of keys) {
    const slot = previous?.[key];
    if (isInteger(slot) && slot >= 0 && slot < count && !taken.has(slot)) {
      next[key] = slot;
      taken.add(slot);
    }
  }
  for (const key of keys) {
    if (key in next) continue;
    let slot = 0;
    while (taken.has(slot)) slot++;
    next[key] = slot;
    taken.add(slot);
  }
  return next;
}

/** The colour of the slot `assignColors` gave a key: one of the owners', as it gives no other. */
const ownerColor = (colors: Colors, key: string): string => COLORS.owners.filter((_, slot) => slot === colors[key]).join('');

/**
 * The memory ring, in drawing order: the app (Axiboard's window, helpers
 * and terminal host), the largest sessions and tasks one by one, the rest of
 * them together, every other app, and the free memory. The slices add up to
 * the memory installed. Resolves { slices, colors, total }, where `colors` is
 * the map to pass back as `previous` next time.
 */
function memorySlices<O extends UsageOwner>(data: (UsageData & { owners?: O[] }) | null | undefined, { maxOwners = 5, labelFor, previous }: { maxOwners?: number; labelFor?: (owner: O) => string; previous?: Colors | null } = {}): { slices: Slice<O>[]; colors: Colors; total: number } {
  const totals = memoryTotals(data);
  const owners = [...(data?.owners || [])].filter((owner) => owner.rssBytes > 0).sort((a, b) => b.rssBytes - a.rssBytes);
  const count = Math.min(maxOwners, COLORS.owners.length);
  const shown = owners.slice(0, count);
  const rest = owners.slice(count);
  const colors = assignColors(previous, shown.map(ownerKey), count);
  const label = (owner: O) => (labelFor ? labelFor(owner) : '') || (owner.kind === 'task' ? 'Task' : 'Session');

  const slices: Slice<O>[] = [];
  const appBytes = Math.max(0, totals.ours - totals.ownersBytes);
  slices.push({ key: 'app', kind: 'app', label: 'Axiboard', bytes: appBytes, color: COLORS.app });
  for (const owner of shown) {
    const key = ownerKey(owner);
    slices.push({ key, kind: owner.kind === 'task' ? 'task' : 'session', label: label(owner), bytes: owner.rssBytes, color: ownerColor(colors, key), owner });
  }
  if (rest.length) {
    const bytes = rest.reduce((sum, owner) => sum + owner.rssBytes, 0);
    slices.push({ key: 'other-owners', kind: 'other-owners', label: `${rest.length} other${rest.length === 1 ? '' : 's'}`, bytes, color: COLORS.otherOwners, count: rest.length });
  }
  if (totals.used !== null) {
    slices.push({ key: 'other-apps', kind: 'other-apps', label: 'Other apps', bytes: Math.max(0, totals.used - totals.ours), color: COLORS.otherApps });
  }
  const usedSoFar = slices.reduce((sum, slice) => sum + slice.bytes, 0);
  slices.push({ key: 'free', kind: 'free', label: 'Free', bytes: Math.max(0, totals.installed - usedSoFar), color: COLORS.free });
  return { slices, colors, total: Math.max(totals.installed, usedSoFar) };
}

/**
 * The colour band of what one session or task uses, as the Task Manager's
 * bars draw it: 'mid' (amber) from 1 GB, 'high' (red) from 2 GB.
 */
function memoryLevel(bytes: number): Level {
  if (bytes >= 2 * GB) return 'high';
  if (bytes >= GB) return 'mid';
  return 'low';
}

/** What each live session uses, by session id, from a measurement (get-process-usage). */
function sessionMemory(data: { owners?: (UsageOwner | null | undefined)[] | undefined } | null | undefined): Map<string, number> {
  const out = new Map<string, number>();
  for (const owner of data?.owners || []) {
    if (owner?.kind !== 'session' || !owner.id || !Number.isFinite(owner.rssBytes)) continue;
    out.set(owner.id, (out.get(owner.id) || 0) + owner.rssBytes);
  }
  return out;
}

/**
 * How close the memory in use is to what is installed: 'mid' (amber) from
 * 90%, 'high' (red) from 95%. 'low' when a desktop too old to measure it.
 */
function ramLevel(totals: { installed: number; used: number | null } | null | undefined): Level {
  if (!totals?.installed || totals.used == null) return 'low';
  const share = totals.used / totals.installed;
  if (share >= 0.95) return 'high';
  return share >= 0.9 ? 'mid' : 'low';
}

function levelOfFree(free: number): Level {
  if (free < 0.1) return 'high';
  return free < 0.2 ? 'mid' : 'low';
}

/** How full a disk is, 0 to 1, and its level: amber under 20% free, red under 10%. */
function diskLevel(disk: { totalBytes: number; freeBytes: number } | null | undefined): { used: number; level: Level } {
  if (!disk?.totalBytes) return { used: 0, level: 'low' };
  const free = disk.freeBytes / disk.totalBytes;
  return { used: Math.min(1, Math.max(0, 1 - free)), level: levelOfFree(free) };
}

/** The colour of the used part of a disk. */
const usedColor = (level: Level): string => ({ high: COLORS.diskHigh, mid: COLORS.diskMid, low: COLORS.diskLow })[level];

/** The slices of the largest projects one by one, then of the rest of them together. */
function projectSlices(measured: ProjectSize[], maxProjects: number, previous: Colors | null | undefined): { slices: Slice[]; colors: Colors } {
  const count = Math.min(maxProjects, COLORS.owners.length);
  const ordered = [...measured].sort((a, b) => b.ringBytes - a.ringBytes || b.bytes - a.bytes);
  const shown = ordered.slice(0, count);
  const rest = ordered.slice(count);
  const keyOf = (project: ProjectSize) => `project:${project.id}`;
  const colors = assignColors(previous, shown.map(keyOf), count);
  const slices: Slice[] = shown.map((project): Slice => ({
    key: keyOf(project),
    kind: 'project',
    label: project.name,
    bytes: project.ringBytes,
    display: project.bytes,
    color: ownerColor(colors, keyOf(project)),
    project,
  }));
  if (rest.length) {
    slices.push({
      key: 'other-projects',
      kind: 'other-projects',
      label: `${rest.length} other project${rest.length === 1 ? '' : 's'}`,
      bytes: rest.reduce((sum, project) => sum + project.ringBytes, 0),
      color: COLORS.otherOwners,
      projects: rest,
    });
  }
  return { slices, colors };
}

/**
 * Projects never take more than what is used (a folder on another disk is measured too): their slices are scaled
 * down when they do. Returns what they take.
 */
function fitWithin(slices: Slice[], used: number): number {
  const projectBytes = slices.reduce((sum, slice) => sum + slice.bytes, 0);
  if (!(projectBytes > used && projectBytes > 0)) return projectBytes;
  const scale = used / projectBytes;
  for (const slice of slices) slice.bytes = Math.round(slice.bytes * scale);
  return used;
}

/**
 * The disk ring. Without project sizes: used, coloured by how full the disk
 * is, then free. With them (disk-usage.js): the largest projects one by one
 * (each counted once over all projects, so the slices add up), the rest of
 * them together, every other file, then free. A project slice draws its
 * share of the ring (`bytes`) but shows its own size (`display`), which is
 * larger when a folder is shared with a project drawn before it.
 */
function diskSlices(disk: { totalBytes: number; freeBytes: number } | null | undefined, { projects, maxProjects = 5, previous }: { projects?: ProjectSize[] | null | undefined; maxProjects?: number; previous?: Colors | null } = {}): { level: Level; total: number; slices: Slice[]; colors: Colors } {
  const total = disk?.totalBytes || 0;
  const free = Math.min(total, Math.max(0, disk?.freeBytes || 0));
  const used = total - free;
  const { level } = diskLevel(disk);
  const freeSlice: Slice = { key: 'free', kind: 'free', label: 'Free', bytes: free, color: COLORS.free };
  const measured = (projects || []).filter((project) => project.ringBytes > 0 || project.bytes > 0);
  if (!measured.length) {
    return { level, total, colors: previous || {}, slices: [{ key: 'used', kind: 'used', label: 'Used', bytes: used, color: usedColor(level) }, freeSlice] };
  }
  const { slices, colors } = projectSlices(measured, maxProjects, previous);
  const projectBytes = fitWithin(slices, used);
  slices.push({ key: 'other-files', kind: 'other-files', label: 'Other files', bytes: Math.max(0, used - projectBytes), color: COLORS.otherApps });
  slices.push(freeSlice);
  return { level, total, colors, slices };
}

/** "27.4": gigabytes with one decimal, without a trailing ".0". */
function gigabytes(bytes: number): string {
  const value = Math.round((bytes / GB) * 10) / 10;
  return String(value).replace(/\.0$/, '');
}

/** "412 / 994 GB" or "1.2 / 2 TB", in the units the computer uses for disks. */
function diskPair(used: number, total: number, platform: string | undefined): string {
  const base = platform === 'darwin' ? 1000 : 1024;
  const tb = base ** 4;
  const unit = total >= tb ? tb : base ** 3;
  const fmt = (bytes: number): string => {
    const value = bytes / unit;
    if (unit === tb || value < 100) return String(Math.round(value * 10) / 10).replace(/\.0$/, '');
    return String(Math.round(value));
  };
  return `${fmt(used)} / ${fmt(total)} ${unit === tb ? 'TB' : 'GB'}`;
}

/** A part of the status bar's line: its short text ('' when there is nothing to say), its level and its title. */
type Status = { text: string; level: Level; title: string[] };

const RAM_WARNINGS: Record<Level, string> = { high: ' — memory almost full', mid: ' — memory running low', low: '' };
const DISK_WARNINGS: Record<Level, string> = { high: ' — disk almost full', mid: ' — disk low on space', low: '' };

function ramStatus(totals: ReturnType<typeof memoryTotals>): Status {
  if (!totals.installed) return { text: '', level: 'low', title: [] };
  const used = totals.used === null ? [] : [totals.used];
  const level = ramLevel(totals);
  const parts = [`Axiboard and its sessions ${formatBytes(totals.ours)}`, ...used.map((bytes) => `in use on this computer ${formatBytes(bytes)}`), `installed ${formatBytes(totals.installed)}`];
  return { text: `RAM ${[totals.ours, ...used, totals.installed].map(gigabytes).join(' / ')} GB`, level, title: [`RAM: ${parts.join(' · ')}${RAM_WARNINGS[level]}`] };
}

function diskStatus(disk: NonNullable<UsageData['disks']>[number] | undefined, platform: string | undefined): Status {
  if (!disk?.totalBytes) return { text: '', level: 'low', title: [] };
  const used = disk.totalBytes - disk.freeBytes;
  const { level } = diskLevel(disk);
  const name = disk.name ? ` (${disk.name})` : '';
  const title = `Disk${name}: ${formatDisk(used, platform)} used of ${formatDisk(disk.totalBytes, platform)} · ${formatDisk(disk.freeBytes, platform)} free${DISK_WARNINGS[level]}`;
  return { text: `Disk ${diskPair(used, disk.totalBytes, platform)}`, level, title: [title] };
}

/**
 * The status bar's short line: "RAM 4.1 / 27.4 / 36 GB" (Axiboard and
 * its sessions / in use on the computer / installed) and "Disk 412 / 994 GB"
 * (used / size of the main disk), each with its level ('low', 'mid' amber,
 * 'high' red), and a plain-words title for the tooltip.
 */
function resourceStatus(data: UsageData | null | undefined): {
  ram: string;
  disk: string;
  title: string;
  ramLevel: Level;
  diskLevel: Level;
} {
  if (!data) return { ram: '', disk: '', title: '', ramLevel: 'low', diskLevel: 'low' };
  const memory = ramStatus(memoryTotals(data));
  const space = diskStatus((data.disks || []).at(0), data.platform);
  return { ram: memory.text, disk: space.text, title: [...memory.title, ...space.title].join('\n'), ramLevel: memory.level, diskLevel: space.level };
}

export { COLORS, formatBytes, formatDisk, formatPercent, ownerKey, memoryTotals, assignColors, memorySlices, ramLevel, memoryLevel, sessionMemory, diskLevel, diskSlices, donutPaths, resourceStatus };
