// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The memory figures above the list, and the parts of the installed memory.
import { formatBytes, formatPercent, memoryHint, memorySummary, ownerTitle, refreshInterval, type ProcessUsage } from '@axiboard/shared/process-usage';
import type { Session } from '@axiboard/shared/remote/dto';
import { memorySlices } from '@axiboard/shared/usage-chart';

export interface RingLine {
  readonly key: string;
  readonly label: string;
  readonly bytes: number;
  readonly value: string;
  readonly share: string;
  readonly color: string;
}

export interface MemoryCard {
  /** "app and sessions / in use / installed"; a desktop too old to say what is in use gets two numbers. */
  readonly values: string;
  readonly key: string;
  readonly percent: string;
  readonly percentLabel: string;
  readonly hint: string;
  readonly slices: readonly RingLine[];
}

/** The app, each of the largest sessions and tasks, other apps and the free memory. */
function ringLines(data: ProcessUsage, sessions: ReadonlyMap<string, Session>): RingLine[] {
  const { slices } = memorySlices(data, { labelFor: (owner) => ownerTitle(owner, sessions) });
  return slices.map(({ key, label, bytes, color }) => ({ key, label, bytes, color, value: formatBytes(bytes), share: formatPercent(bytes, data.totalMemBytes) }));
}

export function memoryCard(data: ProcessUsage, sessions: ReadonlyMap<string, Session>): MemoryCard {
  const { ours, used, installed } = memorySummary(data);
  const figures = used === null ? [ours, installed] : [ours, used, installed];
  return {
    values: figures.map(formatBytes).join(' / '),
    key: used === null ? 'App and sessions / installed' : 'App and sessions / in use / installed',
    percent: formatPercent(used ?? ours, installed) || '—',
    percentLabel: used === null ? 'app and sessions' : 'in use',
    hint: memoryHint(data),
    slices: ringLines(data, sessions),
  };
}

/** What stands beside "By RAM": how often it is read and when it was, or that it failed. */
export function listStatus(data: Pick<ProcessUsage, 'platform' | 'sampledAt'>, failed: boolean): string {
  if (failed) return 'Refresh failed';
  return `Live · every ${String(refreshInterval(data.platform) / 1000)}s · ${new Date(data.sampledAt).toLocaleTimeString()}`;
}
