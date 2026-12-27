// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The Worktrees tab's small dialogs (wtCheck,
// wtWithDialog, wtLockDialog, wtRemoveDialog, wtForceDeleteBranchDialog,
// wtMoveDialog) over the WtFormDialog shell. What the tab owns (its state, its
// notice line, the reload) comes through a WtDialogHost, by default the tab's
// own state and actions, read when a dialog opens, never at module load.
import { reasonOf } from '../../../common/unknown-values';
import { escapeHtml } from '../../ui/utils';
import { pathBasename, wtLabel, wtPlural, wtSessionsByWorktree, wtShortPath } from './worktrees-list';
import type { LiveByPath, Worktree, WorktreeRepo, WorktreeSettings, WtNotice } from './worktrees-list';
import { wtFormDialog } from './WtFormDialog';
import { wtTabState } from './worktrees-actions';
import type { WtActionProject } from './worktrees-actions';
import { wtActions } from './worktrees-tab';
import { WtCheck, WtDialogList } from './WtDialogParts';
import { wtBranchWord, wtIsHg } from './worktrees-vcs';

/** The project a dialog works for: its id is all a dialog reads; the tab's actions take it on. */
export type WtDialogProject = WtActionProject;

/** The part of the tab's state (legacy wtTabState) the dialogs read and set. */
export interface WtDialogTabState {
  repositories: WorktreeRepo[] | null;
  settings?: (WorktreeSettings & { preRemoveCmd?: string; postCreateCmd?: string; startAfterCreate?: string }) | null;
  dialogOpen: boolean;
}

/** What the tab gives its dialogs. */
export interface WtDialogHost {
  tabState(projectId: string): WtDialogTabState;
  setNotice(project: WtDialogProject, notice: WtNotice): void;
  reload(project: WtDialogProject): Promise<unknown> | unknown;
  /** The sessions running in each worktree, by path. */
  sessionsByWorktree(repositories: WorktreeRepo[] | null): LiveByPath;
}

/** The tab's own state and actions, looked up when called. */
export const defaultDialogHost: WtDialogHost = {
  tabState: (projectId) => wtTabState(projectId),
  setNotice: (project, notice) => {
    wtActions().setNotice(project, notice);
  },
  reload: (project) => wtActions().reload(project),
  sessionsByWorktree: (repositories) => wtSessionsByWorktree(repositories),
};

/** What a preload call answers (wtApi gives { error } when there is none). */
export interface WtApiResult {
  ok?: boolean;
  error?: string;
  output?: string;
  dirty?: boolean;
  path?: string;
  branch?: string;
  branchDeleted?: boolean;
  branchError?: string;
  unmerged?: boolean;
}

type PreloadCall = (...args: unknown[]) => WtApiResult | Promise<WtApiResult | undefined> | undefined;
/** What a preload method answers is checked no further than this. */
const isCall = (fn: unknown): fn is PreloadCall => typeof fn === 'function';

/** Call a preload method; a missing one or a throw comes back as { error }. `R` is what main answers for that method: nothing checks it here. */
export function wtApi<R extends WtApiResult = WtApiResult>(name: string, ...args: unknown[]): Promise<R>;
export async function wtApi(name: string, ...args: unknown[]): Promise<WtApiResult> {
  const api: object | undefined = typeof window !== 'undefined' ? window.api : undefined;
  const fn: unknown = api && Reflect.get(api, name);
  if (!isCall(fn)) return { error: 'This version of Axiboard cannot do that.' };
  try {
    return (await fn(...args)) || { error: 'No answer from Axiboard.' };
  } catch (err) {
    return { error: reasonOf(err) };
  }
}

/** escapeHtml leaves quotes alone; attribute values need them escaped too. */
export function wtAttr(value: unknown): string {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}

