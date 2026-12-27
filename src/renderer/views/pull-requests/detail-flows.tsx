// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The dialogs of an open pull request (Delete comment, Review changes, Change
// base), its sidebar pickers, and what the Commits, Checks and Files changed
// tabs ask GitHub for. detail.tsx gives them out.
import { FormDialog } from '../../ui/FormDialog';
import type { JobLog } from './commits-checks-helpers';
import type { PrMessage } from './conversation';
import { api, prdAfterChange, prdEdit, prdLoad, prdRefresh, said } from './detail-data';
import { PrChangeBaseBody, PrDeleteBody, PrReviewBody, openPrOverlay } from './detail-dialogs';
import type { BranchesResult, PrOverlayHandle, ReviewForm } from './detail-dialogs';
import { prBaseChoices, prdCommentType, type DetailCtx, type DetailPr, type Head, type TabState } from './detail-model';
import type { Answer } from './pr-api';
import { closeOpenSidePicker, openPrSidePicker, type PickItem } from './side-picker';
import type { PrTarget } from './tab-dialogs';
import { host } from './tab-host';
import { prDetails, prRemoteOpts, prRepoState, type FilesEntry, type PrFile, type Project } from './tab-model';
import { prLoad } from './tab-reading';

export function prdDeleteDialog(ctx: DetailCtx, message: PrMessage): PrOverlayHandle {
  return openPrOverlay((close) => (
    <FormDialog
      title="Delete comment"
      primaryLabel="Delete"
      primaryDanger
      focusSelector=".gg-dialog-cancel"
      onCancel={close}
      onSubmit={async () => {
        const result = await prdEdit(ctx, { kind: 'comment-delete', type: prdCommentType(message), id: message.id });
        if (!result.ok) throw new Error(result.error || 'GitHub did not delete it.');
        close();
        prdAfterChange(ctx, { tabs: ['conversation'], notice: said(result) });
      }}
    >
      <PrDeleteBody author={message.author} />
    </FormDialog>
  ));
}

/** The review to send: the form's verdict and text, and one's pending review. */
function reviewParams(ctx: DetailCtx, form: ReviewForm): Record<string, unknown> {
  const head = ctx.d.conversation?.pr;
  const pullRequestId = head?.id || ctx.pr.id;
  if (!pullRequestId) throw new Error('Read the conversation first: open the Conversation tab.');
  const params: Record<string, unknown> = { kind: 'review', pullRequestId, event: form.event };
  if (form.body.trim()) params.body = form.body;
  if (head?.pendingReviewId) params.pendingReviewId = head.pendingReviewId;
  return params;
}

/** Submit a review of the pull request: what the dialog's form holds. */
async function submitReview(ctx: DetailCtx, form: ReviewForm, close: () => void): Promise<void> {
  const result = await prdEdit(ctx, reviewParams(ctx, form));
  if (!result.ok) throw new Error(result.error || 'GitHub did not take the review.');
  close();
  prdAfterChange(ctx, { tabs: ['conversation'], notice: said(result) });
}

export function prdReviewDialog(ctx: DetailCtx): PrOverlayHandle {
  const head = ctx.d.conversation?.pr;
  const pr = ctx.pr;
  const mine = head ? head.mine : !!pr.viewerDidAuthor;
  const form: ReviewForm = { body: '', event: 'COMMENT' };
  return openPrOverlay((close) => (
    <FormDialog title={`Review #${pr.number}`} primaryLabel="Submit review" focusSelector="#pr-review-body" onCancel={close} onSubmit={() => submitReview(ctx, form, close)}>
      <PrReviewBody mine={!!mine} form={form} />
    </FormDialog>
  ));
}

/** Ask GitHub for the new base, then read again what the old one gave. */
async function changeBase({ project, state, repoPath, pr }: PrTarget, base: string | null, close: () => void): Promise<void> {
  const data = prRepoState(project.id, state, repoPath);
  if (!base) throw new Error('Choose a branch.');
  const result = await api('editPullRequest', project.id, repoPath, prRemoteOpts(data, { kind: 'base', pullRequestId: pr.id, base }));
  if (!result.ok) throw new Error(result.error || 'GitHub did not change the base.');
  close();
  state.dialogOpen = false;
  host().setNotice(project, state, { kind: 'ok', text: result.message });
  // New files and commits: what was read for the old base is dropped.
  for (const key of [...data.files.keys()]) if (key.startsWith(`${pr.number}@`)) data.files.delete(key);
  prDetails(data)?.delete(pr.number);
  void prLoad(project, state, repoPath, { quiet: true });
}

/** Change base…: the repository's branches, searched as one types, the current base and the head left out. */
export function prChangeBaseDialog(project: Project, state: TabState, repoPath: string, pr: DetailPr): void {
  const data = prRepoState(project.id, state, repoPath);
  let chosen: string | null = null;
  state.dialogOpen = true;
  openPrOverlay((close) => (
    <FormDialog
      title="Change base branch"
      className="pr-dialog"
      primaryLabel="Change base"
      focusSelector="#pr-base-search"
      onCancel={() => {
        close();
        state.dialogOpen = false;
      }}
      onSubmit={() => changeBase({ project, state, repoPath, pr }, chosen, close)}
    >
      <PrChangeBaseBody
        pr={pr}
        choices={prBaseChoices}
        read={(query) => api<BranchesResult & Answer>('getPullRequestBranches', project.id, repoPath, prRemoteOpts(data, { query }))}
        onChoose={(name) => {
          chosen = name;
        }}
      />
    </FormDialog>
  ));
}

