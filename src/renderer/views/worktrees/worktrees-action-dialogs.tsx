// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The Worktrees tab's prune, merged-worktrees and settings dialogs
// (wtPruneDialog, wtMergedDialog,
// wtSettingsDialog), typed. They are given the dialog frame (wtFormDialog), the
// small builders the legacy file and projects-view.js hold (dialogListHtml,
// wtOptionsHtml, wtPreviewTemplate, wtMergedListHtml, wtPatternsText) and the
// tab's actions through an environment: by default the modules that own them.
// The same window.api calls, notices, markup and handlers.
import type { ReactNode } from 'react';
import { mountIsland } from '../../app/mount';
import { WT_START_OPTIONS, wtPlural, wtSessionsByWorktree, wtShortPath } from './worktrees-list';
import type { WorktreeRepo, WorktreeSettings, WtNotice } from './worktrees-list';
import { wtApi, wtHomeDir, wtTabState } from './worktrees-actions';
import { wtPatternsText } from './worktrees-changes';
import type { WtMergedItem, WtMergedResult } from './worktrees-changes';
import { wtPreviewTemplate } from './worktrees-create';
import { wtFormDialog } from './WtFormDialog';
import type { WtActionProject, WtActions, WtApiResult } from './worktrees-actions';
import { WtMergedList } from './WtMergedList';
import { WtOptions } from './WtCreateParts';
import { WtCheck, WtDialogList } from './WtDialogParts';
import { WtHookFields } from './WtHookFields';
import { wtBranchWord, wtIsHg, wtToolName } from './worktrees-vcs';

/** What a dialog gives its callbacks (legacy wtFormDialog's `ui`). */
export interface WtDialogUi {
  dialog: HTMLElement;
  confirmBtn: HTMLButtonElement;
  setError(text: string): void;
  setConfirm(label: string | null, enabled?: boolean): void;
}

export interface WtFormDialogOptions {
  title: string;
  /** The body as markup (the detach dialog) or as React elements (`body`). */
  html?: string;
  body?: ReactNode;
  confirm?: string;
  danger?: boolean;
  wide?: boolean;
  onReady?: (ui: WtDialogUi) => void;
  submit: (ui: WtDialogUi) => unknown;
}

export interface WtDialogProject extends WtActionProject {
  root?: string | null;
}

export interface WtActionDialogsEnv {
  formDialog(options: WtFormDialogOptions): Promise<unknown>;
  /** wtWithDialog: the tab is busy with a dialog while it is open. */
  withDialog<T>(project: WtActionProject, open: () => Promise<T>): Promise<T>;
  previewTemplate(template: string, repo: WorktreeRepo | null, ref: string, projectRoot: string | null | undefined): string;
  patternsText(list: string[] | null | undefined): string;
}

export const defaultDialogEnv: WtActionDialogsEnv = {
  formDialog: (options) => wtFormDialog(options),
  async withDialog(project, open) {
    const state = wtTabState(project.id);
    state.dialogOpen = true;
    try {
      return await open();
    } finally {
      state.dialogOpen = false;
    }
  },
  previewTemplate: (template, repo, ref, projectRoot) => wtPreviewTemplate(template, repo, ref, projectRoot),
  patternsText: (list) => wtPatternsText(list),
};

interface PruneItem {
  path: string;
  branch?: string | null;
  reason?: string | null;
}
interface StaleFolder {
  path: string;
}
export interface MergedResult extends WtApiResult, WtMergedResult {}
interface BranchRef {
  name: string;
}
interface PrunePreview extends WtApiResult {
  staleFolders?: StaleFolder[];
  worktrees: PruneItem[];
}
interface PrunedAnswer extends WtApiResult {
  pruned: number;
  detached?: number;
}
interface BranchList extends WtApiResult {
  local?: BranchRef[];
  remote?: BranchRef[];
}
interface RemovedAnswer extends WtApiResult {
  branchError?: string;
}
interface SavedSettings extends WtApiResult {
  settings?: WorktreeSettings;
}
/** The settings the dialog edits, beyond the ones the list reads. */
type FolderSettings = WorktreeSettings & { pathTemplate?: string; copyPatterns?: string[]; copyIgnores?: string[]; postCreateCmd?: string; postCreateForAgents?: boolean; preRemoveCmd?: string; startAfterCreate?: string };

/** Remove the ticked worktrees one by one: how many went, and what did not go as asked. */
async function removeMerged(projectId: string, chosen: WtMergedItem[], { base, deleteBranch, onItem }: { base: string; deleteBranch: boolean | undefined; onItem: (item: WtMergedItem) => void }) {
  const failures: string[] = [];
  let removed = 0;
  for (const item of chosen) {
    onItem(item);
    const done = await wtApi<RemovedAnswer>('removeWorktree', projectId, item.path, { deleteBranch, ...(item.mergedBy && { merged: { base, head: item.head } }) });
    if (!done.ok) {
      failures.push(`${item.branch}: ${done.error || 'failed'}`);
      continue;
    }
    removed += 1;
    if (done.branchError) failures.push(`${item.branch}: removed, but the branch stays: ${done.branchError.split('\n')[0]}`);
  }
  return { removed, failures };
}

