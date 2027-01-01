// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What was read and chosen about the conflicts of a request, kept while its head commit stays the same, so that a page
// opened again shows them as they were left. And the request they are about.
import type { RepoRef } from '@axiboard/shared/issues-model';
import { conflictItem, conflictPrompt, type AgentRequest } from '@axiboard/shared/pull-conflicts-model';
import type { BlockChoice, ConflictsAnswer, ConflictsAsk, ResolveAnswer } from '@axiboard/shared/remote/dto-conflicts';
import type { Link } from '../../link/link';
import type { Shell } from '../../ui/hooks';
import { createStore, type Store } from '../../ui/store';

/** A request with conflicts: where it is, what it goes into and what it comes from. */
export interface Conflicted {
  readonly ref: RepoRef;
  readonly forge: 'github' | 'gitlab';
  readonly number: number;
  readonly base: string;
  readonly branch: string;
  /** The head commit: what was read is of it. */
  readonly head: string;
  /** owner/repo; for GitLab the host and the project's path with a space between them. */
  readonly project: string;
}

export const askOf = ({ ref, forge, number, base }: Conflicted): ConflictsAsk => ({ forge, remote: ref.remote, number, base });

export const requestOf = ({ ref, forge, number, base }: Conflicted): string => [ref.projectId, ref.folder, forge, ref.remote ?? '', number, base].join('\n');

export interface Kept {
  readonly head: string;
  found: ConflictsAnswer | null;
  /** The choices made, by the path (a side's file) or by `blockKey` (a conflict). */
  readonly drafts: Map<string, BlockChoice>;
  sent: ResolveAnswer | null;
  /** The merge is being committed and pushed: no other is sent, from a page opened again either. */
  pushing: boolean;
  /** Counts up at each change, for the page in sight to draw it. */
  readonly drawn: Store<number>;
}

export const redraw = (kept: Kept): void => kept.drawn.set((was) => was + 1);

const KEPT = new WeakMap<Link, Map<string, Kept>>();

/** The entry of a request: a new one for a new head commit. */
export function keptOf(link: Link, asked: Conflicted): Kept {
  const request = requestOf(asked);
  const mine = KEPT.get(link) ?? new Map<string, Kept>();
  KEPT.set(link, mine);
  const last = mine.get(request);
  if (last?.head === asked.head) return last;
  const kept: Kept = { head: asked.head, found: null, drafts: new Map(), sent: null, pushing: false, drawn: createStore(0) };
  mine.set(request, kept);
  return kept;
}

const ITEM_FILES = { github: 'github-pulls', gitlab: 'gitlab-mrs' };

/** Opens New session with the words that ask an agent to resolve them, naming the files if they were read. */
export function startResolving({ link, navigation }: Pick<Shell, 'link' | 'navigation'>, asked: Conflicted): void {
  const { ref, forge, number, project, branch, base } = asked;
  const { found } = keptOf(link, asked);
  const files = found && 'files' in found ? found.files.map((file) => file.path) : [];
  const request: AgentRequest = { forge, number, project, branch, base, repoPath: ref.folder };
  navigation.open('sessions.new', { projectId: ref.projectId, folder: ref.folder, focusOn: { prompt: conflictPrompt(request, files), planFile: ITEM_FILES[forge], planText: conflictItem(request) } });
}
