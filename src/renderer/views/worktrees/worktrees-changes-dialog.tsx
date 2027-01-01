// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The panel the git-graph button of a worktree row opens (legacy
// wtChangesDialog in project-worktrees-view.js): the worktree's uncommitted
// files, as a folder tree (a click shows a file's diff), and its unpushed commits, with what
// removing it would lose. Same DOM, same classes, same window.api calls. The
// panel is a live React tree on a container of its own (WtChangesPanel).
// What lives elsewhere (the tab's state, the remove dialog, the Git tab, the
// reload) is reached through an environment: by default the modules that own
// them, looked up when the dialog runs; a test hands its own.
import { useLayoutEffect, useRef, useState } from 'react';
import type { CSSProperties, Dispatch, ReactElement, RefObject, SetStateAction } from 'react';
import { flushSync } from 'react-dom';
import { present } from '../../../common/present';
import { mountIsland, unmountIsland } from '../../app/mount';
import { placeOverlay } from '../../ui/overlay-target';
import { buildGitChangeTree, gitTreeRows } from '../git-changes/changes-model';
import type { TreeRow } from '../git-changes/changes-model';
import { listenOnBothWindows } from '../sidebar/owner-document';
import { PICONS, WT_ICONS } from './worktrees-icons';
import { wtLabel, wtShortPath } from './worktrees-list';
import { wtToolName } from './worktrees-vcs';
import type { Worktree, WorktreeRepo } from './worktrees-list';
import { wtApi, wtHomeDir, wtTabState } from './worktrees-actions';
import type { WtApiResult } from './worktrees-actions';
import { wtChangeLetter, wtChangeRowInnerHtml, wtChangeRowParts, wtChangeState, wtChangesSectionParts, wtChangesVerdict, wtChangesWhere, wtCommitRowParts, wtCommitsSectionParts } from './worktrees-changes';
import type { WtChange, WtChangesInfo, WtCommit } from './worktrees-changes';
import { HtmlElement, isPlainElement, SvgIcon } from './SvgIcon';
import { wtFolderFor } from './worktrees-pick';
import { pageDeps, pageHas } from './page-deps';
import { wtRemoveDialog } from './worktrees-dialogs';
import { wtActions } from './wt-actions';
import type { WtFolder, WtMenuProject } from './worktrees-menus';

/** The refresh icon of legacy PICONS, which worktrees-icons.ts does not carry. */
const refreshIcon = (s = 14): string =>
  `<svg width="${s}" height="${s}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M20 7v5h-5"/><path d="M4 17v-5h5"/><path d="M6.1 7a7 7 0 0 1 11.6-2L20 8M4 16l2.3 3A7 7 0 0 0 17.9 17"/></svg>`;

/** The project the panel belongs to. */
export interface WtChangesProject extends WtMenuProject {
  id: string;
}

/** The pieces of the page the panel touches. */
export interface WtChangesDialogEnv {
  /** wtTabState: only `dialogOpen` is written, while the panel is up. */
  tabState(projectId: string): { dialogOpen: boolean };
  /** wtRemoveDialog: "Remove worktree…" goes on to it. */
  removeDialog(project: WtChangesProject, repo: WorktreeRepo, wt: Worktree): unknown;
  /** wtOpenInGitTab: "Open in the Git tab". */
  openInGitTab(project: WtChangesProject, folder: WtFolder | null): unknown;
  /** wtReload: after any other way out, catch up quietly. */
  reload(project: WtChangesProject): unknown;
  /** The home folder main reported, to shorten the path. */
  homeDir(): string;
}

export const defaultChangesEnv: WtChangesDialogEnv = {
  tabState: (projectId) => wtTabState(projectId),
  removeDialog: (project, repo, wt) => wtRemoveDialog(project, repo, wt),
  openInGitTab: (project, folder) => {
    wtActions().openInGitTab(project, folder);
  },
  reload: (project) => wtActions().reload(project),
  homeDir: wtHomeDir,
};

interface DiffEntry {
  diff?: string;
  truncated?: boolean;
  error?: string;
}

interface ChangesResult extends WtApiResult, WtChangesInfo {}
interface FileDiffAnswer extends WtApiResult {
  diff?: string;
  truncated?: boolean;
}

type Exit = 'remove' | 'git-tab' | null;

/** What the body shows: the first read, what a read answered, or why it failed. */
type View = { kind: 'loading' } | { kind: 'error'; text: string } | { kind: 'info'; info: ChangesResult };

