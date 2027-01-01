// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import type { ProcessUsage } from '@axiboard/shared/remote/dto-actions';
import { diskLevel, memoryTotals, ramLevel } from '@axiboard/shared/usage-chart';
import type { QuotaGroup, QuotaRow } from './quotas';

// The figures under a page's title: how busy the computer in use is and what it has free, then what is left of each CLI's quota.

export type FigureLevel = 'low' | 'mid' | 'high';
export type ComputerPart = 'cpu' | 'ram' | 'disk';
/** `spoken` is what a screen reader says of it. */
type Figure = { percent: number; spoken: string; level: FigureLevel };
export type ComputerFigure = Figure & { part: ComputerPart };
/** `sign` is the letter before the number: w for the week, h for the 5 hours. */
export type QuotaFigure = Figure & { sign: string };
/** What is left of one CLI, beside its mark. */
export type CliFigures = { cli: 'claude' | 'codex'; figures: QuotaFigure[] };

const share = (part: number, whole: number) => Math.min(100, Math.max(0, Math.round((100 * part) / whole)));

function cpuLevel(percent: number): FigureLevel {
  if (percent >= 95) return 'high';
  return percent >= 85 ? 'mid' : 'low';
}

/** The processors in use, and the memory and the main disk that are free; an older computer does not say its processors. */
export function computerFigures(usage: ProcessUsage | null | undefined): ComputerFigure[] {
  if (!usage) return [];
  const figures: ComputerFigure[] = [];
  const cpu = usage.cpuPercent;
  if (typeof cpu === 'number') figures.push({ part: 'cpu', percent: cpu, spoken: `CPU ${cpu}% in use`, level: cpuLevel(cpu) });
  const memory = memoryTotals(usage);
  if (memory.installed && memory.free !== null) {
    const free = share(memory.free, memory.installed);
    figures.push({ part: 'ram', percent: free, spoken: `RAM ${free}% free`, level: ramLevel(memory) });
  }
  const disk = usage.disks?.at(0);
  if (disk?.totalBytes) {
    const free = share(disk.freeBytes, disk.totalBytes);
    figures.push({ part: 'disk', percent: free, spoken: `Disk ${free}% free`, level: diskLevel(disk).level });
  }
  return figures;
}

const isWeek = ({ short }: QuotaRow) => short === 'Week' || /^\d+wk$/.test(short);

function quotaFigure(cli: string, row: QuotaRow, sign: string): QuotaFigure {
  const left = Math.max(0, 100 - row.percent);
  return { sign, percent: left, spoken: `${cli}, ${left}% left of ${sign === 'w' ? 'the week' : row.short}`, level: row.level };
}

function cliFigures(cli: string, rows: readonly QuotaRow[]): QuotaFigure[] {
  const week = rows.find(isWeek);
  const hours = rows.find(({ short }) => short === '5h');
  const figures = [...(week ? [quotaFigure(cli, week, 'w')] : []), ...(hours ? [quotaFigure(cli, hours, 'h')] : [])];
  const [first] = rows;
  return figures.length || !first ? figures : [quotaFigure(cli, first, first.short)];
}

/**
 * What is left of each CLI's week, and of its 5 hours for an account that has that limit. The account's own limits come
 * before those of a model, so the first of each length is the account's. An account with neither has its first limit.
 */
export function quotaFigures(groups: readonly QuotaGroup[]): CliFigures[] {
  return groups.map(({ cli, rows }) => ({ cli: cli === 'Codex' ? ('codex' as const) : ('claude' as const), figures: cliFigures(cli, rows) })).filter(({ figures }) => figures.length > 0);
}
