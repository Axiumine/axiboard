// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// A merge request's page and the changes made from it: reading its overview and its other parts (commits, changes,
// pipelines and their jobs), every change to GitLab (edit-gitlab-merge-request), and the new merge request page's
// reading and creating. They take the controller that holds the state (controller.ts), so its views repaint.
import { ask } from './api';
import type { MrsController } from './controller';
import { emptyDraft, emptyPartOf } from './model';
import type { Answer, JobView, MrDetail, OverviewAnswer, Part, PipelineView, Tab } from './model';

type PartName = 'commits' | 'changes' | 'pipelines';

/** Which field of main's answer holds the part's data. */
const FIELDS: Record<PartName, string> = { commits: 'commits', changes: 'files', pipelines: 'pipelines' };

/** The discussions of an overview: what was read, the error when they could not be, whether there were more. */
const timelineOf = (answer: OverviewAnswer): Pick<MrDetail, 'items' | 'timelineError' | 'truncated'> => ({
  items: answer.timeline?.items ?? [], timelineError: answer.timeline?.error ?? null, truncated: answer.timeline?.truncated === true,
});

function applyOverview(detail: MrDetail, answer: OverviewAnswer): void {
  if (!answer.ok) {
    detail.error = answer.error || 'Could not read the merge request.';
    return;
  }
  if (answer.head) detail.head = answer.head;
  Object.assign(detail, timelineOf(answer), { approvals: answer.approvals ?? null, me: answer.me ?? null, error: null });
}

const text = (value: unknown): string => (typeof value === 'string' ? value : '');

/** A merge request's overview: the merge request, its discussions and its approvals. */
export async function loadMr(ctl: MrsController, iid: number): Promise<void> {
  const detail = ctl.detailOf(iid);
  const request = ++detail.request;
  detail.loading = true;
  detail.error = null;
  ctl.bump();
  const answer = await ask<OverviewAnswer>('getGitlabMergeRequest', ctl.project.id, ctl.path, { remote: ctl.remote, iid, part: 'overview' });
  if (detail.request !== request) return;
  detail.loading = false;
  applyOverview(detail, answer);
  ctl.bump();
}

const partOf = (detail: MrDetail, name: PartName): Part<unknown> => detail[name];

/** The latest pipeline is shown with its jobs, as GitLab's page has it. */
function openLatest(ctl: MrsController, iid: number, latest: PipelineView | undefined): void {
  if (latest && !ctl.detailOf(iid).openPipelines.has(latest.id)) togglePipeline(ctl, iid, latest.id);
}

/** The commits, the changed files or the pipelines of a merge request. */
export async function loadPart(ctl: MrsController, iid: number, name: PartName): Promise<void> {
  const detail = ctl.detailOf(iid);
  const part = partOf(detail, name);
  const request = ++part.request;
  part.loading = true;
  part.error = null;
  ctl.bump();
  const answer = await ask('getGitlabMergeRequest', ctl.project.id, ctl.path, { remote: ctl.remote, iid, part: name });
  if (part.request !== request) return;
  part.loading = false;
  if (answer.ok) Object.assign(part, { data: answer[FIELDS[name]] ?? [], truncated: answer.truncated === true });
  else part.error = answer.error || `Could not read the ${name}.`;
  ctl.bump();
  if (name === 'pipelines' && answer.ok) openLatest(ctl, iid, (part.data as PipelineView[])[0]);
}

/** The jobs of one of the merge request's pipelines. */
export async function loadJobs(ctl: MrsController, iid: number, pipeline: number): Promise<void> {
  const detail = ctl.detailOf(iid);
  let part = detail.jobs.get(pipeline);
  if (!part) {
    part = emptyPartOf<JobView[]>();
    detail.jobs.set(pipeline, part);
  }
  const request = ++part.request;
  part.loading = true;
  part.error = null;
  ctl.bump();
  const answer = await ask('getGitlabMergeRequest', ctl.project.id, ctl.path, { remote: ctl.remote, iid, part: 'jobs', pipeline });
  if (part.request !== request) return;
  part.loading = false;
  if (answer.ok) Object.assign(part, { data: (answer.jobs as JobView[] | undefined) ?? [], truncated: answer.truncated === true });
  else part.error = answer.error || 'Could not read the jobs.';
  ctl.bump();
}

/** Show or hide the jobs of a pipeline; they are read the first time. */
export function togglePipeline(ctl: MrsController, iid: number, pipeline: number): void {
  const detail = ctl.detailOf(iid);
  if (detail.openPipelines.delete(pipeline)) ctl.bump();
  else {
    detail.openPipelines.add(pipeline);
    if (detail.jobs.get(pipeline)?.data) ctl.bump();
    else void loadJobs(ctl, iid, pipeline);
  }
}

