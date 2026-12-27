// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The box that asks for a star on GitHub, without its looks (StarBox.tsx): it counts the time of use, asks GitHub about
// the account only once the box is due (src/main/github-star.ts), and says when the box shows.
import { REPOSITORY_URL, type GithubStar } from '../../../common/repository';
import { HOUR, addUsage, putAway, settle, starBoxDue, starState, type StarState } from './star-state';

const STORAGE_KEY = 'starBox';

export interface StarPromptDeps {
  /** Whether the account in use has starred the repository. */
  ask(): Promise<GithubStar>;
  show(due: boolean): void;
  open(url: string): void;
}

function load(): StarState {
  try {
    return starState(JSON.parse(localStorage.getItem(STORAGE_KEY) ?? 'null'));
  } catch {
    return starState(null);
  }
}

export class StarPrompt {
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
    if (!this.answer && starBoxDue(load(), Date.now())) await this.ask();
    this.refresh();
  }

  /** The X. */
  close(): void {
    this.change((state) => putAway(state, Date.now()));
    this.done();
  }

  /** Star was pressed: the account is asked about again in a month, or never when there is none to ask about. */
  star(): void {
    this.deps.open(REPOSITORY_URL);
    this.change(this.answer === 'no-account' ? settle : (state) => putAway(state, Date.now()));
    this.done();
  }

  private done(): void {
    this.answer = null;
    this.refresh();
  }

  private refresh(): void {
    this.deps.show(this.answer !== null && starBoxDue(load(), Date.now()));
  }

  private change(step: (state: StarState) => StarState): void {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(step(load())));
    } catch {
      /* a full storage: counted again next time */
    }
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
