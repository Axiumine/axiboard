// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { NO_JOBS, mergeHint } from '@axiboard/shared/factory-board-model';
import { autonomyInfo, autonomyLabel } from '@axiboard/shared/factory-labels';
import { OPEN_APP_NOTE, RUN_TEXT, providerPauseText, quotaText, runChips, slotsText, todayText, type RunChip } from '@axiboard/shared/factory-run-text';
import { autonomyOfSettings } from '@axiboard/shared/factory-settings';
import { layoutClass } from '@/layout/size';
import type { FactoryAutonomy, FactorySettings, StageProvider } from '@axiboard/shared/factory-types';
import type { FactoryStateDto } from '@axiboard/shared/remote/dto-factory';

// What the run section of the Factory tab shows: the run bar of the desktop (RunBar.tsx), in the desktop's words. Pure: the screen
// (components/factory/FactoryRunSection.tsx) only draws it. The words are @axiboard/shared/factory-run-text, one copy.

/** A state that holds the settings: the computer lets the phone run the factory. */
export type FullState = FactoryStateDto & { settings: FactorySettings };

export const isFullState = (state: FactoryStateDto): state is FullState => state.settings !== undefined;

/**
 * The state of the full Factory tab: only when the computer lists `get-factory-work-items` and its state holds the settings.
 * Otherwise null, and the tab is the reduced one.
 */
export const fullStateOf = (offered: boolean, state: FactoryStateDto | undefined): FullState | null => (offered && state !== undefined && isFullState(state) ? state : null);

/**
 * Whether a job opens beside the list, as the desktop's panel does, in a window `width` dp wide: a full tablet or a wide window of
 * Axiboard Remote, not a phone. The run section stays above the list then; on a narrow screen the job takes the tab.
 */
export const jobBesideList = (width: number): boolean => layoutClass(width) === 'expanded';

export type FactoryView = 'jobs' | 'timeline' | 'settings';

/**
 * The views of the full tab, in the bar: the jobs, the timeline (when the settings offer the Gantt view and the tab has one to show),
 * and the settings.
 */
export function factoryViews(settings: FactorySettings, offerTimeline: boolean): { key: FactoryView; label: string }[] {
  return [
    { key: 'jobs', label: 'Jobs' },
    ...(offerTimeline && settings.gantt !== false ? [{ key: 'timeline' as const, label: 'Timeline' }] : []),
    { key: 'settings', label: 'Settings' },
  ];
}

/**
 * The view the tab shows: the one the user chose, Jobs when the bar no longer offers it, and Jobs over the settings while a job is
 * open (the banner over a pull request opens one from another screen).
 */
export function shownView(views: readonly { key: FactoryView }[], chosen: FactoryView, openJob: string | null): FactoryView {
  const offered = views.some((one) => one.key === chosen) ? chosen : 'jobs';
  return openJob !== null && offered === 'settings' ? 'jobs' : offered;
}

/**
 * Whether a button of the bar of views closes the job that is open. A job takes the tab on a narrow screen, so every button of the bar
 * goes back to the views; beside the list (or the Timeline) it stays, but the settings are a view of their own.
 */
export const closesJob = (next: FactoryView, beside: boolean): boolean => !beside || next === 'settings';

/** What the jobs say when there are none, on a computer that has no Run the queue button (the reduced tab). */
export const NO_JOBS_REDUCED = 'No jobs yet. Choose work on the computer.';

/** What the board and the Timeline say when the project has no job: the desktop's words, where the tab has the button they name. */
export const emptyJobsText = (full: boolean): string => (full ? NO_JOBS : NO_JOBS_REDUCED);

export const REDUCED_MISSING = 'The computer does not offer the Factory tab. Update Axiboard on it.';
export const REDUCED_NOTE = 'The computer does not offer the full Factory tab. Update Axiboard on it.';

/** What the reduced tab says of the computer: it has no Factory tab, or an older one. */
export const reducedText = (hasState: boolean): string => (hasState ? REDUCED_NOTE : REDUCED_MISSING);

