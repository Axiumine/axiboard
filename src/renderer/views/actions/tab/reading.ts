// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What the tab reads from main: a repository's workflows, a page of its runs,
// the form that runs a workflow by hand and a workflow file, each kept in the
// repository's data and drawn when it lands.
import type { ActionsTabController } from './controller';
import { actApi, actEntry, actRemoteOpts, actRunsKey, actWorkflow } from './data';
import type { Answer } from './data';
import type { DispatchForm, Entry, Page, RepoData, RunsAnswer, WorkflowFile } from './types';
import { dropOldest } from '../run/store';

/** `maxAge`: a list the app has had for no longer than this will do. */
export interface ReadOptions {
  quiet?: boolean;
  maxAge?: number;
}

export const ACT_STALE_MS = 60_000;

let actSeq = 0;

function entryIn<T>(map: Map<string, Entry<T>>, key: string): Entry<T> {
  let entry = map.get(key);
  if (!entry) {
    entry = actEntry<T>();
    map.set(key, entry);
  }
  return entry;
}

function keepWorkflows(data: RepoData, result: Answer): void {
  const entry = data.workflows;
  entry.loading = false;
  if (Array.isArray(result.remotes)) data.remotes = result.remotes;
  if (result.ok) {
    entry.data = { workflows: result.workflows || [], lockfile: !!result.lockfile };
    entry.error = null;
    entry.errorCode = null;
    entry.loadedAt = Date.now();
    data.repo = result.repo || data.repo;
    if (result.rate) data.rate = result.rate;
  } else {
    entry.error = result.error ?? null;
    entry.errorCode = result.code || null;
  }
}

/** Draw what the workflows change, when their repository is still the one on screen. */
function showWorkflows(controller: ActionsTabController, repoPath: string, ok: boolean | undefined): void {
  if (!controller.mounted || controller.state.selectedRepo !== repoPath) return;
  const data = controller.repoData(repoPath);
  if (!ok && data.page.kind === 'runs') {
    controller.mainError = data.workflows;
    controller.bump();
  } else if (data.page.kind === 'runs' && data.page.workflowId) {
    controller.paintMain();
    void controller.loadDispatchInfo(repoPath, data.page.workflowId);
  } else {
    controller.summary = controller.summaryText(data);
    controller.bump();
  }
}

export async function readWorkflows(controller: ActionsTabController, repoPath: string, quiet: boolean): Promise<void> {
  const data = controller.repoData(repoPath);
  const entry = data.workflows;
  const request = ++actSeq;
  entry.request = request;
  entry.loading = true;
  if (!quiet) controller.bump();
  const result = await actApi('getActionsWorkflows', controller.project.id, repoPath, actRemoteOpts(data));
  if (entry.request !== request) return;
  keepWorkflows(data, result);
  showWorkflows(controller, repoPath, result.ok);
}

function keepRuns(data: RepoData, entry: Entry<RunsAnswer>, result: Answer & RunsAnswer): void {
  entry.loading = false;
  if (Array.isArray(result.remotes)) data.remotes = result.remotes;
  if (result.ok) {
    entry.data = result;
    entry.error = null;
    entry.loadedAt = Date.now();
    if (result.rate) data.rate = result.rate;
  } else {
    entry.error = result.error ?? null;
    entry.errorCode = result.code || null;
  }
}

/** A quiet read that failed says so, when the list on screen is an older one. */
function tellStaleRuns(controller: ActionsTabController, entry: Entry<RunsAnswer>, result: Answer, quiet: boolean): void {
  if (!result.ok && quiet && entry.data) controller.setNotice({ kind: 'error', text: result.error || '' });
}

function runsShown(controller: ActionsTabController, repoPath: string, data: RepoData, key: string): boolean {
  return controller.state.selectedRepo === repoPath && data.page.kind === 'runs' && actRunsKey(data) === key;
}

export async function readRuns(controller: ActionsTabController, { quiet = false, ...age }: ReadOptions): Promise<void> {
  const current = controller.current();
  if (!current) return;
  const { repo, data } = current;
  const key = actRunsKey(data);
  const entry = entryIn(data.runs, key);
  const request = ++actSeq;
  entry.request = request;
  entry.loading = true;
  if (!quiet) controller.paintMain();
  const workflowId = data.page.kind === 'runs' ? data.page.workflowId || null : null;
  const result = await actApi<RunsAnswer>(
    'getActionsRuns',
    controller.project.id,
    repo.path,
    actRemoteOpts(data, {
      workflowId,
      page: data.pageNo,
      perPage: 25,
      query: data.query.trim(),
      ...age,
    }),
  );
  if (entry.request !== request) return;
  keepRuns(data, entry, result);
  tellStaleRuns(controller, entry, result, quiet);
  // Keep the map small: the pages read last stay.
  dropOldest(data.runs, 40);
  if (runsShown(controller, repo.path, data, key)) controller.paintMain();
  controller.schedule();
}

export async function readDispatchInfo(controller: ActionsTabController, repoPath: string, workflowId: number | string): Promise<void> {
  const data = controller.repoData(repoPath);
  const workflow = actWorkflow(data, workflowId);
  if (!workflow || workflow.dynamic) return;
  const entry = entryIn<DispatchForm>(data.dispatch, `${workflow.id}@`);
  if (entry.loading || (entry.data && Date.now() - entry.loadedAt < ACT_STALE_MS)) return;
  entry.loading = true;
  const result = await actApi<DispatchForm>('getActionsDispatchForm', controller.project.id, repoPath, actRemoteOpts(data, { workflowId: workflow.id }));
  entry.loading = false;
  if (result.ok) {
    entry.data = result;
    entry.loadedAt = Date.now();
  } else {
    entry.error = result.error ?? null;
  }
  if (data.page.kind === 'runs' && String(data.page.workflowId) === String(workflow.id)) controller.paintMain();
}

/** Whether the page on screen shows this file: a run's tab shows it too. */
function showsFile(page: Page, filePath: string, ref: string): boolean {
  if (page.kind === 'run') return page.tab === 'workflow';
  return page.kind === 'file' && page.path === filePath && page.ref === ref;
}

export async function readFile(controller: ActionsTabController, filePath: string, ref: string): Promise<void> {
  const current = controller.current();
  if (!current) return;
  const { repo, data } = current;
  const entry = entryIn<WorkflowFile>(data.files, `${filePath}@${ref}`);
  entry.loading = true;
  controller.paintMain();
  const result = await actApi<WorkflowFile>('getActionsWorkflowFile', controller.project.id, repo.path, actRemoteOpts(data, { path: filePath, ref }));
  entry.loading = false;
  if (result.ok) {
    entry.data = result;
    entry.error = null;
  } else {
    entry.error = result.error ?? null;
    entry.errorCode = result.code || null;
  }
  if (showsFile(data.page, filePath, ref)) controller.paintMain();
}