/** Show a tab of the page; the part it draws is read when it was not. */
export function setTab(ctl: MrsController, iid: number, tab: Tab): void {
  const detail = ctl.detailOf(iid);
  detail.tab = tab;
  ctl.bump();
  if (tab === 'overview') return;
  const part = partOf(detail, tab);
  if (!part.data && !part.loading) void loadPart(ctl, iid, tab);
}

/** The page read again as it was: the overview, and the part on show; the others are read when they are shown. */
export async function reloadMr(ctl: MrsController, iid: number): Promise<void> {
  const detail = ctl.detailOf(iid);
  Object.assign(detail, { commits: emptyPartOf(), changes: emptyPartOf(), pipelines: emptyPartOf() });
  detail.jobs.clear();
  const reads = [loadMr(ctl, iid)];
  if (detail.tab !== 'overview') reads.push(loadPart(ctl, iid, detail.tab));
  await Promise.all(reads);
}

/** One change to GitLab: a line over the view says what is going on and how it ended; the list is read again when it is shown. */
export async function change(ctl: MrsController, params: Record<string, unknown>): Promise<Answer> {
  ctl.notice({ kind: 'busy', text: 'Saving…' });
  const answer = await ask('editGitlabMergeRequest', ctl.project.id, ctl.path, { remote: ctl.remote, ...params });
  if (!answer.ok) {
    ctl.notice({ kind: 'error', text: answer.error || 'GitLab did not take the change.' });
    return answer;
  }
  ctl.notice(typeof answer.message === 'string' && answer.message ? { kind: 'ok', text: answer.message } : null);
  ctl.data.loadedAt = 0;
  return answer;
}

/** A change to the open merge request, then its page read again. */
export async function changeMr(ctl: MrsController, iid: number, params: Record<string, unknown>): Promise<Answer> {
  const answer = await change(ctl, { iid, ...params });
  if (answer.ok) await reloadMr(ctl, iid);
  return answer;
}

/** The new merge request page: its draft, and the repository's templates. */
export async function openNewMr(ctl: MrsController): Promise<void> {
  const { data } = ctl;
  const draft = data.draft ?? emptyDraft();
  data.draft = draft;
  if (draft.templates) return;
  const answer = await ask('getGitlabMergeRequestCandidates', ctl.project.id, ctl.path, { remote: ctl.remote, kind: 'templates' });
  if (ctl.data.draft !== draft) return;
  draft.templates = answer.ok ? (answer.items as { name: string; path: string }[] | undefined) ?? [] : [];
  draft.templatesRef = text(answer.ref);
  if (!draft.defaultBranch) Object.assign(draft, { defaultBranch: draft.templatesRef, target: draft.target || draft.templatesRef });
  ctl.bump();
}

/** The text of a template becomes the description of the new merge request. */
export async function applyTemplate(ctl: MrsController, path: string): Promise<Answer> {
  const draft = ctl.data.draft;
  const answer = await ask('getGitlabMergeRequestCandidates', ctl.project.id, ctl.path, { remote: ctl.remote, kind: 'template', path, ref: draft?.templatesRef ?? '' });
  if (!answer.ok) {
    ctl.notice({ kind: 'error', text: answer.error || 'The template could not be read.' });
    return answer;
  }
  if (draft) {
    Object.assign(draft, { description: text(answer.text), templateVersion: draft.templateVersion + 1 });
    ctl.bump();
  }
  return answer;
}

/** The merge request written on the new merge request page is made on GitLab, and its page opens. */
export async function createMr(ctl: MrsController): Promise<Answer> {
  const draft = ctl.data.draft;
  if (!draft) return { error: 'There is no merge request to create.' };
  const answer = await change(ctl, {
    kind: 'create', sourceBranch: draft.source, targetBranch: draft.target, title: draft.title, description: draft.description, draft: draft.draft,
    squash: draft.squash, removeSourceBranch: draft.removeSourceBranch, labels: draft.labels.map(label => label.name),
    assigneeIds: draft.assignees.map(person => person.id), reviewerIds: draft.reviewers.map(person => person.id), milestoneId: draft.milestone?.id,
  });
  if (!answer.ok) return answer;
  const iid = (answer.result as { iid?: number } | null)?.iid;
  ctl.data.draft = null;
  ctl.go(iid ? { kind: 'mr', iid } : { kind: 'list' });
  return answer;
}
