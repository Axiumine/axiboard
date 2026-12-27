// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What the pickers of GitHub's and GitLab's forms choose from: labels, people, milestones and branches, in one shape.
import { useQuery } from '@tanstack/react-query';

import type { RepoRef } from '@/issues/model';
import { useConnection } from '@/store/connection';
import { ask } from '@/worktrees/queries';

/** One thing to choose: `key` is what the change sends (an id, or a label's name on GitLab). */
export type Choice = { key: string; label: string; color?: string };

export type ChoiceKind = 'labels' | 'users' | 'milestones' | 'branches';
export type ChoiceSource = { service: 'github' | 'gitlab-issue' | 'gitlab-mr'; ref: RepoRef };

type Item = { id?: string | number; name?: string; login?: string; username?: string; title?: string; color?: string };
type Answer = { ok?: boolean; error?: string; items?: Item[]; branches?: string[]; defaultBranch?: string | null };

const READ_TIMEOUT_MS = 75_000;

/** A repository's options as the computer's methods take them. */
export const withRemote = (ref: RepoRef, extra: Record<string, unknown> = {}) => (ref.remote ? { remote: ref.remote, ...extra } : { ...extra });

function methodOf({ service }: ChoiceSource, kind: ChoiceKind) {
  if (service === 'gitlab-issue') return 'get-gitlab-issue-candidates';
  if (service === 'gitlab-mr') return 'get-gitlab-merge-request-candidates';
  if (kind === 'branches') return 'get-pull-request-branches';
  return kind === 'milestones' ? 'get-issue-candidates' : 'get-pull-request-candidates';
}

function choiceOf({ service }: ChoiceSource, kind: ChoiceKind, item: Item): Choice {
  const label = kind === 'users' ? item.login || item.username || item.name || '' : kind === 'milestones' ? item.title || '' : item.name || '';
  // GitLab's labels are sent by name; everything else by its id.
  const key = kind === 'branches' || (kind === 'labels' && service !== 'github') ? label : String(item.id);
  return { key, label, color: item.color || undefined };
}

export function useChoices(source: ChoiceSource, kind: ChoiceKind, query: string, enabled: boolean) {
  const online = useConnection((s) => s.status.state === 'online');
  const { ref } = source;
  return useQuery({
    queryKey: ['forge-choices', source.service, ref.projectId, ref.folder, ref.remote ?? '', kind, query],
    queryFn: async () => {
      const opts = source.service === 'github' && kind === 'branches' ? { query: query || null } : { kind, query: query || null };
      const answer = await ask<Answer>(methodOf(source, kind), [ref.projectId, ref.folder, withRemote(ref, opts)], READ_TIMEOUT_MS);
      if (!answer.ok) throw new Error(answer.error || 'The list could not be read.');
      const items: Item[] = answer.branches ? answer.branches.map((name) => ({ name })) : (answer.items ?? []);
      return { choices: items.map((item) => choiceOf(source, kind, item)), defaultBranch: answer.defaultBranch || '' };
    },
    enabled: enabled && online,
    staleTime: 30_000,
  });
}

/** What was added and what was taken away, by key. */
export function changed(before: readonly Choice[], after: readonly Choice[]): { add: string[]; remove: string[] } {
  const keys = (list: readonly Choice[]) => new Set(list.map((item) => item.key));
  const had = keys(before);
  const has = keys(after);
  return { add: [...has].filter((key) => !had.has(key)), remove: [...had].filter((key) => !has.has(key)) };
}
