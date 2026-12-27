// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// main.ts trusts the folders a call added to a project, looked up by the project's id: a call of the Mercurial tab
// carries the id scoped to Mercurial, which no project has.

import { splitVcsId } from '../../shared/src/vcs-id';

/** main.ts's trustingNewFolders(). */
export type TrustingNewFolders = <A extends unknown[]>(fn: (id: string, ...args: A) => unknown) => (id: string, ...args: A) => Promise<unknown>;

/** trustingNewFolders that reads the project's folders by its plain id, and calls `fn` with the id as it came. */
export const trustingScoped =
  (trusting: TrustingNewFolders) =>
  <A extends unknown[]>(fn: (id: string, ...args: A) => unknown) => {
    const run = trusting<[string, ...A]>((_project, id, ...args) => fn(id, ...args));
    return (id: string, ...args: A): Promise<unknown> => run(splitVcsId(id).projectId, id, ...args);
  };