/** What a file's diff slot holds: the wait, or the answer. */
type Slot = { kind: 'loading' } | { kind: 'entry'; entry: DiffEntry };

/**
 * Open the panel for a worktree. Resolves when it closes, with what the
 * follow-up gave: the remove dialog, the Git tab, or the quiet reload.
 */
export async function wtChangesDialog(project: WtChangesProject, repo: WorktreeRepo, wt: Worktree, overrides: Partial<WtChangesDialogEnv> = {}): Promise<unknown> {
  const env: WtChangesDialogEnv = { ...defaultChangesEnv, ...overrides };
  const folder = wtFolderFor(project, wt);
  const state = env.tabState(project.id);
  state.dialogOpen = true;
  let next: Exit;
  try {
    next = await openPanel(project, wt, folder, env);
  } finally {
    state.dialogOpen = false;
  }
  if (next === 'remove') return env.removeDialog(project, repo, wt);
  if (next === 'git-tab') return env.openInGitTab(project, folder);
  // The list may have been read before the last change; catch up quietly.
  return env.reload(project);
}

function openPanel(project: WtChangesProject, wt: Worktree, folder: WtFolder | null, env: WtChangesDialogEnv): Promise<Exit> {
  return new Promise<Exit>((resolve) => {
    // The overlay is the bare container the panel's root mounts into.
    const container = document.createElement('div');
    container.className = 'add-project-overlay';
    // A dialog: it opens in this page's body and brings the main window forward.
    placeOverlay(container, 'dialog');
    let finished = false;
    const finish = (out: Exit): void => {
      if (finished) return;
      finished = true;
      unmountIsland(container, { sync: true });
      container.remove();
      resolve(out);
    };
    mountIsland(container, <WtChangesPanel project={project} wt={wt} folder={folder} env={env} onExit={finish} />, { sync: true });
  });
}

/** The line of a file's diff slot: the diff of the Git tab, or a note. */
function DiffBody({ slot }: Readonly<{ slot: Slot }>): ReactElement {
  if (slot.kind === 'loading') return <div className="wt-ch-empty">Loading diff…</div>;
  const { entry } = slot;
  if (entry.error) return <div className="wt-ch-empty">{entry.error}</div>;
  if (!entry.diff) return <div className="wt-ch-empty">No textual diff is available.</div>;
  // nosemgrep: typescript.react.security.audit.react-dangerouslysetinnerhtml.react-dangerouslysetinnerhtml -- gitDiffLines escapes every line of the diff
  if (pageHas.gitDiffLines) return <pre className="git-diff" dangerouslySetInnerHTML={{ __html: pageDeps.gitDiffLines(entry.diff) }} />;
  return <pre className="git-diff">{entry.diff}</pre>;
}

/** How far in a row of the tree starts (style.css). */
const depthStyle = (depth: number): CSSProperties => ({ '--depth': String(depth) });

/** A folder of the tree, drawn as the Git tab draws it: a click closes or opens it. */
function FolderRow({ row, onToggle }: Readonly<{ row: Extract<TreeRow, { kind: 'folder' }>; onToggle: () => void }>): ReactElement {
  const icon = pageHas.fileIcons ? pageDeps.fileIconHtml(row.name.split('/').pop() || row.name, { dir: true, open: !row.collapsed }) : '';
  return (
    <button type="button" className="git-folder-row wt-ch-folder" data-folder={row.key} style={depthStyle(row.depth)} aria-expanded={row.collapsed ? 'false' : 'true'} title={row.key} onClick={onToggle}>
      <span className="git-folder-chevron">
        <SvgIcon html={row.collapsed ? PICONS.chevronRight(11) : PICONS.chevronDown(11)} />
      </span>
      {isPlainElement(icon) ? <HtmlElement html={icon} /> : null}
      <span className="git-folder-name mono">{row.name}</span>
      <span className="git-folder-count">{row.count}</span>
    </button>
  );
}

