// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The quota reserve: work that starts by itself (scheduled tasks, the software factory, the fixer of the merge queue,
// the night shift) stops at a percent of the usage, one by day and one at night, so that what is left is the user's.
// Nothing the user starts is ever held. `quotaReserve` is the app's, connected as the app starts; until then it holds
// nothing.

import type { UnattendedSettings } from '../../common/ipc/agents-unattended-api';
import type { UsageReading } from '../launch-quota';
import { minutesOf, UNATTENDED_DEFAULTS } from './unattended-settings';

export function isNight({ nightFrom, nightTo }: UnattendedSettings, now: Date): boolean {
  const at = now.getHours() * 60 + now.getMinutes();
  const from = minutesOf(nightFrom);
  const to = minutesOf(nightTo);
  // A night that goes over midnight begins later than it ends.
  return from <= to ? at >= from && at < to : at >= from || at < to;
}

/** Which window of the usage has reached the limit, in words, or null. */
function reached({ sessionPercent, weekPercent }: Pick<UsageReading, 'sessionPercent' | 'weekPercent'>, limit: number): string | null {
  if (sessionPercent !== null && sessionPercent >= limit) return `${Math.round(sessionPercent)}% of the 5-hour limit`;
  return weekPercent !== null && weekPercent >= limit ? `${Math.round(weekPercent)}% of the weekly limit` : null;
}

/** A reading as the reserve judges it. `unmeasurable`: there is no usage to read at all (a key paid by use, OpenCode). */
export type ReserveReading = Pick<UsageReading, 'sessionPercent' | 'weekPercent'> & { unmeasurable?: boolean };

/** Whose account a start would use, beside its project's. */
export interface StartAccount {
  agentId?: string | undefined;
  /** The Claude account the task or the folder's settings name. */
  account?: string | undefined;
  /** A session asked for the work: the agent's own account is not used. */
  bySession?: boolean | undefined;
}

const isUnreadable = (reading: ReserveReading): boolean => reading.sessionPercent === null && reading.weekPercent === null && !reading.unmeasurable;

/** Why the reserve holds automatic work at this usage, or null. */
export function reserveHold(reading: ReserveReading, settings: UnattendedSettings, now: Date): string | null {
  const night = isNight(settings, now);
  const limit = night ? settings.reserveNight : settings.reserveDay;
  if (!limit) return null;
  if (isUnreadable(reading)) return settings.unread === 'hold' ? 'Quota reserve: the usage could not be read, so automatic work waits (Settings › CLIs & sessions).' : null;
  const used = reached(reading, limit);
  const when = night ? 'at night' : 'by day';
  return used ? `Quota reserve: ${used} is used, and ${when} automatic work stops at ${limit}%.` : null;
}

export interface QuotaReserveDeps {
  settings: () => UnattendedSettings;
  /** The usage of the account a start would use: the one it names, else the project's, else the agent's own. */
  usage: (cli: string, projectId: string | null, who: StartAccount) => Promise<UsageReading & ReserveReading>;
  now: () => Date;
  /** Why the agent is over its limit of the week, or null. */
  agentOver: (profileId: string) => string | null;
  /** Automatic work started although the usage could not be read. */
  warn: (text: string) => void;
}

class QuotaReserve {
  #deps: QuotaReserveDeps | null = null;
  #warnedOn = '';

  connect(deps: QuotaReserveDeps): void {
    this.#deps = deps;
    this.#warnedOn = '';
  }

  settings(): UnattendedSettings {
    return this.#deps?.settings() ?? UNATTENDED_DEFAULTS;
  }

  /** Whether a reserve is set for this hour, so that there is something to read. */
  isOn(): boolean {
    const deps = this.#deps;
    if (!deps) return false;
    const settings = deps.settings();
    return (isNight(settings, deps.now()) ? settings.reserveNight : settings.reserveDay) > 0;
  }

  /** Why a reading holds automatic work now, or null. */
  judge(reading: Pick<UsageReading, 'sessionPercent' | 'weekPercent'>): string | null {
    const deps = this.#deps;
    return deps ? reserveHold(reading, deps.settings(), deps.now()) : null;
  }

  /** Why the limit of the week of an agent holds what nobody asked for, or null. */
  agentHeld(profileId: string | null | undefined): string | null {
    return profileId ? (this.#deps?.agentOver(profileId) ?? null) : null;
  }

  /**
   * Why a start nobody asked for must wait: the agent's limit of the week, then the reserve. null when neither is set,
   * so that there is nothing to wait for.
   */
  holdStart({ cli, projectId, agentId, account, bySession }: { cli: string; projectId: string | null; agentId?: string | null | undefined } & Omit<StartAccount, 'agentId'>): Promise<string | null> | null {
    const over = this.agentHeld(agentId);
    if (over) return Promise.resolve(over);
    return this.isOn() ? this.held(cli, projectId, { agentId: agentId ?? undefined, account, bySession }) : null;
  }

  /** The reading of the factory's gate, paused when the reserve holds. */
  heldView<View extends { sessionPercent: number | null; weekPercent: number | null; pausedBy: string | null }>(view: View): View {
    return view.pausedBy === null && this.judge(view) ? { ...view, pausedBy: 'quota' } : view;
  }

  /** Why no automatic work starts now on this CLI for this project, or null. */
  async held(cli: string, projectId: string | null, who: StartAccount = {}): Promise<string | null> {
    const deps = this.#deps;
    if (!deps || !this.isOn()) return null;
    const reading = await deps.usage(cli, projectId, who).catch(() => ({ sessionPercent: null, weekPercent: null, resetsAt: null }));
    const why = reserveHold(reading, deps.settings(), deps.now());
    if (!why && isUnreadable(reading)) this.#warnUnread(deps);
    return why;
  }

  /** Said once a day. */
  #warnUnread(deps: QuotaReserveDeps): void {
    const day = deps.now().toDateString();
    if (day === this.#warnedOn) return;
    this.#warnedOn = day;
    deps.warn('The usage could not be read: automatic work starts anyway (Settings › CLIs & sessions).');
  }
}

export const quotaReserve = new QuotaReserve();
