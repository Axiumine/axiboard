// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The self-hosted GitLab a repository's authors' pictures come from. Their addresses are sent to it, so it is set only
// after the desktop's question that names it, through the computer's own channel.
import type { Link } from '../../link/link';
import type { Dialogs } from '../../ui/contract';
import { useKeys, useShell } from '../../ui/hooks';
import { attempt, refused } from './failure';

interface Place {
  readonly id: string;
  readonly folder: string;
}

const question = (host: string): string => [`Send this repository's commit author email addresses to "${host}" for avatar lookup?`, '', 'Only confirm this for a self-hosted GitLab instance you trust — every avatar lookup for this repository will contact this host from now on.'].join('\n');

/** The host as it is saved; '' for none. */
async function savedHost(link: Link, { id, folder }: Place): Promise<string> {
  const saved = refused(await link.request('get-git-graph-repo-config', id, folder)).config?.['avatarsSelfHostedGitLabHost'];
  return typeof saved === 'string' ? saved : '';
}

async function askHost(link: Link, dialogs: Dialogs, place: Place): Promise<void> {
  const current = await savedHost(link, place);
  const typed = await dialogs.prompt({ title: 'Self-hosted GitLab host for avatars', verb: 'save', label: 'Host name; empty clears it', initial: current });
  if (typed === null || typed.trim() === current) return;
  const host = typed.trim();
  if (host && !(await dialogs.confirm({ title: 'Confirm Self-Hosted GitLab Host', text: question(host), yes: 'Confirm', allows: true }))) return;
  const answer = refused(await link.computer('confirm-git-graph-avatars-gitlab-host', place.id, place.folder, host || null));
  if (answer.cancelled) throw new Error('The host was not set');
  dialogs.notice('Saved');
}

/** ctrl+g, in the repository's settings. */
export function useGitLabHostKey(focused: boolean, place: Place): void {
  const { link, dialogs } = useShell();
  const run = (): void => void attempt(dialogs, 'GitLab host', () => askHost(link, dialogs, place));
  useKeys(focused, [{ key: 'ctrl+g', label: 'GitLab avatar host', run }]);
}
