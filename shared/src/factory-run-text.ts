// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What the run bar of the Factory tab says: why no new stage starts, the quota, the slots and the day's jobs. The desktop's bar and
// the phone's say the same things in the same words. Shared with the phone app (@axiboard/shared): no DOM, no Node.
import { PROVIDER_LABELS } from './factory-labels';
import type { FactoryState, QuotaView, StageProvider } from './factory-types';

const PAUSED_BY = { quota: 'Paused: quota', unreadable: 'Paused: quota unreadable' } as const;

const percent = (value: number | null): string => (value === null ? '?' : `${Math.round(value)}%`);

/** The quota as the bar says it. */
function quotaText(quota: QuotaView | null): string {
  if (!quota || (quota.sessionPercent === null && quota.weekPercent === null)) return 'Quota unknown';
  return `Quota 5h ${percent(quota.sessionPercent)} · week ${percent(quota.weekPercent)}`;
}

/** The machine's load and free memory as the engine last read them, for the chip that says the factory waits for them. */
function machineText(resources: FactoryState['resources']): string {
  return resources === undefined
    ? 'The machine is busy: a new stage starts when it has room.'
    : `Load ${resources.load.toFixed(1)} on ${resources.cpus} CPUs, ${resources.freeMb} MB of memory free. A new stage starts when the machine has room.`;
}

/** What the bar reads of the factory's state. */
interface RunFacts {
  paused: boolean;
  pausedWhy: string | undefined;
  quota: QuotaView | null;
  waitingFor: FactoryState['waitingFor'];
  resources: FactoryState['resources'];
}

/** A chip of the bar: why no new stage starts. `why` is the engine's own sentence (the breaker, Stop all), `title` the longer explanation. */
interface RunChip {
  key: 'paused' | 'quota' | 'machine' | 'budget';
  label: string;
  title?: string;
  why?: string;
}

/** The chips of the bar: one for the user's pause, one for the quota's and one for the machine's, or none. */
function runChips(facts: RunFacts): RunChip[] {
  const chips: RunChip[] = [];
  if (facts.paused) chips.push({ key: 'paused', label: 'Paused', ...(facts.pausedWhy === undefined ? {} : { title: facts.pausedWhy, why: facts.pausedWhy }) });
  if (facts.quota?.pausedBy) chips.push({ key: 'quota', label: PAUSED_BY[facts.quota.pausedBy] });
  if (facts.waitingFor === 'resources') chips.push({ key: 'machine', label: 'Waiting for CPU or memory', title: machineText(facts.resources) });
  if (facts.waitingFor === 'budget') chips.push({ key: 'budget', label: 'Day cap reached', title: 'The jobs of today spent the cap of the day: the next stage starts tomorrow, or when you raise the cap.' });
  return chips;
}

/** How the factory is in a few words: what holds it back first, else how many jobs run. */
function runHeadline(chips: readonly RunChip[], running: number, concurrency: number): string {
  const held = chips.at(0);
  if (held) return held.label;
  return running > 0 ? `Running ${running} of ${concurrency}` : 'Idle';
}

/** The slots of the factory: the jobs that run, of the jobs that may. */
const slotsText = (running: number, concurrency: number): string => `Slots ${running}/${concurrency}`;

/** The day's jobs: started, of the daily cap. */
const todayText = (startedToday: number, dailyJobs: number): string => `Today ${startedToday}/${dailyJobs} jobs`;

/** What to tell where nothing runs unless the app is open (Windows and Linux have no background service). */
const OPEN_APP_NOTE = 'Works only while Axiboard is open.';

/** The words of the run bar's buttons and of what it asks. */
const RUN_TEXT = {
  queue: 'Run the queue',
  one: 'Run one item...',
  pause: 'Pause',
  resume: 'Resume',
  stopAll: 'Stop all',
  stopQuestion: 'Stop every running job?',
  autonomy: 'Autonomy',
} as const;

/** The chip of a provider that takes no new stage (its quota is used up, or it needs a login), with the engine's reason. */
const providerPauseText = (provider: StageProvider, reason: string): string => `${PROVIDER_LABELS[provider]} paused: ${reason}`;

export { OPEN_APP_NOTE, PAUSED_BY, RUN_TEXT, machineText, providerPauseText, quotaText, runChips, runHeadline, slotsText, todayText };
export type { RunChip, RunFacts };
