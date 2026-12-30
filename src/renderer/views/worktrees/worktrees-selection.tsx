// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Removing several worktrees at once from the Worktrees tab: which rows can be ticked, the confirmation that
// lists every one of them, and the removal, one at a time and with the protections of a single removal. A
// worktree with changes or a lock goes only when ticked so, and one that fails does not stop the others.
import { wtLabel, wtPlural, wtShortPath } from './worktrees-list';
import type { LiveByPath, Worktree, WtNotice } from './worktrees-list';
import { wtPickedRows } from './worktrees-pick';
import type { WtPickedRow, WtPickState } from './worktrees-pick';
import { wtFormDialog } from './WtFormDialog';
import type { WtFormUi } from './WtFormDialog';
import { WtCheck } from './WtDialogParts';
import { wtApi } from './worktrees-actions';
import type { WtActionProject, WtApiResult } from './worktrees-actions';
import { wtBranchWord, wtIsHg, wtToolName } from './worktrees-vcs';

/** What the tab gives the removal: its state, its notice line, the reload and the running sessions. */
export interface WtRemoveHost {
  state: WtPickState & { dialogOpen: boolean; settings?: { preRemoveCmd?: string } | null | undefined };
  setNotice(notice: WtNotice): void;
  reload(): unknown;
  /** The sessions running in each worktree, by path. */
  sessions(): LiveByPath;
}

/** What the confirmation ticked. */
interface Ticks {
  unlock: boolean;
  force: boolean;
  deleteBranch: boolean;
}

/** Why a worktree stays with these ticks, or '' when it can be tried. */
function keptFor(wt: Worktree, ticks: Ticks): string {
  if (wt.locked && !ticks.unlock) return 'locked';
  if (wt.dirty && !ticks.force) return 'uncommitted changes';
  return '';
}

const lockNote = (reason: string | null | undefined): string => (reason ? `locked: ${reason}` : 'locked');

/** What the confirmation says of a worktree beside its name. */
function notesOf(wt: Worktree, running: number): string {
  return [wt.dirty ? 'uncommitted changes' : '', wt.locked ? lockNote(wt.lockReason) : '', wt.exists ? '' : 'folder missing', running ? `${running} running` : '', wt.attached ? 'attached to the project' : ''].filter(Boolean).join(' · ');
}

interface Answer extends WtApiResult {
  branchDeleted?: boolean;
  branchError?: string;
}

interface Removal {
  removed: boolean;
  clean: boolean;
  line: string;
}

/** Remove one, forcing and unlocking only what the list showed as changed or locked: what became so since is refused. */
async function removeOne(projectId: string, { repo, wt }: WtPickedRow, ticks: Ticks): Promise<Removal> {
  const name = `${repo.name} · ${wtLabel(wt)}`;
  const stays = (why: string): Removal => ({ removed: false, clean: false, line: `${name}: kept, ${why}` });
  const kept = keptFor(wt, ticks);
  if (kept) return stays(kept);
  const done = await wtApi<Answer>('removeWorktree', projectId, wt.path, {
    unlock: !!wt.locked && ticks.unlock,
    force: !!wt.dirty && ticks.force,
    deleteBranch: !!wt.branch && ticks.deleteBranch,
  });
  if (!done.ok) return stays([done.error || 'failed', done.output].filter(Boolean).join('\n'));
  const word = wtBranchWord(projectId);
  if (done.branchError) return { removed: true, clean: false, line: `${name}: removed, but the ${word} stays: ${done.branchError.split('\n')[0]}` };
  const withIt = done.branchDeleted ? ` with its ${word}` : '';
  return { removed: true, clean: true, line: `${name}: removed${withIt}` };
}

interface Outcome {
  removed: number;
  problems: number;
  lines: string[];
}

async function removeAll(projectId: string, rows: readonly WtPickedRow[], ticks: Ticks, onItem: (row: WtPickedRow) => void): Promise<Outcome> {
  const outcome: Outcome = { removed: 0, problems: 0, lines: [] };
  for (const row of rows) {
    onItem(row);
    const done = await removeOne(projectId, row, ticks);
    outcome.lines.push(done.line);
    if (done.removed) outcome.removed += 1;
    if (!done.clean) outcome.problems += 1;
  }
  return outcome;
}

interface BodyProps {
  readonly project: WtActionProject;
  readonly rows: readonly WtPickedRow[];
  readonly live: LiveByPath;
  readonly preRemoveCmd: string | undefined;
}

