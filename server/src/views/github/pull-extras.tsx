// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What stands over a pull request's page when there is something to say: it has conflicts, the factory made it, other
// open ones change the same files. With what each offers, and "Save as a trial for…" on one closed without a merge.
import { BANNER_LABELS, bannerText, canFeedback, FINAL_STAGES, jobOfPr } from '@axiboard/shared/factory-board-model';
import { isFullState } from '@axiboard/shared/factory-run-view';
import type { FactoryJobDto } from '@axiboard/shared/remote/dto-factory';
import type { Overlaps } from '../../../../src/common/pr-overlap';
import type { KeyBinding } from '../../ui/contract';
import { useLoaded, useShell, type Shell } from '../../ui/hooks';
import { plainText } from '../../ui/kit';
import { accepted, attempt } from '../../ui/attempt';
import type { Tone } from '../../ui/tone';
import { saveAsTrial } from '../agents/save-as-trial';
import { say } from '../factory/job-screen';
import { startResolving, type Conflicted } from '../forges/conflict-state';
import type { MenuEntry } from '../forges/dialogs';
import { useRepoDialogs } from '../forges/repo-name';
import { overlapLine, useOverlap } from '../forges/overlap';
import type { MessageContext } from './message-actions';

/** One of the things over the page: its line, its key and what the page's menu offers. */
export interface Extra {
  readonly line?: { readonly text: string; readonly tone: Tone } | undefined;
  readonly key?: KeyBinding | undefined;
  readonly entries: readonly MenuEntry[];
}

export interface ExtraPlaces {
  readonly conflicts: (asked: Conflicted) => void;
  readonly overlap: (found: Overlaps) => void;
}

function conflictsOf({ head, ref, repo }: MessageContext, places: ExtraPlaces, shell: Shell): Extra {
  // The repository's name is in what an agent is asked: nothing is offered until it is read.
  if (!repo || head.state !== 'OPEN' || head.mergeable !== 'CONFLICTING') return { entries: [] };
  const asked: Conflicted = { ref, forge: 'github', number: head.number, base: head.base, branch: head.head, head: head.headOid, project: repo.nameWithOwner };
  const show = (): void => places.conflicts(asked);
  return {
    line: { text: `This branch has conflicts with ${plainText(head.base)} · x shows them`, tone: 'warning' },
    key: { key: 'x', label: 'conflicts', run: show },
    entries: [
      { title: 'Show conflicts', run: show },
      { title: 'Resolve with an agent', run: () => startResolving(shell, asked) },
    ],
  };
}

function useOverlapExtra({ head, ref }: MessageContext, places: ExtraPlaces): Extra {
  const found = useOverlap({ ref, forge: 'github', number: head.number, open: head.state === 'OPEN' });
  if (!found) return { entries: [] };
  const show = (): void => places.overlap(found);
  return { line: { text: `${overlapLine(found, 'github')} · w shows them`, tone: 'muted' }, key: { key: 'w', label: 'same files', run: show }, entries: [{ title: 'Pull requests changing the same files', run: show }] };
}

/** The factory's job that made this pull request, while the factory is on. */
function useFactoryJob({ head, ref }: MessageContext): FactoryJobDto | undefined {
  const state = useLoaded(`pr-factory ${ref.projectId}`, async (link) => accepted(await link.request('get-factory-state', ref.projectId)), ['factory-changed']).data;
  return state?.enabled && isFullState(state) ? jobOfPr(state.jobs, { repoPath: ref.folder, pr: head }) : undefined;
}

function useFactoryExtra(context: MessageContext, shell: Shell): Extra {
  const job = useFactoryJob(context);
  if (!job) return { entries: [] };
  const { projectId } = context.ref;
  const tell = (mode: 'feedback' | 'reject'): Promise<boolean> => attempt(shell.dialogs, () => say(shell, { projectId, job }, mode));
  return {
    line: { text: `${plainText(bannerText(job.title))} · . for its job`, tone: 'accent' },
    entries: [
      { title: BANNER_LABELS.open, run: () => shell.navigation.open('factory.main', { projectId, focusOn: { jobId: job.id } }) },
      ...(canFeedback(job) ? [{ title: BANNER_LABELS.feedback, run: () => tell('feedback') }] : []),
      ...(FINAL_STAGES.includes(job.stage) ? [] : [{ title: BANNER_LABELS.reject, run: () => tell('reject') }]),
    ],
  };
}

/** Closed without a merge: its work was turned down. */
function trialOf({ head, ref }: MessageContext, shell: Shell): Extra {
  if (head.state !== 'CLOSED') return { entries: [] };
  const work = { projectId: ref.projectId, folder: ref.folder, head: head.headOid, base: head.base, title: plainText(head.title || `#${head.number}`) };
  return { entries: [{ title: 'Save as a trial for…', run: () => saveAsTrial(shell, work) }] };
}

export function usePullExtras(context: MessageContext, places: ExtraPlaces): readonly Extra[] {
  // What is asked from here names the repository, where there are several.
  const dialogs = useRepoDialogs()(context.ref.folder);
  const shell = { ...useShell(), dialogs };
  const factory = useFactoryExtra(context, shell);
  const overlap = useOverlapExtra(context, places);
  return [conflictsOf(context, places, shell), factory, overlap, trialOf(context, shell)];
}