/** A short scrolling list for a dialog, capped at `max` lines (projects-view.js, dialogListHtml). */
export function dialogListHtml(lines: readonly string[], max = 8): string {
  const shown = lines.slice(0, max);
  const more = lines.length - shown.length;
  return `<div class="np-tree mono done-running-list">${shown.map((n) => `<span class="np-tree-item">${escapeHtml(n)}</span>`).join('')}${more > 0 ? `<span class="np-tree-item"><em>+ ${more} more</em></span>` : ''}</div>`;
}

/** A checkbox line of a dialog; label and help are markup the caller escaped. */
export function wtCheck(id: string, label: string, help = '', checked = false): string {
  return `<label class="wt-check"><input type="checkbox" id="${wtAttr(id)}" ${checked ? 'checked' : ''}><span>${label}${help ? `<span class="wt-check-help">${help}</span>` : ''}</span></label>`;
}

/** Mark the tab busy with a dialog so session refreshes do not repaint under it. */
export async function wtWithDialog<T>(project: WtDialogProject, open: () => Promise<T>, host: WtDialogHost = defaultDialogHost): Promise<T> {
  const state = host.tabState(project.id);
  state.dialogOpen = true;
  try {
    return await open();
  } finally {
    state.dialogOpen = false;
  }
}

export interface WtRemoveResult extends WtApiResult {
  branch?: string;
}

interface RemoveProps {
  readonly hg: boolean;
  readonly wt: Worktree;
  readonly live: NonNullable<ReturnType<LiveByPath['get']>>;
  readonly preRemoveCmd: string | undefined;
}

/** What to tick before the worktree can go: its lock, its changes, its branch. */
function RemoveChecks({ hg, wt }: Pick<RemoveProps, 'hg' | 'wt'>) {
  const lost = `It has some. They are lost: ${hg ? 'Mercurial' : 'git'} cannot bring them back.`;
  return (
    <>
      {wt.locked ? <WtCheck id="wt-r-unlock" label="Unlock it first" help={wt.lockReason ? `Locked: ${wt.lockReason}` : 'It is locked.'} /> : null}
      {wt.exists ? <WtCheck id="wt-r-force" label="Discard its uncommitted changes" help={wt.dirty ? lost : 'Only needed if it has any.'} /> : null}
      {wt.branch ? (
        <WtCheck
          id="wt-r-branch"
          label={
            <>
              Also delete the {hg ? 'bookmark' : 'branch'} <span className="mono">{wt.branch}</span>
            </>
          }
          help={hg ? 'Its commits stay in the repository.' : 'If it is not merged you are asked again.'}
        />
      ) : null}
    </>
  );
}

/** What else goes with the worktree. */
function RemoveNotes({ hg, wt, preRemoveCmd }: Omit<RemoveProps, 'live'>) {
  return (
    <>
      {preRemoveCmd && wt.exists ? (
        <div className="add-project-hint wt-hint">
          Runs <code>{preRemoveCmd}</code> first. If it fails, the worktree stays.
        </div>
      ) : null}
      {wt.exists ? <div className="add-project-hint wt-hint">{`Files ${hg ? 'Mercurial' : 'git'} ignores there, like node_modules or a copied .env, go with the folder.`}</div> : null}
      {wt.attached ? <div className="add-project-hint wt-hint">It is detached from the project too.</div> : null}
    </>
  );
}

/** What removing the worktree touches, and what to tick for it. */
function RemoveBody({ hg, wt, live, preRemoveCmd }: RemoveProps) {
  return (
    <>
      <div className="add-project-hint mono wt-dialog-path" title={wt.path}>
        {wtShortPath(wt.path)}
      </div>
      {live.length ? (
        <>
          <div className="done-choice-warn">{`${wtPlural(live.length, 'running session')} here will lose ${live.length === 1 ? 'its' : 'their'} folder.`}</div>
          <WtDialogList lines={live.map((s) => String(s.name || s.summary || s.sessionId))} />
        </>
      ) : null}
      {!wt.exists ? <div className="add-project-hint">{`The folder is already gone: this drops ${hg ? 'the' : "git's"} record of it.`}</div> : null}
      <RemoveChecks hg={hg} wt={wt} />
      <RemoveNotes hg={hg} wt={wt} preRemoveCmd={preRemoveCmd} />
    </>
  );
}

