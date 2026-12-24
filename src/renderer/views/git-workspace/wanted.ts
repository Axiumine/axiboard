// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What the user asked to see in a view of the Git tab before that view was open (a row of the project's Overview): a pull
// request, an issue, a run. The view takes it when it comes on screen. One that no view took in a while is dropped: the
// user has moved on, and must not be taken there at the next visit.

/** Longer than a view takes to know its repositories. */
export const WANTED_MS = 60_000;

export class Wanted<T> {
  readonly #wanted = new Map<string, { what: T; at: number }>();

  /** Ask the view of the folder at `path` to show it once it is on screen. */
  want(projectId: string, path: string, what: T): void {
    this.#wanted.set(`${projectId}\n${path}`, { what, at: Date.now() });
  }

  /** The one wanted there; null when there is none, or not any more. */
  of(projectId: string, path: string): T | null {
    const one = this.#wanted.get(`${projectId}\n${path}`);
    if (one && Date.now() - one.at < WANTED_MS) return one.what;
    this.drop(projectId, path);
    return null;
  }

  /** The same, once. */
  take(projectId: string, path: string): T | null {
    const what = this.of(projectId, path);
    this.drop(projectId, path);
    return what;
  }

  drop(projectId: string, path: string): void {
    this.#wanted.delete(`${projectId}\n${path}`);
  }
}