function FileRow({ change, index, depth, open, slot, onToggle }: Readonly<{ change: WtChange; index: number; depth: number; open: boolean; slot: Slot | undefined; onToggle: () => void }>): ReactElement {
  // The rows above say the folder.
  const parts = { ...wtChangeRowParts(change), dir: '' };
  const { name, dir, title, icon } = parts;
  const head = { type: 'button' as const, className: `wt-ch-file${open ? ' open' : ''}`, 'data-file': index, 'aria-expanded': open ? ('true' as const) : ('false' as const), title, style: depthStyle(depth), onClick: onToggle };
  return (
    <>
      {isPlainElement(icon) ? (
        <button {...head}>
          <span className="wt-ch-chevron">
            <SvgIcon html={PICONS.chevronRight(10)} />
          </span>
          <span className={`git-file-code ${change.status}`}>{wtChangeLetter(change)}</span>
          <HtmlElement html={icon} />
          <span className="wt-ch-name mono">{name}</span>
          <span className="wt-ch-dir">{dir}</span>
          <span className="wt-ch-state">{wtChangeState(change)}</span>
        </button>
      ) : (
        // An icon that is not one clean element (the Git tab's helper gave odd markup): the row's inside as the browser parses it.
        // nosemgrep: typescript.react.security.audit.react-dangerouslysetinnerhtml.react-dangerouslysetinnerhtml -- wtChangeRowInnerHtml escapes every name it writes
        <button {...head} dangerouslySetInnerHTML={{ __html: wtChangeRowInnerHtml(change, parts) }} />
      )}
      <div className="wt-ch-diff" data-diff={index} hidden={!open}>
        {slot ? <DiffBody slot={slot} /> : null}
      </div>
    </>
  );
}

function CommitRow({ commit }: Readonly<{ commit: WtCommit }>): ReactElement {
  const { hash, subject, meta, title } = wtCommitRowParts(commit);
  return (
    <div className="wt-ch-commit" title={title}>
      <span className="wt-ch-hash mono">{hash}</span>
      <span className="wt-ch-subject">{subject}</span>
      <span className="wt-ch-commit-meta">{meta}</span>
    </div>
  );
}

/** The unpushed commits: their list, or why there is none. */
function commitsSection(commits: ReturnType<typeof wtCommitsSectionParts>): ReactElement {
  return (
    <section className="wt-ch-section">
      <div className="wt-ch-head">
        <span className="wt-ch-title">Unpushed commits</span>
        <span className="wt-ch-meta">{commits.meta}</span>
      </div>
      {commits.commits.length ? (
        <>
          <div className="wt-ch-list">
            {commits.commits.map((commit, i) => (
              <CommitRow key={i} commit={commit} />
            ))}
          </div>
          {commits.unpushed.truncated ? <div className="add-project-hint wt-hint">{`The latest ${commits.commits.length} of ${commits.unpushed.total} are listed.`}</div> : null}
        </>
      ) : (
        <div className="wt-ch-empty">{commits.empty}</div>
      )}
    </section>
  );
}

/** Where the worktree is, its last commit, and what the verdict says of it. */
function verdictRows(info: ChangesResult): ReactElement {
  const verdict = wtChangesVerdict(info);
  const where = wtChangesWhere(info);
  return (
    <>
      <div className="wt-ch-where mono">
        {info.lastCommit?.subject ? `${where} ` : where}
        {info.lastCommit?.subject ? <span className="wt-ch-last">{info.lastCommit.subject}</span> : null}
      </div>
      <div className={`wt-ch-verdict ${verdict.safe ? 'is-safe' : 'is-warn'}`}>
        {verdict.lines.map((line, i) => (
          <div key={i}>{line}</div>
        ))}
      </div>
    </>
  );
}

/** What a read of the worktree found: the verdict, the uncommitted files and the unpushed commits. */
function ChangesBody({
  info,
  open,
  slots,
  closedFolders,
  onToggle,
  onToggleFolder,
}: Readonly<{ info: ChangesResult; open: Record<number, boolean>; slots: Record<number, Slot | undefined>; closedFolders: Set<string>; onToggle: (index: number, change: WtChange) => void; onToggleFolder: (key: string) => void }>): ReactElement {
  const files = wtChangesSectionParts(info);
  const commits = wtCommitsSectionParts(info);
  // The Git tab's tree. A file keeps its place in what main answered: its diff is kept by it.
  const changes = files.changes;
  const places = new Map(changes.map((change, i) => [change, i]));
  const rows = gitTreeRows(buildGitChangeTree(changes), closedFolders, '');
  return (
    <>
      {verdictRows(info)}
      <section className="wt-ch-section">
        <div className="wt-ch-head">
          <span className="wt-ch-title">Uncommitted changes</span>
          <span className="wt-ch-meta">{files.meta}</span>
        </div>
        {files.changes.length ? (
          <>
            <div className="wt-ch-list">
              {rows.map((row) => {
                if (row.kind === 'folder') return <FolderRow key={`folder:${row.key}`} row={row} onToggle={() => onToggleFolder(row.key)} />;
                const i = present(places.get(row.change), 'change');
                return <FileRow key={`file:${row.key}`} change={row.change} index={i} depth={row.depth} open={!!open[i]} slot={slots[i]} onToggle={() => onToggle(i, row.change)} />;
              })}
            </div>
            {files.total > files.changes.length ? <div className="add-project-hint wt-hint">{`The first ${files.changes.length} of ${files.total} are listed.`}</div> : null}
          </>
        ) : (
          <div className="wt-ch-empty">Nothing to commit: the working tree is clean.</div>
        )}
      </section>
      {commitsSection(commits)}
    </>
  );
}

