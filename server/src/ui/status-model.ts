// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What the status bar says, in the desktop's order: the sessions, folders and projects, the memory and the disk, the
// limits of each CLI with their reset, the access of the phones and what Axiboard is doing. Each part says how much it
// matters on a narrow screen.
import type { QuotaGroup, QuotaRow } from '@axiboard/shared/quota-bars';
import { sessionCounts } from '@axiboard/shared/status-counts';
import type { resourceStatus } from '@axiboard/shared/usage-chart';
import { barText } from './bar';
import type { Part } from './fit-parts';
import type { Tone } from './tone';

export type Resources = ReturnType<typeof resourceStatus>;

export interface Figures {
  /** Null until the sessions are read. */
  readonly counts: { readonly running: number; readonly sessions: readonly object[]; readonly folders: number; readonly projects: number } | null;
  readonly resources: Resources;
  readonly quotas: readonly QuotaGroup[];
  /** Which CLI's limits cannot be shown now, as "Claude (Work) n/a"; '' otherwise. */
  readonly unread: string;
  readonly activity: string;
  /** Null while access from the phone is off, or not read yet. */
  readonly phone: Phone | null;
  /** The version that runs; left out where the engine does not say it. */
  readonly version?: string | null | undefined;
}

interface Phone {
  /** It is on, and could not start. */
  readonly failed: boolean;
  readonly connected: number;
  readonly paired: number;
}

interface StatusPart extends Part {
  /** The view a click on it opens. */
  readonly opens?: string | undefined;
}

const plural = (count: number, word: string): string => `${count} ${word}${count === 1 ? '' : 's'}`;

function countParts(counts: Figures['counts']): StatusPart[] {
  if (!counts) return [];
  const { text } = sessionCounts(counts.running, counts.sessions);
  // It keeps its word where the line is short: "1/1" beside a number of folders said of nothing what it counts.
  const parts: StatusPart[] = [{ id: 'sessions', text, keep: 70 }];
  if (counts.folders) parts.push({ id: 'folders', text: plural(counts.folders, 'folder'), keep: 20 });
  if (counts.projects) parts.push({ id: 'projects', text: plural(counts.projects, 'project'), keep: 25 });
  return parts;
}

/** A level is said with a sign too, never by the colour alone. */
const LEVELS = { low: { sign: '', tone: 'muted', keep: 0 }, mid: { sign: ' !', tone: 'warning', keep: 48 }, high: { sign: ' !!', tone: 'danger', keep: 55 } } as const;

function resourcePart(id: string, text: string, { level, keep }: { level: Resources['ramLevel']; keep: number }): StatusPart[] {
  if (!text) return [];
  const { sign, tone, keep: more } = LEVELS[level];
  const said = `${text}${sign}`;
  return [{ id, text: said, short: said.replaceAll(' / ', '/'), keep: keep + more, tone, opens: 'processes.processes' }];
}

/** The time of a bar's reset, without its time zone, from the line that says it. */
function resetOf(line: string): string {
  const said = ' — resets ';
  const at = line.indexOf(said);
  // What follows the reset says when it was all read.
  return at < 0
    ? ''
    : line
        .slice(at + said.length)
        .split(' — ', 1)
        .join('')
        .split(' (', 1)
        .join('');
}

const TONES: Readonly<Record<QuotaRow['level'], Tone>> = { low: 'muted', mid: 'warning', high: 'danger' };

const BAR = 5;

interface Place {
  readonly group: QuotaGroup;
  /** Which CLI's bars, and which bar of them: the first says whose they are, and is kept longest. */
  readonly at: number;
  readonly row: number;
}

function quotaPart({ short, percent, level, line }: QuotaRow, { group, at, row }: Place): StatusPart {
  const account = group.account ? ` (${group.account})` : '';
  const name = row === 0 ? `${group.cli}${account} ` : '';
  const sign = level === 'high' ? ' !' : '';
  const reset = resetOf(line);
  const when = reset ? ` ↻ ${reset}` : '';
  const bare = `${name}${short} ${percent}%${sign}`;
  const keep = row === 0 ? 85 - at : 60 - row - at;
  return { id: `quota:${group.cli}:${row}`, text: `${name}${short} ${barText(percent / 100, BAR)} ${percent}%${sign}${when}`, short: bare, keep, tone: TONES[level], opens: 'usage.main' };
}

const READ = ' — read at ';

/**
 * When a CLI's bars were read, which the desktop says as the mouse rests on one: the first to go where the line is
 * short, as Stats says it too.
 */
function readParts({ cli, rows }: QuotaGroup): StatusPart[] {
  return rows.slice(0, 1).flatMap<StatusPart>(({ line }) => {
    const at = line.indexOf(READ);
    return at < 0 ? [] : [{ id: `quota-read:${cli}`, text: `read at ${line.slice(at + READ.length)}`, keep: 6, tone: 'muted', opens: 'usage.main' }];
  });
}

const quotaParts = (quotas: readonly QuotaGroup[]): StatusPart[] => quotas.flatMap((group, at) => [...group.rows.map((one, row) => quotaPart(one, { group, at, row })), ...readParts(group)]);

/** As the button of the desktop's side bar: the devices connected of those paired, while access is on. */
function phonePart(phone: Figures['phone']): StatusPart[] {
  if (!phone) return [];
  const part = { id: 'phone', keep: 50, opens: 'access.phone' };
  if (phone.failed) return [{ ...part, text: 'phone access failed', short: 'phone !', tone: 'danger' }];
  const counted = phone.paired ? `${phone.connected}/${phone.paired}` : 'on';
  return [{ ...part, text: `phone ${counted}`, tone: phone.connected ? 'ok' : 'muted' }];
}

const SHORT_ACTIVITY = 24;

const shortened = (text: string): string => (text.length > SHORT_ACTIVITY ? `${text.slice(0, SHORT_ACTIVITY - 1)}…` : text);

/** The first to go where the line is short: Settings has it too. */
const versionPart = (version: string | null | undefined): StatusPart[] => (version ? [{ id: 'version', text: `v${version}`, keep: 5, opens: 'settings.settings' }] : []);

export function statusParts({ counts, resources, quotas, unread, activity, phone, version }: Figures): StatusPart[] {
  const note: StatusPart[] = unread ? [{ id: 'unread', text: unread, keep: 45, tone: 'warning', opens: 'usage.main' }] : [];
  const doing: StatusPart[] = activity ? [{ id: 'activity', text: activity, short: shortened(activity), keep: 90, tone: 'info' }] : [];
  return [...countParts(counts), ...resourcePart('ram', resources.ram, { level: resources.ramLevel, keep: 40 }), ...resourcePart('disk', resources.disk, { level: resources.diskLevel, keep: 35 }), ...quotaParts(quotas), ...note, ...phonePart(phone), ...doing, ...versionPart(version)];
}
