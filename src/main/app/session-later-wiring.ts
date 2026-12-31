// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The sessions set aside until later (session-later.ts): what the windows ask,
// and when one comes back. At its date, with an alert, also when the date came
// while the app was closed; or sooner, when it asks something new: the alert of
// the question is then the only one. A finished turn does not bring it back.
import type { SetAside } from '../../common/ipc/session-later-api';
import { fieldsOf } from '../../common/unknown-values';
import { qualityHooks } from '../agents/quality/hooks';
import type { createSessionAlerts } from '../session-alerts';
import { SessionLater } from '../session-later';
import type { AlertWiringDeps } from './session-alert-wiring-types';

/** How often the dates are looked at: a timer of its own for each would be late after the computer slept. */
export const LOOK_EVERY_MS = 30_000;
const CHANGED = 'sessions-later-changed';
const MAX_NOTE = 200;
/** What is said when one comes back. */
const BACK = 'Back from Later';

type LaterDeps = Pick<AlertWiringDeps, 'addSink' | 'emit' | 'ipcMain' | 'sessions' | 'settings' | 'store'>;
type Alerts = Pick<ReturnType<typeof createSessionAlerts>, 'opened' | 'returned'>;

/** What a window asked for, checked; null for a date that is none, or is past. */
function setAsideOf(value: unknown): SetAside | null {
  const { until, note } = fieldsOf(value);
  const at = typeof until === 'string' ? Date.parse(until) : NaN;
  if (Number.isNaN(at) || at <= Date.now()) return null;
  return { until: new Date(at).toISOString(), note: typeof note === 'string' ? note.replace(/\s+/g, ' ').trim().slice(0, MAX_NOTE) : '' };
}

const nowText = (): string => new Date().toISOString();

class SessionsLater {
  readonly #deps: LaterDeps;
  readonly #alerts: Alerts;
  readonly #store: SessionLater;
  /** What the windows know of the switch. */
  #wasOn: boolean;

  constructor(deps: LaterDeps, alerts: Alerts) {
    this.#deps = deps;
    this.#alerts = alerts;
    this.#store = new SessionLater(deps.store.database);
    this.#wasOn = this.#isOn();
  }

  given(): { isOn: boolean; bySession: Record<string, SetAside> } {
    const isOn = this.#isOn();
    return { isOn, bySession: isOn ? this.#store.all(nowText()) : {} };
  }

  set(sessionId: unknown, value: unknown): { ok: true } | { error: string } {
    if (typeof sessionId !== 'string' || !sessionId) return { error: 'No session.' };
    if (value === null) {
      // Taken out by the user, who knows where they were: no note to read on the way back.
      this.#bringBack(sessionId);
      return { ok: true };
    }
    const later = setAsideOf(value);
    if (!later) return { error: 'Pick a time in the future.' };
    const live = this.#deps.sessions.live(sessionId);
    this.#store.put(sessionId, later, !!(live?._titleAttention || live?._needsAttention));
    // Set aside, it has been looked at: what was said of it is read.
    this.#alerts.opened(sessionId);
    this.#deps.emit(CHANGED);
    return { ok: true };
  }

  settingsChanged(): void {
    if (this.#isOn() === this.#wasOn) return;
    this.#wasOn = !this.#wasOn;
    this.#deps.emit(CHANGED);
  }

  hear(channel: string, [id, second, kind]: unknown[]): void {
    if (typeof id !== 'string') return;
    if (channel === 'mcp-open-diff' || (channel === 'terminal-notification' && kind === 'attention')) this.#asked(id);
    else if (channel === 'cli-busy-state' && second === true) this.#store.answered(id);
    else if ((channel === 'session-detected' || channel === 'session-forked') && this.#store.rekey(id, String(second))) this.#deps.emit(CHANGED);
  }

  /** Those whose date has come are back; with the switch off they are only forgotten. */
  look(): void {
    const due = this.#store.takeDue(nowText());
    if (!due.length || !this.#isOn()) return;
    this.#deps.emit(CHANGED);
    for (const { sessionId, note } of due) {
      qualityHooks.backFromLater(sessionId, note);
      if (this.#isListed(sessionId)) this.#alerts.returned(sessionId, { body: note ? `${BACK}: ${note}` : BACK, plain: BACK });
    }
  }

  /** It asks something: it is back by itself, with where it was left. */
  #asked(sessionId: string): void {
    // Every date: one that just passed, not looked at yet, keeps its reason.
    const later = this.#store.all('')[sessionId];
    if (!later || !this.#store.isWokenByQuestion(sessionId)) return;
    this.#bringBack(sessionId);
    qualityHooks.backFromLater(sessionId, later.note);
  }

  /** Nothing is said of one that was not set aside. */
  #bringBack(sessionId: string): void {
    if (this.#store.remove(sessionId)) this.#deps.emit(CHANGED);
  }

  /** Whether the lists still have it: one archived since is not told of. */
  #isListed(sessionId: string): boolean {
    const { live, row, meta } = this.#deps.sessions;
    return !meta(sessionId)?.archived && !!(live(sessionId) ?? row(sessionId));
  }

  #isOn(): boolean {
    return this.#deps.settings().sessionLater !== false;
  }
}

export function wireSessionsLater(deps: LaterDeps, alerts: Alerts): void {
  const later = new SessionsLater(deps, alerts);
  deps.addSink((channel, args) => {
    if (channel === 'global-settings-changed') later.settingsChanged();
    else later.hear(channel, args);
  });
  deps.ipcMain.handle('get-sessions-later', () => later.given());
  deps.ipcMain.handle('set-session-later', (_event: unknown, sessionId: unknown, value: unknown) => later.set(sessionId, value));
  setInterval(() => {
    later.look();
  }, LOOK_EVERY_MS).unref();
}