// A dialog resolved with what its submit gave: not cancelled (null) and not a bare "done" (true).
const isPruned = (outcome: unknown): outcome is PrunedAnswer => !!outcome && outcome !== true;
const isRemoved = (outcome: unknown): outcome is { removed: number; failures: string[] } => !!outcome && outcome !== true;
const isSaved = (outcome: unknown): outcome is SavedSettings => !!outcome && outcome !== true;

export interface WtActionDialogs {
  prune(project: WtActionProject, repo: WorktreeRepo): Promise<unknown>;
  merged(project: WtActionProject, repo: WorktreeRepo): Promise<unknown>;
  settings(project: WtDialogProject): Promise<unknown>;
}

/** What the three dialogs work with. */
interface Deps {
  env: WtActionDialogsEnv;
  actions: Pick<WtActions, 'setNotice' | 'reload'>;
}

/** What pruning drops: git's records of folders that are gone, and the project's folders that no longer exist. */
function PruneBody({ lines, stale }: Readonly<{ lines: string[]; stale: StaleFolder[] }>) {
  return (
    <>
      {lines.length ? (
        <>
          <div className="add-project-hint">{`Git still has a record of ${lines.length === 1 ? 'this worktree' : 'these worktrees'}, but the folder is gone. Pruning drops the record; branches stay.`}</div>
          <WtDialogList lines={lines} />
        </>
      ) : (
        <div className="add-project-hint">Git has nothing to prune.</div>
      )}
      {stale.length ? <WtCheck id="wt-p-detach" checked label={`Also detach ${wtPlural(stale.length, 'project folder')} that no longer ${stale.length === 1 ? 'exists' : 'exist'}`} help={stale.map((f) => wtShortPath(f.path, wtHomeDir())).join(', ')} /> : null}
    </>
  );
}

/** A record Git would prune, in words: its folder, its branch, why. */
function pruneLine(item: PruneItem): string {
  const path = wtShortPath(item.path, wtHomeDir());
  const branch = item.branch ? ` · ${item.branch}` : '';
  const reason = item.reason ? ` · ${item.reason}` : '';
  return `${path}${branch}${reason}`;
}

async function submitPrune(projectId: string, repo: WorktreeRepo, ui: WtDialogUi) {
  const result = await wtApi<PrunedAnswer>('pruneWorktrees', projectId, repo.mainPath, { detachStale: !!ui.dialog.querySelector<HTMLInputElement>('#wt-p-detach')?.checked });
  return result.ok ? result : { error: result.error || 'Could not prune.' };
}

/** Say what was pruned, then read the list again. */
async function afterPrune(actions: Deps['actions'], project: WtActionProject, outcome: PrunedAnswer): Promise<void> {
  const parts = [`Pruned ${wtPlural(outcome.pruned, 'worktree record')}`];
  if (outcome.detached) parts.push(`detached ${wtPlural(outcome.detached, 'folder')}`);
  actions.setNotice(project, { kind: 'ok', text: parts.join(', ') });
  await actions.reload(project);
}

async function pruneDialog({ env, actions }: Deps, project: WtActionProject, repo: WorktreeRepo): Promise<unknown> {
  const preview = await wtApi<PrunePreview>('previewWorktreePrune', project.id, repo.mainPath);
  if (!preview.ok) {
    actions.setNotice(project, { kind: 'error', text: preview.error || 'Could not check what to prune.' });
    return null;
  }
  const stale = preview.staleFolders || [];
  const worktrees = preview.worktrees;
  if (!worktrees.length && !stale.length) {
    actions.setNotice(project, { kind: 'ok', text: `Nothing to prune in ${repo.name}` });
    return null;
  }
  const lines = worktrees.map(pruneLine);
  const outcome = await env.withDialog(project, () =>
    env.formDialog({
      title: `Prune ${repo.name}?`,
      body: <PruneBody lines={lines} stale={stale} />,
      confirm: 'Prune',
      submit: (ui) => submitPrune(project.id, repo, ui),
    }),
  );
  if (isPruned(outcome)) await afterPrune(actions, project, outcome);
  return outcome;
}

