// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The Timeline under the tree: the commits that changed a file, from git, and what a commit's
// row does (its changes, the file as it was then, the commit in the Git Graph).
import { mountIsland, unmountIsland } from '../../app/mount';
import { present } from '../../../common/present';
import { alertOnTarget } from '../../ui/overlay-target';
import { timelineAgo } from '../files-common/format';
import { FICONS } from '../files-common/icons';
import type { FilesProject as Project, FolderRef } from '../files-common/paths';
import { gitGraphAsk } from '../git-graph/asked';
import type { GgState } from '../git-graph/types';
import { TimelineView } from './FilesParts';
import type { TimelineRowView } from './FilesParts';
import { showDiffView } from './files-diff';
import { env } from './files-env';
import { currentFilesRoot, filesState, filesUi, kept } from './files-store';
import { asked, menuItem, showMenu } from './files-tab-state';
import type { DirEntry, FilesState, MenuItemSpec, TimelineData, TimelineEntry, TimelineItem } from './files-tab-state';

type Timeline = NonNullable<FilesState['timeline']>;

export async function openTimeline(project: Project, root: string, entry: DirEntry): Promise<void> {
  const state = filesState(project, root);
  state.timeline = { rel: entry.relativePath, name: entry.name, isDir: entry.type === 'directory', data: null, error: null, request: 0 };
  if (currentFilesRoot(project) !== root) {
    filesUi(project).root = root;
    env.renderOverview();
  }
  await loadTimeline(project, state);
}

function settleTimeline(timeline: Timeline, result: TimelineData | null | undefined): void {
  timeline.loading = false;
  timeline.data = result?.ok ? result : null;
  timeline.error = result?.ok ? null : result?.error || 'Could not read the history.';
}

export async function loadTimeline(project: Project, state: FilesState): Promise<void> {
  const timeline = state.timeline;
  if (!timeline) return;
  const request = (timeline.request = (timeline.request || 0) + 1);
  timeline.loading = true;
  renderTimeline(project, state);
  const result = await asked(() => window.api.getFileTimeline(state.root, timeline.rel));
  if (state.timeline !== timeline || timeline.request !== request) return;
  settleTimeline(timeline, result);
  renderTimeline(project, state);
}

/** The commits as rows say them, after the changes not committed yet. */
function timelineItems(data: TimelineData): TimelineItem[] {
  const items: TimelineItem[] = [];
  if (data.uncommitted) items.push({ hash: null, subject: 'Uncommitted changes', meta: 'Working tree' });
  for (const entry of data.entries || []) items.push({ ...entry, meta: `${entry.authorName} · ${timelineAgo(Number(entry.date))}` });
  return items;
}

/** The note shown in place of the list, or the commits. */
function timelineContent(timeline: Timeline): { note: string | null; items: TimelineItem[] } {
  const data = timeline.data;
  const only = (note: string) => ({ note, items: [] });
  if (timeline.loading && !data) return only('Reading the history…');
  if (timeline.error) return only(timeline.error);
  if (!data?.repoRoot) return only('Not in a Git repository, so there is no history to show.');
  const items = timelineItems(data);
  return { note: items.length ? null : 'No commits yet.', items };
}

function rowTitle(item: TimelineItem): string {
  if (!item.hash) return 'Changes not committed yet';
  return `${item.shortHash} · ${item.authorName} <${item.authorEmail}>\n${new Date(Number(item.date)).toLocaleString()}\n\n${item.subject}`;
}

function timelineRow(project: Project, state: FilesState, item: TimelineItem, index: number): TimelineRowView {
  const timeline = present(state.timeline, 'timeline');
  const repoRoot = timeline.data?.repoRoot;
  const open = (): void => {
    if (!timeline.isDir) void openTimelineChange(project, state, item);
    else if (item.hash) showCommitInGitGraph(project, repoRoot, item.hash);
  };
  return {
    key: `${index}:${item.hash ?? ''}`,
    working: !item.hash,
    title: rowTitle(item),
    subject: item.subject,
    meta: item.meta,
    onOpen: open,
    onContextMenu: (event) => {
      event.preventDefault();
      showMenu(timelineMenuItems(project, state, item), { x: event.clientX, y: event.clientY });
    },
  };
}

export function renderTimeline(project: Project, state: FilesState): void {
  const pane = env.projectViewer?.querySelector<HTMLElement>('#ws-timeline');
  if (!pane || pane.dataset.root !== state.root) return;
  const timeline = state.timeline;
  pane.hidden = !timeline;
  if (!timeline) {
    unmountIsland(pane, { sync: true });
    pane.replaceChildren();
    return;
  }
  const { note, items } = timelineContent(timeline);
  const rows = items.map((item, index) => timelineRow(project, state, item, index));
  mountIsland(
    pane,
    <TimelineView
      rel={timeline.rel}
      name={timeline.name}
      refreshIcon={env.PICONS.refresh(13)}
      closeIcon={env.PICONS.x(12)}
      onRefresh={() => {
        void loadTimeline(project, state);
      }}
      onClose={() => {
        state.timeline = null;
        renderTimeline(project, state);
      }}
      note={note}
      rows={rows}
    />,
    { sync: true },
  );
}