function RemoveManyList({ rows, live }: Readonly<Pick<BodyProps, 'rows' | 'live'>>) {
  return (
    <ul className="wt-remove-list mono">
      {rows.map(({ repo, wt }) => {
        const notes = notesOf(wt, live.get(wt.path)?.length ?? 0);
        return (
          <li key={wt.path} title={wt.path}>
            <b>{wtLabel(wt)}</b>
            {` · ${repo.name} · ${wtShortPath(wt.path)}`}
            {notes ? <span className="wt-check-help">{notes}</span> : null}
          </li>
        );
      })}
    </ul>
  );
}

function RemoveManyChecks({ project, rows }: Readonly<Pick<BodyProps, 'project' | 'rows'>>) {
  const branches = wtIsHg(project.id) ? 'bookmarks' : 'branches';
  return (
    <>
      {rows.some(({ wt }) => wt.locked) ? <WtCheck id="wt-rm-unlock" label="Unlock the locked ones" help="Left unticked, they stay." /> : null}
      {rows.some(({ wt }) => wt.dirty) ? <WtCheck id="wt-rm-force" label="Discard uncommitted changes" help={`They are lost: ${wtToolName(project.id)} cannot bring them back. Left unticked, those worktrees stay.`} /> : null}
      {rows.some(({ wt }) => wt.branch) ? <WtCheck id="wt-rm-branch" label={`Also delete their ${branches}`} help={wtIsHg(project.id) ? 'Their commits stay in the repository.' : 'One that is not merged stays and is listed.'} /> : null}
    </>
  );
}

function RemoveManyBody({ project, rows, live, preRemoveCmd }: BodyProps) {
  const running = rows.flatMap(({ wt }) => live.get(wt.path) || []).length;
  return (
    <>
      {running ? <div className="done-choice-warn">{`${wtPlural(running, 'running session')} here will lose ${running === 1 ? 'its' : 'their'} folder.`}</div> : null}
      <RemoveManyList rows={rows} live={live} />
      <RemoveManyChecks project={project} rows={rows} />
      {preRemoveCmd ? (
        <div className="add-project-hint wt-hint">
          Runs <code>{preRemoveCmd}</code> in each first. Where it fails, the worktree stays.
        </div>
      ) : null}
      <div className="add-project-hint wt-hint">{`Files ${wtToolName(project.id)} ignores there, like node_modules or a copied .env, go with the folders.`}</div>
    </>
  );
}

const ticksOf = (dialog: HTMLElement): Ticks => {
  const on = (id: string) => !!dialog.querySelector<HTMLInputElement>(id)?.checked;
  return { unlock: on('#wt-rm-unlock'), force: on('#wt-rm-force'), deleteBranch: on('#wt-rm-branch') };
};

/** The confirm button counts what will be tried with the ticks, and is off when that is nothing. */
function watchTicks(ui: WtFormUi, rows: readonly WtPickedRow[]): void {
  const ready = (): void => {
    const ticks = ticksOf(ui.dialog);
    const count = rows.filter(({ wt }) => !keptFor(wt, ticks)).length;
    ui.setConfirm(`Remove ${wtPlural(count, 'worktree')}`, count > 0);
  };
  ui.dialog.querySelectorAll<HTMLInputElement>('input[type="checkbox"]').forEach((input) => {
    input.onchange = ready;
  });
  ready();
}

/** Say what happened to each, leave the selection and read the worktrees again. */
async function report(host: WtRemoveHost, outcome: Outcome, total: number): Promise<void> {
  host.state.picked = null;
  host.setNotice({
    kind: outcome.problems ? 'error' : 'ok',
    text: `Removed ${outcome.removed} of ${wtPlural(total, 'worktree')}`,
    output: outcome.lines.join('\n'),
  });
  await host.reload();
}

/** Ask about every ticked worktree by name, then remove them. */
export async function wtRemoveManyDialog(project: WtActionProject, host: WtRemoveHost): Promise<void> {
  const { state } = host;
  const rows = wtPickedRows(state);
  if (!rows.length) return;
  // The tab is busy with a dialog: session refreshes do not repaint under it.
  state.dialogOpen = true;
  const title = `Remove ${wtPlural(rows.length, 'worktree')}`;
  const outcome = await wtFormDialog<Outcome>({
    title: `${title}?`,
    body: <RemoveManyBody project={project} rows={rows} live={host.sessions()} preRemoveCmd={state.settings?.preRemoveCmd} />,
    confirm: title,
    danger: true,
    wide: true,
    onReady: (ui) => watchTicks(ui, rows),
    submit: (ui) => removeAll(project.id, rows, ticksOf(ui.dialog), ({ wt }) => ui.setConfirm(`Removing ${wtLabel(wt)}…`, false)),
  }).finally(() => {
    state.dialogOpen = false;
  });
  if (outcome && outcome !== true) await report(host, outcome, rows.length);
}