export function wtRemoveDialog(project: WtDialogProject, repo: WorktreeRepo, wt: Worktree, host: WtDialogHost = defaultDialogHost): Promise<WtRemoveResult | null> {
  const state = host.tabState(project.id);
  const live = host.sessionsByWorktree(state.repositories).get(wt.path) || [];
  const body = <RemoveBody hg={wtIsHg(project.id)} wt={wt} live={live} preRemoveCmd={state.settings?.preRemoveCmd} />;
  const readiness = (ui: { dialog: HTMLElement; setConfirm(label?: string, enabled?: boolean): void }): void => {
    const unlock = ui.dialog.querySelector<HTMLInputElement>('#wt-r-unlock');
    const force = ui.dialog.querySelector<HTMLInputElement>('#wt-r-force');
    const ready = (!unlock || unlock.checked) && (!wt.dirty || !!force?.checked);
    ui.setConfirm(force?.checked ? 'Remove and discard changes' : 'Remove worktree', ready);
  };
  return wtWithDialog(
    project,
    () =>
      wtFormDialog<WtRemoveResult>({
        title: `Remove the worktree ${wtLabel(wt)}?`,
        body,
        confirm: 'Remove worktree',
        danger: true,
        onReady: (ui) => {
          ui.dialog.querySelectorAll<HTMLInputElement>('input[type="checkbox"]').forEach((input) => {
            input.onchange = () => readiness(ui);
          });
          readiness(ui);
        },
        submit: async (ui) => {
          const opts = {
            unlock: !!ui.dialog.querySelector<HTMLInputElement>('#wt-r-unlock')?.checked,
            force: !!ui.dialog.querySelector<HTMLInputElement>('#wt-r-force')?.checked,
            deleteBranch: !!ui.dialog.querySelector<HTMLInputElement>('#wt-r-branch')?.checked,
          };
          const result = await wtApi('removeWorktree', project.id, wt.path, opts);
          if (result.dirty) return { error: 'It has uncommitted changes. Tick "Discard its uncommitted changes" to remove it anyway.' };
          if (!result.ok) return { error: [result.error || 'Could not remove the worktree.', result.output].filter(Boolean).join('\n\n') };
          return result;
        },
      }),
    host,
  ).then(async (result) => {
    if (!result || result === true) return null;
    let text = `Removed ${wtLabel(wt)}`;
    if (result.branchDeleted) text += ` and the ${wtBranchWord(project.id)} ${result.branch}`;
    host.setNotice(project, { kind: 'ok', text });
    await host.reload(project);
    if (result.unmerged) await wtForceDeleteBranchDialog(project, repo, { branch: result.branch || '', why: result.branchError }, host);
    else if (result.branchError) host.setNotice(project, { kind: 'error', text: `${text}, but the ${wtBranchWord(project.id)} stays: ${result.branchError}` });
    return result;
  });
}

/** A branch git would not delete, and what it said. */
export interface WtUnmergedBranch {
  branch: string;
  why: string | undefined;
}

export function wtForceDeleteBranchDialog(project: WtDialogProject, repo: WorktreeRepo, { branch, why }: WtUnmergedBranch, host: WtDialogHost = defaultDialogHost): Promise<true | null> {
  return wtWithDialog(
    project,
    () =>
      wtFormDialog<true>({
        title: `Delete ${branch} anyway?`,
        body: (
          <>
            <div className="add-project-hint">The worktree is gone, but the branch has commits that are not merged. Deleting it loses them unless another branch or tag points at them.</div>
            {why ? <div className="add-project-hint mono wt-hint">{why.split('\n')[0]}</div> : null}
          </>
        ),
        confirm: 'Delete the branch',
        danger: true,
        submit: async () => {
          const result = await wtApi('deleteWorktreeBranch', project.id, repo.mainPath, branch, { force: true });
          return result.ok ? true : { error: result.error || 'Could not delete the branch.' };
        },
      }),
    host,
  ).then(async (done) => {
    if (done) {
      host.setNotice(project, { kind: 'ok', text: `Deleted the branch ${branch}` });
      await host.reload(project);
    }
    return done as true | null;
  });
}