export async function openTimelineChange(project: Project, state: FilesState, item: TimelineEntry): Promise<void> {
  const { timeline } = state;
  const result = await asked(() => window.api.getFileTimelineDiff(state.root, present(timeline, 'timeline').rel, item.hash, item.path || undefined, item.oldPath || undefined));
  if (!result?.ok) {
    alertOnTarget(result?.error || 'Could not read this change.');
    return;
  }
  const what = item.hash ? `${item.shortHash} · ${item.subject}` : 'Uncommitted changes';
  showDiffView(project, { title: present(timeline, 'timeline').name, detail: what, oldContent: result.oldContent, newContent: result.newContent, filename: present(timeline, 'timeline').name });
}

export async function openTimelineVersion(project: Project, state: FilesState, item: TimelineEntry): Promise<void> {
  const { timeline } = state;
  const result = await asked(() => window.api.getFileAtCommit(state.root, present(timeline, 'timeline').rel, item.hash, item.path || undefined));
  if (!result?.ok) {
    alertOnTarget(result?.error || 'Could not read this version.');
    return;
  }
  const { name } = present(timeline, 'timeline');
  showDiffView(project, { title: `${name} at ${item.shortHash}`, detail: item.subject, oldContent: result.content, newContent: result.content, filename: name });
  // Same text on both sides reads as "No differences"; show the version itself instead.
  const body = env.projectViewer?.querySelector<HTMLElement>('.ws-diff-view .ws-diff-body');
  if (body) {
    body.replaceChildren();
    const view = env.createReadOnlyViewer(body, result.content, name);
    if (kept.diffView) kept.diffView.view = view;
  }
}

/** A folder's path without its trailing separators. */
const folderPath = (path: string | null | undefined): string => (path || '').replace(/(?<![\\/])[\\/]+$/, '');

/** The attached folder that is this repository, for History (the Git Graph) in the Git tab. */
export function gitGraphFolderFor(project: Project, repoRoot: string | null | undefined): FolderRef | null {
  const wanted = folderPath(repoRoot);
  return (project.folders || []).find((f) => folderPath(f?.path) === wanted || folderPath(f?.realPath) === wanted) || null;
}

/**
 * A History already showing several repositories, this one among them, keeps them (the commit
 * is focused in its own row); otherwise it shows this one.
 */
function pickRepository(projectId: string, state: GgState, path: string): void {
  const shown = Array.isArray(state.selectedRepos) ? state.selectedRepos : [];
  if (shown.length > 1 && shown.includes(path)) return;
  const alreadyShown = state.selectedRepo === path && shown.length <= 1;
  state.selectedRepos = [path];
  if (alreadyShown) return;
  state.selectedRepo = path;
  state.selectedHash = null;
  state.detailsData = null;
  state.repositories = null;
  env.gitGraphSaveUiPrefs(projectId, state);
}

export function showCommitInGitGraph(project: Project, repoRoot: string | null | undefined, hash: string): void {
  const folder = gitGraphFolderFor(project, repoRoot);
  if (!folder) return;
  const state = env.gitGraphState(project.id);
  // The view first: switching to History hands it the repositories of the one
  // left, and the choice below has to come after that.
  env.setProjectGitView(project, 'history');
  pickRepository(project.id, state, folder.path);
  gitGraphAsk(state, { pendingFocusHash: hash, pendingFocusRepo: folder.path, focusTries: 0 });
  env.showProjectTab(project, 'git');
  // Already loaded: the commit can be picked right away.
  const body = env.projectViewer?.querySelector<HTMLElement>('#git-workspace-view');
  const loaded: Partial<GgState> = state;
  if (state.repositories && body && (loaded.rows || []).length) env.gitGraphFocusPending(project, state, body);
}

/** What a commit's menu has and the uncommitted changes' has not. */
function commitItems(project: Project, item: TimelineEntry, hash: string, repoRoot: string | null | undefined): MenuItemSpec[] {
  const inGraph = !!(repoRoot && gitGraphFolderFor(project, repoRoot));
  return [
    {
      label: 'Show in Git Graph',
      icon: env.PICONS.merge(14),
      disabled: !inGraph,
      hint: inGraph ? '' : 'attach the repository',
      onClick: () => {
        showCommitInGitGraph(project, repoRoot, hash);
      },
    },
    { sep: true },
    { label: 'Copy Commit ID', onClick: () => window.api.writeClipboard(item.hash) },
    { label: 'Copy Commit Message', onClick: () => window.api.writeClipboard(item.subject) },
  ];
}

export function timelineMenuItems(project: Project, state: FilesState, item: TimelineEntry): MenuItemSpec[] {
  const timeline = present(state.timeline, 'timeline');
  const items: MenuItemSpec[] = [menuItem({}, { head: item.hash ? item.shortHash : 'Working tree' })];
  if (!timeline.isDir) {
    items.push({ label: 'Open Changes', icon: FICONS.compare(14), onClick: () => openTimelineChange(project, state, item) });
    if (item.hash) items.push({ label: 'Open File at This Version', icon: env.PICONS.file(14), onClick: () => openTimelineVersion(project, state, item) });
  }
  if (item.hash) items.push(...commitItems(project, item, item.hash, timeline.data?.repoRoot));
  return items;
}