/** A provider that takes no new stage for now: the chip, and until when. */
export type ProviderPauseView = { key: StageProvider; text: string; until?: string };

export type RunView = {
  /** The line that says how the factory is: what holds it back, or how many jobs run. */
  headline: string;
  chips: RunChip[];
  /** Under the headline: the other reasons nothing new starts, and what the engine says of each (the breaker, Stop all, the machine's load). */
  notes: string[];
  providerPauses: ProviderPauseView[];
  slots: string;
  quota: string;
  today: string;
  autonomy: FactoryAutonomy;
  autonomyLabel: string;
  /** What the level does, in a line. */
  autonomyNote: string;
  /** Why L3 cannot be chosen yet (the jobs it waits for), or null once it can. */
  mergeLock: string | null;
  pauseLabel: string;
  /** Stop all has a job to stop. */
  canStop: boolean;
};

function headlineOf(chips: readonly RunChip[], running: number, concurrency: number): string {
  const [first] = chips;
  if (first) return first.label;
  return running > 0 ? `Running ${running} of ${concurrency}` : 'Idle';
}

function notesOf(chips: readonly RunChip[]): string[] {
  return chips.flatMap((chip, index) => {
    const detail = chip.why ?? (chip.key === 'machine' ? chip.title : undefined);
    return [...(index > 0 ? [chip.label] : []), ...(detail === undefined ? [] : [detail])];
  });
}

/** The line of a provider's pause: what paused it and, when the engine knows it, until when (the desktop's chip says it as its tooltip). */
export const pauseLine = (pause: ProviderPauseView): string => (pause.until === undefined ? pause.text : `${pause.text} (until ${new Date(pause.until).toLocaleString()})`);

/** The pauses of the providers, in the order the engine lists them. */
function pausesOf(pause: FactoryStateDto['providerPause']): ProviderPauseView[] {
  return (Object.entries(pause ?? {}) as [StageProvider, { reason: string; until?: string }][]).map(([key, { reason, until }]) => ({
    key,
    text: providerPauseText(key, reason),
    ...(until === undefined ? {} : { until }),
  }));
}

/** The run bar of a project's factory: its status, its limits and the level of autonomy. */
export function runView(state: FullState): RunView {
  const { settings } = state;
  const chips = runChips({ paused: state.paused, pausedWhy: settings.pausedWhy, quota: state.quota, waitingFor: state.waitingFor, resources: state.resources });
  const autonomy = autonomyOfSettings(settings);
  return {
    headline: headlineOf(chips, state.running, settings.concurrency),
    chips,
    notes: notesOf(chips),
    providerPauses: pausesOf(state.providerPause),
    slots: slotsText(state.running, settings.concurrency),
    quota: quotaText(state.quota),
    today: todayText(state.startedToday, settings.dailyJobs),
    autonomy,
    autonomyLabel: autonomyLabel(autonomy),
    autonomyNote: autonomyInfo(autonomy).description,
    mergeLock: mergeHint(state.mergedCount ?? 0),
    pauseLabel: state.paused ? RUN_TEXT.resume : RUN_TEXT.pause,
    canStop: state.running > 0,
  };
}

/** The platforms of a computer that has no background service: what starts work by itself runs while Axiboard is open. */
export const OPEN_APP_NOTE_SHOWN_ON: readonly string[] = ['win32', 'linux'];

/**
 * The note about the app having to stay open: only where the level starts work by itself (L2, L3), and on a computer that has no
 * background service. While the platform is not known there is no note: on a Mac it would not be true.
 */
export function openAppNote(autonomy: FactoryAutonomy, platform: string | undefined): string | null {
  if (autonomy !== 'pr' && autonomy !== 'merge') return null;
  return platform !== undefined && OPEN_APP_NOTE_SHOWN_ON.includes(platform) ? OPEN_APP_NOTE : null;
}