export function wtLockDialog(project: WtDialogProject, wt: Worktree, host: WtDialogHost = defaultDialogHost): Promise<true | null> {
  return wtWithDialog(
    project,
    () =>
      wtFormDialog<true>({
        title: `Lock ${wtLabel(wt)}`,
        body: (
          <>
            <div className="add-project-hint">A locked worktree is not pruned, moved or removed until you unlock it. Useful for one on a removable drive or a network share.</div>
            <label className="new-project-label">Reason (optional)</label>
            <input type="text" className="ws-input wt-field" id="wt-l-reason" maxLength={200} placeholder="on the USB drive" autoComplete="off" />
          </>
        ),
        confirm: 'Lock',
        submit: async (ui) => {
          const reason = ui.dialog.querySelector<HTMLInputElement>('#wt-l-reason')?.value.trim() ?? '';
          const result = await wtApi('lockWorktree', project.id, wt.path, reason);
          return result.ok ? true : { error: result.error || 'Could not lock the worktree.' };
        },
      }),
    host,
  ).then(async (done) => {
    if (done) {
      host.setNotice(project, { kind: 'ok', text: `Locked ${wtLabel(wt)}` });
      await host.reload(project);
    }
    return done as true | null;
  });
}

export function wtMoveDialog(project: WtDialogProject, wt: Worktree, host: WtDialogHost = defaultDialogHost): Promise<WtApiResult | true | null> {
  return wtWithDialog(
    project,
    () =>
      wtFormDialog<WtApiResult>({
        title: `Move ${wtLabel(wt)}`,
        body: (
          <>
            <label className="new-project-label">New folder</label>
            <div className="wt-path-row">
              <input type="text" className="ws-input wt-field mono" id="wt-m-path" defaultValue={wt.path} spellCheck={false} autoComplete="off" />
              <button type="button" className="ws-btn ws-btn--sm" id="wt-m-browse" title="Pick the folder to move it into">
                Choose…
              </button>
            </div>
            <div className="add-project-hint wt-hint">{`${wtIsHg(project.id) ? 'The folder moves and is still a share of its repository.' : 'Git moves the folder and keeps track of it.'}${wt.attached ? " The project's folder, default folder and track folders follow." : ''} Past sessions keep the old folder, so they will not resume there.`}</div>
          </>
        ),
        confirm: 'Move',
        wide: true,
        onReady: (ui) => {
          const input = ui.dialog.querySelector<HTMLInputElement>('#wt-m-path');
          if (!input) return;
          input.focus();
          input.setSelectionRange?.(input.value.length, input.value.length);
          const browse = ui.dialog.querySelector<HTMLButtonElement>('#wt-m-browse');
          if (browse) {
            browse.onclick = async () => {
              const parent: unknown = await wtApi('browseFolder');
              if (parent && typeof parent === 'string') input.value = `${parent.replace(/[\\/]+$/, '')}/${pathBasename(wt.path)}`;
            };
          }
        },
        submit: async (ui) => {
          const target = (ui.dialog.querySelector<HTMLInputElement>('#wt-m-path')?.value ?? '').trim();
          if (!target || target === wt.path) return { error: 'Choose a different folder.' };
          const result = await wtApi('moveWorktree', project.id, wt.path, target);
          return result.ok ? result : { error: result.error || 'Could not move the worktree.' };
        },
      }),
    host,
  ).then(async (result) => {
    if (result && result !== true) {
      host.setNotice(project, { kind: 'ok', text: `Moved ${wtLabel(wt)} to ${wtShortPath(result.path)}` });
      await host.reload(project);
    }
    return result;
  });
}
