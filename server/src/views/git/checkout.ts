// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What is checked out in a repository when an action is asked, and whether it still is once the user has said yes:
// agents work in these folders too, and what is asked is what must be done.
import type { Link } from '../../link/link';
import { refused } from './failure';

export interface Checkout {
  /** null when HEAD is detached. */
  readonly branch: string | null;
  /** The commit HEAD is on, as short as the computer says it; '' when it says none. */
  readonly head: string;
}

export async function readCheckout(link: Link, id: string, folder: string): Promise<Checkout> {
  const info = refused(await link.request('get-project-git-info', id));
  const repo = info.repositories?.find((one) => one.path === folder);
  return { branch: (repo && !repo.detached && repo.branch) || null, head: repo?.head ?? '' };
}

const AGAIN = 'Look at the History and try again.';

const where = ({ branch }: Checkout): string => (branch ? `the checked-out branch is now '${branch}'` : 'HEAD is now detached');

/** Why an action asked about `seen` is not to run on `now`; '' when it is. With `commit`, no commit may be new. */
export function movedText(seen: Checkout, now: Checkout, commit: boolean): string {
  if (now.branch !== seen.branch) return `Nothing was done: ${where(now)}. ${AGAIN}`;
  // A detached HEAD is nothing but its commit.
  if (now.head === seen.head || (now.branch && !commit)) return '';
  return `Nothing was done: HEAD is on another commit than when you asked. ${AGAIN}`;
}
