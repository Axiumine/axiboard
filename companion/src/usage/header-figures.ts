// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import type { ProcessUsage } from '@axiboard/shared/remote/dto-actions';
import { diskLevel, memoryTotals, ramLevel } from '@axiboard/shared/usage-chart';
import type { QuotaGroup, QuotaRow } from './quotas';

// The figures under a page's title: how busy the computer in use is and what it has free, then what is left of each CLI's quota.

export type FigureLevel = 'low' | 'mid' | 'high';
/** `label` is what is under the number, `short` where many are side by side, `spoken` what a screen reader says. */
export type Figure = { key: string; percent: number; label: string; short: string; spoken: string; level: FigureLevel };

const share = (part: number, whole: number) => Math.min(100, Math.max(0, Math.round((100 * part) / whole)));

function cpuLevel(percent: number): FigureLevel {
  if (percent >= 95) return 'high';
  return percent >= 85 ? 'mid' : 'low';
}

/** The processors in use, and the memory and the main disk that are free; an older computer does not say its processors. */
export function computerFigures(usage: ProcessUsage | null | undefined): Figure[] {
  if (!usage) return [];
  const figures: Figure[] = [];
  const cpu = usage.cpuPercent;
  if (typeof cpu === 'number') figures.push({ key: 'cpu', percent: cpu, label: 'CPU', short: 'CPU', spoken: `CPU ${cpu}% in use`, level: cpuLevel(cpu) });
  const memory = memoryTotals(usage);
  if (memory.installed && memory.free !== null) {
    const free = share(memory.free, memory.installed);
    figures.push({ key: 'ram', percent: free, label: 'RAM free', short: 'RAM free', spoken: `RAM ${free}% free`, level: ramLevel(memory) });
  }
  const disk = usage.disks?.at(0);
  if (disk?.totalBytes) {
    const free = share(disk.freeBytes, disk.totalBytes);
    figures.push({ key: 'disk', percent: free, label: 'Disk free', short: 'Disk free', spoken: `Disk ${free}% free`, level: diskLevel(disk).level });
  }
  return figures;
}

const isWeek = ({ short }: QuotaRow) => short === 'Week' || /^\d+wk$/.test(short);

function quotaFigure(cli: string, row: QuotaRow, weekly: boolean): Figure {
  const left = Math.max(0, 100 - row.percent);
  const names = weekly ? { label: `${cli} left`, short: cli } : { label: `${row.short} left`, short: row.short };
  return { key: `${cli} ${row.short}`, percent: left, ...names, spoken: `${cli}, ${left}% left of ${weekly ? 'the week' : row.short}`, level: row.level };
}

/**
 * What is left of each CLI's week, and of its 5 hours for an account that has that limit. The account's own limits come
 * before those of a model, so the first of each length is the account's. An account with neither has its first limit.
 */
export function quotaFigures(groups: readonly QuotaGroup[]): Figure[] {
  return groups.flatMap(({ cli, rows }) => {
    const week = rows.find(isWeek);
    const hours = rows.find(({ short }) => short === '5h');
    const figures = [...(week ? [quotaFigure(cli, week, true)] : []), ...(hours ? [quotaFigure(cli, hours, false)] : [])];
    const [first] = rows;
    return figures.length || !first ? figures : [{ ...quotaFigure(cli, first, false), label: `${cli} ${first.short}`, short: `${cli} ${first.short}` }];
  });
}
