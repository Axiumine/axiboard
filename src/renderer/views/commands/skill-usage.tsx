// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The use of the user's own skills and commands in the Commands palette: the
// line of each, the "Not used" filter, and "Open file". The computer sends
// nothing when "Show skill usage" is off, and then none of it shows.
import type { CommandDoc } from '../../../../shared/src/command-catalog-model';
import type { SkillUsageMap, SkillUse } from '../../../common/ipc/commands-api';
import { alertOnTarget } from '../../ui/overlay-target';

/** Nothing for a shell, which has no skills. A read that fails leaves the palette as it is without it. */
export async function readSkillUsage(sessionId: string, runtime: string): Promise<SkillUsageMap | null> {
  if (runtime === 'terminal') return null;
  try { return (await window.api.getSkillUsage(sessionId, runtime)) ?? null; } catch { return null; }
}

/** The skill's file in the app's file window. */
export async function openSkillFile(file: string | undefined): Promise<void> {
  if (file && !(await window.api.openFileWindow(file))) alertOnTarget('Could not open the file.');
}

type Filtering = { tab: string | null; query: string; unused: boolean; usage: SkillUsageMap | null };

const neverUsed = (usage: SkillUsageMap | null, id: string): boolean => usage?.[id]?.used?.count === 0;

/** "Not used" on or off, the list from its top. */
export function toggleUnused(controller: { palette: { unused: boolean; selected: number; confirm: unknown } | null; render(focusSearch: boolean): void }): void {
  const p = controller.palette;
  if (!p) return;
  p.unused = !p.unused; p.selected = 0; p.confirm = null;
  controller.render(true);
}

/** The filter holds in the skills tab, not in a search, which looks everywhere. */
export function unusedOnly({ tab, query, unused, usage }: Filtering, entries: CommandDoc[]): CommandDoc[] {
  return unused && tab === 'custom' && !query ? entries.filter((e) => neverUsed(usage, e.id)) : entries;
}

/** "3 days ago", of a time in milliseconds. */
export function timeAgo(at: number, now: number): string {
  const minutes = Math.floor((now - at) / 60_000);
  if (minutes < 1) return 'just now';
  const hours = Math.floor(minutes / 60);
  let [count, unit] = [minutes, 'minute'];
  if (hours >= 24) [count, unit] = [Math.floor(hours / 24), 'day'];
  else if (hours) [count, unit] = [hours, 'hour'];
  return `${count} ${unit}${count === 1 ? '' : 's'} ago`;
}

export function usageText(used: SkillUse | undefined, now: number): string {
  if (!used) return 'Not tracked';
  if (!used.count) return 'Not used';
  const times = `Used ${used.count} time${used.count === 1 ? '' : 's'}`;
  return used.lastUsedAt ? `${times} · last ${timeAgo(used.lastUsedAt, now)}` : times;
}

/** The line of an entry that is one of the user's own skills or commands. */
export function UsageLine({ usage, id }: Readonly<{ usage: SkillUsageMap | null; id: string }>) {
  const own = usage?.[id];
  return own ? <span className="cmdp-used">{usageText(own.used, Date.now())}</span> : null;
}

/** "Not used", where at least one entry has a count to go by. */
export function UnusedToggle({ usage, on, onToggle }: Readonly<{ usage: SkillUsageMap; on: boolean; onToggle: () => void }>) {
  if (!Object.values(usage).some((own) => own.used)) return null;
  return <button type="button" className={`cmdp-btn cmdp-unused${on ? ' on' : ''}`} aria-pressed={on} onClick={onToggle}>Not used</button>;
}