/** The base to compare with, the list of the merged worktrees, and whether their branches go too. */
function MergedBody({ projectId, bases, selected }: Readonly<{ projectId: string; bases: [string, string][]; selected: string }>) {
  return (
    <>
      <label className="new-project-label">Merged into</label>
      <select className="ws-select wt-field" id="wt-x-base">
        <WtOptions items={bases} selected={selected} />
      </select>
      <div id="wt-x-list" />
      <WtCheck id="wt-x-branches" checked label={wtIsHg(projectId) ? 'Also delete their bookmarks' : 'Also delete their branches'} help={wtIsHg(projectId) ? 'Their commits stay in the repository.' : 'Each is checked again right before it goes; one that is no longer merged stays and is listed.'} />
    </>
  );
}

/** The answer the dialog shows: the list drawn from it, and another one asked for when another base is picked. */
function mergedList(project: WtActionProject, repo: WorktreeRepo, first: MergedResult) {
  let result = first;
  const live = wtSessionsByWorktree(wtTabState(project.id).repositories);
  const anyChecked = (ui: WtDialogUi) => !!ui.dialog.querySelector('input[data-merged]:checked');
  let listed = 0;
  const refreshList = (ui: WtDialogUi) => {
    const list = ui.dialog.querySelector('#wt-x-list');
    // A new list each time: its boxes start from the answer, as the legacy markup did.
    if (list) mountIsland(list, <WtMergedList key={++listed} result={result} repo={repo} live={live} homeDir={wtHomeDir()} word={wtBranchWord(project.id)} />, { sync: true });
    ui.setConfirm(null, anyChecked(ui));
    ui.dialog.querySelectorAll<HTMLInputElement>('input[data-merged]').forEach((input) => {
      input.onchange = () => ui.setConfirm(null, anyChecked(ui));
    });
  };
  const onReady = (ui: WtDialogUi) => {
    refreshList(ui);
    let asked = 0;
    const select = ui.dialog.querySelector<HTMLSelectElement>('#wt-x-base');
    if (select) {
      select.onchange = async () => {
        const mine = ++asked;
        ui.setConfirm(null, false);
        const next = await wtApi<MergedResult>('getMergedWorktrees', project.id, repo.mainPath, select.value);
        if (mine !== asked) return; // another base was picked meanwhile
        if (!next.ok) {
          ui.setError(next.error || 'Could not check that branch.');
          return;
        }
        ui.setError('');
        result = next;
        refreshList(ui);
      };
    }
  };
  return { onReady, shown: () => result };
}

/** Remove what is ticked of the answer shown. */
async function submitMerged(projectId: string, result: MergedResult, ui: WtDialogUi) {
  const chosen = result.worktrees.filter((_, i) => ui.dialog.querySelector(`input[data-merged="${i}"]:checked`));
  if (!chosen.length) return { error: 'Tick at least one worktree.' };
  const deleteBranch = ui.dialog.querySelector<HTMLInputElement>('#wt-x-branches')?.checked;
  return removeMerged(projectId, chosen, { base: result.base, deleteBranch, onItem: (item) => ui.setConfirm(`Removing ${item.branch}…`, false) });
}

/** Say what went and what did not go as asked, then read the list again. */
async function afterMerged(actions: Deps['actions'], project: WtActionProject, outcome: { removed: number; failures: string[] }): Promise<void> {
  const text = `Removed ${wtPlural(outcome.removed, 'merged worktree')}`;
  const notice: WtNotice = outcome.failures.length ? { kind: 'error', text: `${text}; ${wtPlural(outcome.failures.length, 'problem')}`, output: outcome.failures.join('\n') } : { kind: 'ok', text };
  actions.setNotice(project, notice);
  await actions.reload(project);
}

async function mergedDialog({ env, actions }: Deps, project: WtActionProject, repo: WorktreeRepo): Promise<unknown> {
  const result = await wtApi<MergedResult>('getMergedWorktrees', project.id, repo.mainPath, '');
  if (!result.ok) {
    actions.setNotice(project, { kind: 'error', text: result.error || 'Could not find the merged worktrees.' });
    return null;
  }
  const branches = await wtApi<BranchList>('listWorktreeBranches', project.id, repo.mainPath);
  const bases = [...(branches.local || []), ...(branches.remote || [])].map((b): [string, string] => [b.name, b.name]);
  if (!bases.some(([name]) => name === result.base)) bases.unshift([result.base, result.base]);
  const list = mergedList(project, repo, result);
  const outcome = await env.withDialog(project, () =>
    env.formDialog({
      title: `Remove merged worktrees in ${repo.name}`,
      body: <MergedBody projectId={project.id} bases={bases} selected={list.shown().base} />,
      confirm: 'Remove selected',
      danger: true,
      wide: true,
      onReady: list.onReady,
      submit: (ui) => submitMerged(project.id, list.shown(), ui),
    }),
  );
  if (isRemoved(outcome)) await afterMerged(actions, project, outcome);
  return outcome;
}