interface PanelProps {
  project: WtChangesProject;
  wt: Worktree;
  folder: WtFolder | null;
  env: WtChangesDialogEnv;
  onExit: (out: Exit) => void;
}

/** What the legacy closure held: the diffs asked for, the newest read, whether a read ever answered, the open files. */
interface Run {
  diffs: Map<string, DiffEntry>;
  request: number;
  read: boolean;
  alive: boolean;
  started: boolean;
  open: Record<number, boolean>;
}

/** The panel's state, as the reads change it. */
interface Setters {
  setView: Dispatch<SetStateAction<View>>;
  setBusy: Dispatch<SetStateAction<boolean>>;
  setOpen: Dispatch<SetStateAction<Record<number, boolean>>>;
  setSlots: Dispatch<SetStateAction<Record<number, Slot | undefined>>>;
}

/** One read: of which worktree, what it remembers and where it shows. */
interface Read {
  run: Run;
  projectId: string;
  path: string;
  set: Setters;
}

/** Read the worktree: what it shows is replaced, and the open files close. */
async function readChanges({ run: r, projectId, path, set }: Read): Promise<void> {
  const mine = ++r.request;
  r.diffs.clear();
  if (r.read) set.setBusy(true);
  const result = await wtApi<ChangesResult>('getWorktreeChanges', projectId, path);
  if (mine !== r.request || !r.alive) return;
  flushSync(() => {
    set.setBusy(false);
    r.open = {};
    set.setOpen({});
    set.setSlots({});
    if (!result.ok) {
      set.setView({ kind: 'error', text: result.error || 'Could not read the worktree.' });
      return;
    }
    r.read = true;
    set.setView({ kind: 'info', info: result });
  });
}

/** Open or close a file of the list; its diff is read once, the first time. */
async function toggleDiff({ run: r, projectId, path, set }: Read, index: number, change: WtChange): Promise<void> {
  const opening = !r.open[index];
  r.open = { ...r.open, [index]: opening };
  set.setOpen(r.open);
  if (!opening) return;
  const cached = r.diffs.get(change.path);
  if (cached) {
    set.setSlots((prev) => ({ ...prev, [index]: { kind: 'entry', entry: cached } }));
    return;
  }
  set.setSlots((prev) => ({ ...prev, [index]: { kind: 'loading' } }));
  const mine = r.request;
  const result = await wtApi<FileDiffAnswer>('getWorktreeFileDiff', projectId, path, change.path);
  if (mine !== r.request) return;
  const entry: DiffEntry = result.ok ? { diff: result.diff || '', truncated: !!result.truncated } : { error: result.error || 'Could not load this diff.' };
  r.diffs.set(change.path, entry);
  if (r.open[index]) flushSync(() => set.setSlots((prev) => ({ ...prev, [index]: { kind: 'entry', entry } })));
}

/** What the panel shows of the worktree, and what reads it, opens a file and folds a folder. */
function useWtChanges(projectId: string, path: string) {
  const [view, setView] = useState<View>({ kind: 'loading' });
  const [busy, setBusy] = useState(false);
  const [open, setOpen] = useState<Record<number, boolean>>({});
  const [slots, setSlots] = useState<Record<number, Slot | undefined>>({});
  const [closedFolders, setClosedFolders] = useState<Set<string>>(() => new Set());
  const run = useRef<Run>({ diffs: new Map(), request: 0, read: false, alive: true, started: false, open: {} });
  const read = (): Read => ({ run: run.current, projectId, path, set: { setView, setBusy, setOpen, setSlots } });
  const load = (): Promise<void> => readChanges(read());
  const toggle = (index: number, change: WtChange): Promise<void> => toggleDiff(read(), index, change);
  const toggleFolder = (key: string): void =>
    setClosedFolders((prev) => {
      const next = new Set(prev);
      if (!next.delete(key)) next.add(key);
      return next;
    });
  return { view, busy, open, slots, closedFolders, run, load, toggle, toggleFolder };
}

