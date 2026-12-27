// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The check of the installation: each part is asked when a page or a phone asks for it, never at the start of the app. A
// few run at once, each with a time limit, so one that does not answer keeps no other waiting for long. Two that ask for
// the same part at the same time get one answer. What a part looks at is in parts.ts.
import type { InstallationFinding, InstallationPart, InstallationRow } from '../../../shared/src/installation';

/** A part and how it is checked. */
export interface PartCheck extends InstallationPart {
  check: () => Promise<InstallationFinding> | InstallationFinding;
}

export interface InstallationDeps {
  parts: readonly PartCheck[];
  log: { warn(...args: unknown[]): void };
  /** How many checks run at once. */
  atOnce?: number;
  limitMs?: number;
}

const AT_ONCE = 3;
/** Longer than the time a program has to say its version (programs.ts): this is for what no such limit holds. */
const LIMIT_MS = 25_000;

const TOO_LATE: InstallationFinding = { state: 'unknown', text: 'It did not answer in time. The computer may be busy: check again.' };
const FAILED: InstallationFinding = { state: 'unknown', text: 'It could not be checked. The log says why.' };

export class Installation {
  readonly #deps: InstallationDeps;
  readonly #asked = new Map<string, Promise<InstallationRow>>();
  readonly #waiting: (() => void)[] = [];
  #free: number;

  constructor(deps: InstallationDeps) {
    this.#deps = deps;
    this.#free = deps.atOnce ?? AT_ONCE;
  }

  parts(): InstallationPart[] {
    return this.#deps.parts.map(({ id, label }) => ({ id, label }));
  }

  /** How a part is now; `null` for a part there is not. */
  check(id: unknown): Promise<InstallationRow> | null {
    const part = this.#deps.parts.find((one) => one.id === id);
    if (!part) return null;
    const asked = this.#asked.get(part.id);
    if (asked) return asked;
    const answer = this.#inTurn(part).finally(() => {
      this.#asked.delete(part.id);
    });
    this.#asked.set(part.id, answer);
    return answer;
  }

  /** The time limit starts with the check, not while it waits for its turn. */
  async #inTurn(part: PartCheck): Promise<InstallationRow> {
    if (this.#free > 0) this.#free -= 1;
    else
      await new Promise<void>((resolve) => {
        this.#waiting.push(resolve);
      });
    try {
      return { id: part.id, label: part.label, ...(await this.#answerOf(part)) };
    } finally {
      const next = this.#waiting.shift();
      if (next) next();
      else this.#free += 1;
    }
  }

  async #answerOf({ id, check }: PartCheck): Promise<InstallationFinding> {
    let timer: NodeJS.Timeout | undefined;
    const late = new Promise<InstallationFinding>((resolve) => {
      timer = setTimeout(resolve, this.#deps.limitMs ?? LIMIT_MS, TOO_LATE);
    });
    try {
      return await Promise.race([Promise.resolve().then(check), late]);
    } catch (err) {
      this.#deps.log.warn(`[installation] ${id} could not be checked`, err);
      return FAILED;
    } finally {
      clearTimeout(timer);
    }
  }
}