/** The fields of the worktree settings; `sample` is the repository the folder template is previewed for. */
function settingsBody(env: WtActionDialogsEnv, projectId: string, settings: FolderSettings, sample: WorktreeRepo | null) {
  return (
    <>
      <label className="new-project-label">New worktree folder</label>
      <input type="text" className="ws-input wt-field mono" id="wt-s-template" defaultValue={settings.pathTemplate || ''} spellCheck={false} autoComplete="off" />
      <div className="add-project-hint wt-hint">
        <span className="mono">$BASE_PATH</span> the repository, <span className="mono">$BASE_ROOT</span> its parent folder, <span className="mono">$BASE_NAME</span> its name, <span className="mono">$REF_NAME</span> the branch, <span className="mono">$INDEX</span> a number, <span className="mono">$PROJECT_ROOT</span>{' '}
        this project&apos;s folder.
        {sample ? (
          <>
            <br />
            For <b>{sample.name}</b>: <span className="mono" id="wt-s-preview" />
          </>
        ) : null}
      </div>
      <label className="new-project-label">Copy into new worktrees</label>
      <textarea className="ws-input wt-field wt-textarea mono" id="wt-s-copy" rows={3} spellCheck={false} placeholder={'.env*\nconfig/local.json'} defaultValue={env.patternsText(settings.copyPatterns)} />
      <div className="add-project-hint wt-hint">
        One pattern per line, relative to the repository (<span className="mono">*</span>, <span className="mono">**</span>, <span className="mono">?</span>). Files {wtToolName(projectId).toLowerCase()} does not check out, like .env or local config. A matching folder is copied whole.
      </div>
      <label className="new-project-label">But not</label>
      <textarea className="ws-input wt-field wt-textarea mono" id="wt-s-ignore" rows={2} spellCheck={false} placeholder=".env.example" defaultValue={env.patternsText(settings.copyIgnores)} />
      <WtHookFields settings={settings} />
      <label className="new-project-label">After creating, open</label>
      <select className="ws-select wt-field" id="wt-s-after">
        <WtOptions items={WT_START_OPTIONS} selected={settings.startAfterCreate || 'none'} />
      </select>
    </>
  );
}

async function saveSettings(projectId: string, ui: WtDialogUi) {
  const value = (sel: string) => ui.dialog.querySelector<HTMLInputElement>(sel)?.value ?? '';
  const result = await wtApi<SavedSettings>('setWorktreeSettings', projectId, {
    pathTemplate: value('#wt-s-template').trim(),
    copyPatterns: value('#wt-s-copy'),
    copyIgnores: value('#wt-s-ignore'),
    postCreateCmd: value('#wt-s-post'),
    postCreateForAgents: ui.dialog.querySelector<HTMLInputElement>('#wt-s-post-agents')?.checked === true,
    preRemoveCmd: value('#wt-s-pre'),
    startAfterCreate: value('#wt-s-after'),
  });
  return result.ok ? result : { error: result.error || 'Could not save the settings.' };
}

/** The preview line is a React root on its span: the template filled in, again at each change of it. */
function previewTemplateLine(env: WtActionDialogsEnv, ui: WtDialogUi, sample: WorktreeRepo | null, projectRoot: string | null | undefined): void {
  const input = ui.dialog.querySelector<HTMLInputElement>('#wt-s-template');
  const preview = ui.dialog.querySelector('#wt-s-preview');
  const update = () => {
    if (preview && input) mountIsland(preview, <>{env.previewTemplate(input.value || '$BASE_PATH.worktrees/$REF_NAME', sample, 'feature/example', projectRoot)}</>, { sync: true });
  };
  if (input) input.oninput = update;
  update();
}

function settingsDialog({ env, actions }: Deps, project: WtDialogProject): Promise<unknown> {
  const state = wtTabState(project.id);
  const settings: FolderSettings = state.settings || {};
  const sample = (state.repositories || []).find((repo) => !repo.error) || null;
  const body = settingsBody(env, project.id, settings, sample);
  return env
    .withDialog(project, () =>
      env.formDialog({
        title: 'Worktree settings',
        body,
        confirm: 'Save',
        wide: true,
        onReady: (ui) => previewTemplateLine(env, ui, sample, project.root),
        submit: (ui) => saveSettings(project.id, ui),
      }),
    )
    .then((result) => {
      if (isSaved(result)) {
        state.settings = result.settings;
        actions.setNotice(project, { kind: 'ok', text: 'Saved the worktree settings' });
      }
      return result;
    });
}

export function createWorktreeActionDialogs(actions: Pick<WtActions, 'setNotice' | 'reload'>, overrides: Partial<WtActionDialogsEnv> = {}): WtActionDialogs {
  const deps: Deps = { env: { ...defaultDialogEnv, ...overrides }, actions };
  return {
    prune: (project, repo) => pruneDialog(deps, project, repo),
    merged: (project, repo) => mergedDialog(deps, project, repo),
    settings: (project) => settingsDialog(deps, project),
  };
}