/** What a sidebar section has chosen now, by the key its popover uses. */
function chosenNow(side: string, head: Head): Map<string, PickItem> {
  if (side === 'labels') return new Map<string, PickItem>(((head.labels || []) as PickItem[]).map((l) => [String(l.id), l]));
  if (side === 'assignees') return new Map<string, PickItem>(((head.assignees || []) as PickItem[]).map((a) => [String(a.id), a]));
  return new Map<string, PickItem>(((head.reviewers || []) as PickItem[]).filter((r) => r.kind !== 'team').map((r) => [String(r.login), r]));
}

/** Save what changed in a sidebar section; teams asked for a review stay asked. */
async function saveChosen(ctx: DetailCtx, side: string, head: Head, { current, chosen }: { current: Map<string, PickItem>; chosen: Set<string> }): Promise<void> {
  const add = [...chosen].filter((k) => !current.has(k));
  const remove = [...current.keys()].filter((k) => !chosen.has(k));
  if (!add.length && !remove.length) return;
  const teams = ((head.reviewers || []) as PickItem[]).filter((r) => r.kind === 'team' && r.state === 'REQUESTED').map((r) => r.login);
  const params = side === 'reviewers' ? { kind: 'reviewers', pullRequestId: head.id, users: [...chosen], teams } : { kind: side, pullRequestId: head.id, add, remove };
  const result = await prdEdit(ctx, params);
  if (!result.ok) {
    host().setNotice(ctx.project, ctx.state, { kind: 'error', text: result.error || 'GitHub did not take the change.' });
    return;
  }
  prdAfterChange(ctx, { tabs: ['conversation'], list: side === 'reviewers', notice: said(result) });
}

/**
 * The popover of a sidebar section: a filter and a checkbox per label or
 * person, from the repository's own (gh). Closing it saves what changed, as
 * GitHub's sidebar does.
 */
export function prdOpenSidePicker(ctx: DetailCtx, side: string, button: HTMLElement): void {
  // A click on a gear while the popover is open closes it.
  if (closeOpenSidePicker()) return;
  const head = ctx.d.conversation?.pr;
  if (!head) return;
  const kind = side === 'labels' ? 'labels' : 'users';
  const current = chosenNow(side, head);
  const picker: Parameters<typeof openPrSidePicker>[0] = {
    side,
    anchor: button,
    current,
    read: (query) => api<Answer & { items?: PickItem[] }>('getPullRequestCandidates', ctx.project.id, ctx.repoPath, prRemoteOpts(ctx.data, { kind, query: query || null })),
    onClose: (chosen) => saveChosen(ctx, side, head, { current, chosen }),
  };
  // A head may name no author: the popover then leaves nobody out.
  openPrSidePicker(Object.assign(picker, { author: head.author }));
}

export async function prdLoadCommitFiles(ctx: DetailCtx, oid: string): Promise<void> {
  const { d } = ctx;
  if (d.commitFiles.get(oid)?.loading) return;
  const entry: FilesEntry = { loading: true };
  d.commitFiles.set(oid, entry);
  const result = await api('getPullRequestCommitFiles', ctx.project.id, ctx.repoPath, prRemoteOpts(ctx.data, { sha: oid }));
  if (d.commitFiles.get(oid) !== entry) return;
  d.commitFiles.set(oid, result.ok ? { files: result.files || [], truncated: !!result.truncated } : { error: result.error || "The commit's files could not be read." });
  prdRefresh(ctx);
}

export async function prdLoadLog(ctx: DetailCtx, jobId: number): Promise<void> {
  const { d } = ctx;
  const entry: JobLog = { loading: true };
  d.logs.set(jobId, entry);
  const result = await api('getPullRequestJobLog', ctx.project.id, ctx.repoPath, prRemoteOpts(ctx.data, { jobId }));
  if (d.logs.get(jobId) !== entry) return;
  d.logs.set(jobId, result.ok ? { text: result.text || '', truncated: !!result.truncated } : { error: result.error || 'The log could not be read.' });
  prdRefresh(ctx);
}

/** A re-run through GitHub. True once it was taken (the button then stays disabled until the checks are painted again). */
export async function prdRerun(ctx: DetailCtx, params: Record<string, unknown>): Promise<boolean> {
  const result = await prdEdit(ctx, params);
  if (!result.ok) {
    host().setNotice(ctx.project, ctx.state, { kind: 'error', text: result.error || 'GitHub did not start it again.' });
    return false;
  }
  host().setNotice(ctx.project, ctx.state, { kind: 'ok', text: result.message });
  // GitHub takes a moment to queue the jobs again.
  setTimeout(() => {
    void prdLoad(ctx, 'checks', { quiet: true });
  }, 3000);
  return true;
}

/** The files marked viewed, by path, made when GitHub's were not read. */
function viewedMap(d: DetailCtx['d']): Record<string, string> {
  const map = d.viewed?.map || {};
  if (!d.viewed?.map) d.viewed = { map, loadedAt: Date.now() };
  return map;
}

/** Mark a file viewed or not: shown at once, taken back if GitHub refuses. A viewed file's diff closes. */
export async function prdToggleViewed(ctx: DetailCtx, file: Pick<PrFile, 'path'>, viewed: boolean, openPaths?: Set<string> | null): Promise<void> {
  const map = viewedMap(ctx.d);
  const before = map[file.path];
  if (viewed) {
    map[file.path] = 'VIEWED';
    openPaths?.delete(file.path);
  } else Reflect.deleteProperty(map, file.path);
  prdRefresh(ctx);
  const result = await prdEdit(ctx, { kind: viewed ? 'viewed' : 'unviewed', pullRequestId: ctx.pr.id, path: file.path });
  if (!result.ok) {
    if (before) map[file.path] = before;
    else Reflect.deleteProperty(map, file.path);
    host().setNotice(ctx.project, ctx.state, { kind: 'error', text: result.error || 'GitHub did not take it.' });
    prdRefresh(ctx);
  }
}
