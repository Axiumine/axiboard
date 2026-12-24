// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The issue the user asked to see before the Issues view was open (a row of the project's Overview), GitHub's or GitLab's:
// the view opens its page when it comes on screen, in place of the list, and says so when it is not open any more.
import { Wanted } from '../git-workspace/wanted';

export interface WantedIssue {
  number: number;
  /** It is not open any more: what the user pressed shows an old state. */
  onGone: () => void;
}

export const wantedIssues = new Wanted<WantedIssue>();
export const wantedGitlabIssues = new Wanted<WantedIssue>();

/** The page of an issue, as its view has it. */
interface IssuePlace {
  /** Turns the view to the page, and reads it. */
  open: () => Promise<void>;
  /** What was read of it. */
  detail: () => { head: { state: 'OPEN' | 'CLOSED' } | null; error: string | null; loading: boolean };
  /** The page is still the one on screen. */
  isShown: () => boolean;
  say: (text: string) => void;
}

/** Opens the page of one asked for from elsewhere: it is read now, and tells whether that is still open. */
export async function showWantedIssue({ number, onGone }: WantedIssue, page: IssuePlace): Promise<void> {
  await page.open();
  const { head, error, loading } = page.detail();
  // Still loading: the user asked for it again meanwhile, and its page will tell.
  if (loading || (head?.state === 'OPEN' && !error)) return;
  onGone();
  // One that could not be read says why in its page.
  if (!error && page.isShown()) page.say(`#${number} is no longer open.`);
}