/** Escape, captured so nothing under the panel sees it; the first read; Close takes the focus. */
function usePanelOpened(run: RefObject<Run>, load: () => Promise<void>, closeRef: RefObject<HTMLButtonElement | null>, onExit: (out: Exit) => void): void {
  const latest = useRef(onExit);
  latest.current = onExit;
  useLayoutEffect(() => {
    const r = run.current;
    r.alive = true;
    const onKey = (e: KeyboardEvent): void => {
      if (e.key !== 'Escape') return;
      e.stopPropagation();
      latest.current(null);
    };
    const stopKeys = listenOnBothWindows('document', 'keydown', onKey, { capture: true });
    closeRef.current?.focus();
    if (!r.started) {
      r.started = true;
      void load();
    }
    return () => {
      r.alive = false;
      stopKeys();
    };
  }, []); // eslint-disable-line react-hooks/exhaustive-deps -- once, as the panel opens: `load` is new at each render, and running again would take the focus back to Close
}

/** "Remove worktree…", the Git tab and Close. */
function PanelActions({ project, wt, folder, closeRef, onExit }: Readonly<Omit<PanelProps, 'env'> & { closeRef: RefObject<HTMLButtonElement | null> }>): ReactElement {
  return (
    <div className="add-project-actions wt-ch-actions">
      {wt.isMain ? null : (
        <button type="button" className="add-project-cancel-btn wt-ch-remove" data-act="remove" onClick={() => onExit('remove')}>
          Remove worktree…
        </button>
      )}
      {folder ? <button type="button" className="add-project-cancel-btn" data-act="git-tab" title="Stage and commit there" onClick={() => onExit('git-tab')}>{`Open in the ${wtToolName(project.id)} tab`}</button> : null}
      <button ref={closeRef} type="button" className="add-project-add-btn" data-act="close" onClick={() => onExit(null)}>
        Close
      </button>
    </div>
  );
}

/** The worktree's name, and the button that reads it again. */
function panelTop(wt: Worktree, load: () => Promise<void>): ReactElement {
  return (
    <div className="wt-ch-top">
      <h3>
        <SvgIcon html={WT_ICONS.gitGraph(15)} />
        <span>{wtLabel(wt)}</span>
      </h3>
      <button
        type="button"
        className="ws-btn ws-btn--sm ws-btn--icon"
        data-act="reload"
        title="Read again"
        onClick={() => {
          void load();
        }}
      >
        <SvgIcon html={refreshIcon(13)} />
      </button>
    </div>
  );
}

/** The panel: the frame, the read of the worktree and the diffs a click opens. */
function WtChangesPanel({ project, wt, folder, env, onExit }: Readonly<PanelProps>): ReactElement {
  const { view, busy, open, slots, closedFolders, run, load, toggle, toggleFolder } = useWtChanges(project.id, wt.path);
  const closeRef = useRef<HTMLButtonElement>(null);
  usePanelOpened(run, load, closeRef, onExit);

  return (
    <div className="add-project-dialog ws-prompt wt-dialog wt-dialog--changes" role="dialog" aria-modal="true" aria-label={`Uncommitted files and unpushed commits of ${wtLabel(wt)}`}>
      {panelTop(wt, load)}
      <div className="add-project-hint mono wt-dialog-path" title={wt.path}>
        {wtShortPath(wt.path, env.homeDir())}
      </div>
      <div className={`wt-ch-body${busy ? ' is-busy' : ''}`}>
        {view.kind === 'loading' ? (
          <div className="git-loading">
            <span className="git-loading-dot" />
            Reading the worktree…
          </div>
        ) : null}
        {view.kind === 'error' ? <div className="wt-dialog-error">{view.text}</div> : null}
        {view.kind === 'info' ? (
          <ChangesBody
            info={view.info}
            open={open}
            slots={slots}
            closedFolders={closedFolders}
            onToggle={(index, change) => {
              void toggle(index, change);
            }}
            onToggleFolder={toggleFolder}
          />
        ) : null}
      </div>
      <PanelActions project={project} wt={wt} folder={folder} closeRef={closeRef} onExit={onExit} />
    </div>
  );
}
