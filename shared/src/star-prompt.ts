// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// When the box that asks for a star on GitHub is due, under the projects list: after an hour of use; its X puts it away
// for 30 days on the clock, not of use; settled (the star is there, or it was asked for and no account can tell), it
// never comes back.

type StarState = { usageMs: number; hiddenUntil: number; settled: boolean };

const MINUTE = 60 * 1000;
const HOUR = 60 * MINUTE;
const AWAY = 30 * 24 * HOUR;
/** The most one step of use may add: steps are of a minute, and a longer one is a computer that slept. */
const MAX_STEP = 2 * MINUTE;

const count = (value: unknown): number => (typeof value === 'number' && Number.isFinite(value) && value > 0 ? value : 0);

/** The state as saved, made whole. */
function starState(saved: unknown): StarState {
  const s = (saved ?? {}) as Partial<Record<keyof StarState, unknown>>;
  return { usageMs: count(s.usageMs), hiddenUntil: count(s.hiddenUntil), settled: s.settled === true };
}

/** A month that ends more than a month ahead comes from a clock set back since: it does not hold the box away. */
function starBoxDue({ usageMs, hiddenUntil, settled }: StarState, now: number): boolean {
  const away = hiddenUntil > now && hiddenUntil - now <= AWAY;
  return !settled && usageMs >= HOUR && !away;
}

function addUsage(state: StarState, ms: number): StarState {
  return { ...state, usageMs: state.usageMs + Math.min(count(ms), MAX_STEP) };
}

function putAway(state: StarState, now: number): StarState {
  return { ...state, hiddenUntil: now + AWAY };
}

function settle(state: StarState): StarState {
  return { ...state, settled: true };
}

/** What GitHub says of the repository and the account in use: starred or not, no account to ask about, or no answer. */
type GithubStar = 'starred' | 'not-starred' | 'no-account' | 'error';

interface StarPromptDeps {
  /** Whether the account in use has starred the repository. */
  ask: () => Promise<GithubStar>;
  show: (due: boolean) => void;
  /** Opens the repository's page. */
  open: () => void;
  /** What `save` kept, of this app alone. */
  load: () => unknown;
  save: (state: StarState) => void;
}

/** The box without its looks: it counts the time of use, asks GitHub about the account only once the box is due, and says when it shows. */
class StarPrompt {
  private readonly deps: StarPromptDeps;
  /** What GitHub said, while the box shows for it. */
  private answer: 'not-starred' | 'no-account' | null = null;
  private asking = false;
  /** GitHub did not answer: not again before this time. */
  private retryAt = 0;

  constructor(deps: StarPromptDeps) {
    this.deps = deps;
  }

  /** `ms` more of use. */
  async use(ms: number): Promise<void> {
    this.change((state) => addUsage(state, ms));
    if (!this.answer && starBoxDue(this.load(), Date.now())) await this.ask();
    this.refresh();
  }

  /** The X. */
  close(): void {
    this.change((state) => putAway(state, Date.now()));
    this.done();
  }

  /** Star was pressed: the account is asked about again in a month, or never when there is none to ask about. */
  star(): void {
    this.deps.open();
    this.change(this.answer === 'no-account' ? settle : (state) => putAway(state, Date.now()));
    this.done();
  }

  private load(): StarState {
    return starState(this.deps.load());
  }

  private done(): void {
    this.answer = null;
    this.refresh();
  }

  private refresh(): void {
    this.deps.show(this.answer !== null && starBoxDue(this.load(), Date.now()));
  }

  private change(step: (state: StarState) => StarState): void {
    this.deps.save(step(this.load()));
  }

  private async ask(): Promise<void> {
    if (this.asking || Date.now() < this.retryAt) return;
    this.asking = true;
    const star = await this.deps.ask().catch((): GithubStar => 'error');
    this.asking = false;
    if (star === 'error') this.retryAt = Date.now() + HOUR;
    else if (star === 'starred') this.change(settle);
    else this.answer = star;
  }
}

export type { StarState, GithubStar, StarPromptDeps };

export { StarPrompt, addUsage, putAway, settle, starBoxDue, starState };
