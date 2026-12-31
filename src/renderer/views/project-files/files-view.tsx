// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The tab itself: the folders' tabs, the side panel's header and divider, the explorer or the
// Search, and the editors put back where they were.
import type { MouseEvent as ReactMouseEvent } from 'react';
import { mountIsland, unmountIsland } from '../../app/mount';
import { present } from '../../../common/present';
import * as FileSelection from '../../../../shared/src/file-selection';
import { alertOnTarget } from '../../ui/overlay-target';
import { FICONS, goToFileIcon } from '../files-common/icons';
import { filesKeyHint } from '../files-common/keys';
import type { FilesProject as Project, FilesRoot } from '../files-common/paths';
import { filesHeadMarkup, FilesTabView, rootTabsMarkup } from './FilesParts';
import type { FilesHeadProps } from './FilesParts';
import type { RootTab } from './FilesRoots';
import { explorerNewEntry, explorerPaste } from './files-actions';
import { ensureProjectEditor, openFileInProjectEditor, showProjectEditorTab } from './files-editors';
import { env } from './files-env';
import { onExplorerKey } from './files-keys';
import { explorerMenuItems, explorerSelectionItems } from './files-menu';
import { currentFilesRoot, filesState, filesUi, kept } from './files-store';
import { menuItem, showMenu } from './files-tab-state';
import type { FilesState, MenuItemSpec, ProjectEditor } from './files-tab-state';
import { renderTimeline } from './files-timeline';
import { listProjectDir, renderFileTree } from './files-tree';
import { goToFile } from './go-to-file';

// The narrowest the side panel gets: its header still holds the view switch,
// two actions and the "More Actions" button.
export const FILES_TREE_MIN_WIDTH = 180;

export function bindFilesDivider(project: Project, container: HTMLElement): void {
  const handle = present(container.querySelector<HTMLElement>('.ws-files-divider'), 'files divider');
  const storageKey = `project-files-tree-width:${project.id}`;
  const saved = Number(localStorage.getItem(storageKey));
  const resize = (width: number): number => {
    const max = Math.max(0, Math.min(600, container.getBoundingClientRect().width * 0.6));
    const next = Math.round(Math.max(Math.min(FILES_TREE_MIN_WIDTH, max), Math.min(max, width)));
    container.style.setProperty('--files-tree-width', `${next}px`);
    handle.setAttribute('aria-valuenow', String(next));
    return next;
  };
  if (Number.isFinite(saved) && saved > 0) resize(saved);
  let drag: { x: number; width: number } | null = null;
  const firstWidth = (): number => present(container.firstElementChild, 'files side').getBoundingClientRect().width;
  handle.onpointerdown = (event) => {
    if (event.button !== 0) return;
    event.preventDefault();
    handle.focus();
    drag = { x: event.clientX, width: firstWidth() };
    handle.setPointerCapture(event.pointerId);
    container.classList.add('is-resizing');
  };
  handle.onpointermove = (event) => {
    if (drag) resize(drag.width + event.clientX - drag.x);
  };
  handle.onlostpointercapture = () => {
    if (!drag) return;
    drag = null;
    container.classList.remove('is-resizing');
    localStorage.setItem(storageKey, String(parseFloat(container.style.getPropertyValue('--files-tree-width')) || firstWidth()));
  };
  handle.onkeydown = (event) => {
    if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight') return;
    event.preventDefault();
    const width = firstWidth();
    localStorage.setItem(storageKey, String(resize(width + (event.key === 'ArrowLeft' ? -20 : 20))));
  };
}

function rootIcon(kind: FilesRoot['kind']): string {
  if (kind === 'project') return env.PICONS.file(12);
  return kind === 'worktree' ? env.PICONS.branch(12) : env.PICONS.folder(12);
}

/** The folders' tabs: the project folder, then each attached folder, the current one active. */
function filesRootTabs(project: Project, current: string): RootTab[] {
  return env.filesRoots(project).map((r) => ({ path: r.path, label: r.label, icon: rootIcon(r.kind), active: r.path === current }));
}

/** The folders' tabs as markup, for the callers that ask for it; the tab is drawn live by FilesTabView. */
export function filesRootTabsHtml(project: Project, current: string): string {
  return rootTabsMarkup(filesRootTabs(project, current));
}

// The side panel's two views, as VS Code's activity bar has them.
export const FILES_SIDE_VIEWS = ['explorer', 'search'];

export function filesSideView(project: Project): string {
  const view = filesUi(project).view;
  return FILES_SIDE_VIEWS.find((known) => known === view) || 'explorer';
}

interface HeadActionSpec {
  act: string;
  label: string;
  icon: string;
  fold?: boolean;
}

/**
 * The buttons of the side panel's header for a view. `fold` ones go into the
 * "More Actions" menu when the panel is too narrow for all of them (CSS
 * container queries hide them; the menu lists every action).
 */
export function filesHeadActions(view: string): HeadActionSpec[] {
  if (view === 'search') {
    return [
      { act: 'search-refresh', label: 'Refresh', icon: env.PICONS.refresh(14) },
      { act: 'search-clear', label: 'Clear Search Results', icon: env.PICONS.x(13), fold: true },
      { act: 'search-collapse', label: 'Collapse All', icon: FICONS.collapse(14), fold: true },
    ];
  }
  return [
    { act: 'new-file', label: 'New File…', icon: FICONS.newFile(14) },
    { act: 'new-folder', label: 'New Folder…', icon: FICONS.newFolder(14) },
    { act: 'refresh', label: 'Refresh Explorer', icon: env.PICONS.refresh(14), fold: true },
    { act: 'collapse', label: 'Collapse Folders', icon: FICONS.collapse(14), fold: true },
    { act: 'open', label: 'Open Folder', icon: env.ICONS.folderOpen(14), fold: true },
  ];
}

function headTitle(project: Project, root: string, view: string): string {
  if (view === 'search') return 'Search';
  return root === project.root ? 'Project folder' : env.pathBasename(root);
}

/** What the side panel's header shows for a root and a view (its buttons are wired by the tab). */
function filesHeadProps(project: Project, root: string, view: string): FilesHeadProps {
  const title = headTitle(project, root, view);
  const viewButtons = [
    { name: 'explorer', label: `Explorer (${filesKeyHint('⇧⌘E', 'Ctrl+Shift+E')})`, icon: FICONS.explorer(15), on: view === 'explorer' },
    { name: 'search', label: `Search (${filesKeyHint('⇧⌘F', 'Ctrl+Shift+F')})`, icon: env.PICONS.search(14), on: view === 'search' },
  ];
  // In the explorer the "•••" menu also holds the selection, so it is always
  // there, right after Collapse Folders; in Search it only gathers what is folded.
  return { viewButtons, title, root, actions: filesHeadActions(view), search: view === 'search', moreIcon: FICONS.more(14), find: { label: `Go to File (${filesKeyHint('⌘P', 'Ctrl+P')})`, icon: goToFileIcon(14) } };
}

/** The header as markup, for the callers that ask for it; the tab is drawn live by FilesTabView. */
export function filesHeadHtml(project: Project, root: string, view: string): string {
  return `
    <div class="ws-files-head">
      ${filesHeadMarkup(filesHeadProps(project, root, view))}
    </div>`;
}

export function setFilesSideView(project: Project, body: HTMLElement, view: string): boolean {
  if (!FILES_SIDE_VIEWS.includes(view) || filesSideView(project) === view) return false;
  filesUi(project).view = view;
  void renderFilesTab(project, body);
  return true;
}

/** Where the toolbar's New File puts it: the selected folder, or the selected file's folder. */
export function selectedFolderOf(state: FilesState): string {
  const rel = state.selected;
  if (!rel) return '';
  const entries = state.cache.get(env.parentRelative(rel))?.entries || [];
  const entry = entries.find((e) => e.relativePath === rel);
  return entry?.type === 'directory' ? rel : env.parentRelative(rel);
}

export function explorerHeadHandlers(project: Project, root: string, body: ParentNode, state: FilesState): Record<string, () => unknown> {
  const list = () => body.querySelector<HTMLElement>('#ws-files-list');
  const redraw = async (): Promise<void> => {
    const el = list();
    if (el) await renderFileTree(project, el, state);
  };
  return {
    open: async () => {
      const result = await window.api.openPath(root);
      if (result?.error) alertOnTarget(result.error);
    },
    refresh: async () => {
      state.cache.clear();
      await redraw();
    },
    collapse: async () => {
      state.expanded.clear();
      await redraw();
    },
    // Every folder, level by level, without node_modules or .git, up to a limit (file-selection.js).
    'expand-all': async () => {
      const folders = await FileSelection.collectFolders((rel) => listProjectDir(project, state, rel));
      state.expanded = new Set(folders);
      await redraw();
    },
    'new-file': () => explorerNewEntry(project, root, selectedFolderOf(state), 'file'),
    'new-folder': () => explorerNewEntry(project, root, selectedFolderOf(state), 'folder'),
  };
}

/** A tab being drawn; `handlers` are what its header's buttons do. */
interface FilesTab {
  project: Project;
  body: HTMLElement;
  root: string;
  view: string;
  state: FilesState;
  handlers: Partial<Record<string, (event?: Event) => unknown>>;
}

/**
 * The "•••" menu: the actions the narrow header folded away, then (explorer) the selection.
 * Collapse All and Expand All are always in the explorer's menu, so Collapse is not repeated among the folded ones.
 */
function moreItems({ project, body, root, view, state, handlers }: FilesTab, head: HTMLElement): MenuItemSpec[] {
  const folded: MenuItemSpec[] = filesHeadActions(view)
    .filter((a) => a.fold && (view === 'search' || a.act !== 'collapse') && head.querySelector<HTMLElement>(`[data-act="${a.act}"]`)?.offsetParent === null)
    .map((a) => menuItem({ label: a.label, icon: a.icon }, { onClick: handlers[a.act] }));
  if (view === 'search') return folded;
  const tree: MenuItemSpec[] = [menuItem({ label: 'Expand All', icon: FICONS.expand(14) }, { onClick: handlers['expand-all'] }), menuItem({ label: 'Collapse All', icon: FICONS.collapse(14) }, { onClick: handlers.collapse })];
  return [folded, tree, explorerSelectionItems(project, root, body, state)].filter((part) => part.length).flatMap((part, index) => (index ? [{ sep: true }, ...part] : part));
}

function headAct(tab: FilesTab, act: string, event: ReactMouseEvent<HTMLElement>): void {
  if (act !== 'more') {
    tab.handlers[act]?.(event.nativeEvent);
    return;
  }
  const head = present(event.currentTarget.closest<HTMLElement>('.ws-files-head'), 'files head');
  const items = moreItems(tab, head);
  if (items.length) showMenu(items, { anchor: event.currentTarget });
}

/** The first mount of a tab's body: the keys its content is drawn with (a new one is a new DOM, as the template was). */
let filesTabDraws = 0;

function mountTab(tab: FilesTab): void {
  const { project, body, root, view } = tab;
  filesTabDraws += 1;
  mountIsland(
    body,
    <FilesTabView
      key={filesTabDraws}
      roots={filesRootTabs(project, root)}
      onRoot={(path) => {
        if (path === currentFilesRoot(project)) return;
        filesUi(project).root = path;
        void renderFilesTab(project, body);
      }}
      rootsOpen={filesUi(project).rootsOpen}
      onRootsOpen={(open) => {
        filesUi(project).rootsOpen = open;
      }}
      view={view}
      root={root}
      isProject={root === project.root}
      head={{
        ...filesHeadProps(project, root, view),
        onView: (name) => {
          if (!setFilesSideView(project, body, name) && name === 'search') env.focusFilesSearch(body);
        },
        onAct: (act, event) => {
          headAct(tab, act, event);
        },
      }}
    />,
    { sync: true },
  );
}

function headHandlers({ project, body, root, view, state }: FilesTab): FilesTab['handlers'] {
  return { 'go-to-file': () => goToFile.run?.(project, body), ...(view === 'search' ? env.filesSearchHeadHandlers(project, root, body) : explorerHeadHandlers(project, root, body, state)) };
}

/** The side editor of this project, when it has a file open. */
function restoreSideEditor(projectId: string, body: HTMLElement): void {
  const side = kept.sideEditor;
  if (side?.projectId !== projectId || !side.panel.filePath) return;
  const pane = present(body.querySelector<HTMLElement>('#ws-editor-side'), 'side pane');
  pane.hidden = false;
  pane.replaceChildren(side.host);
  present(body.querySelector('.ws-editor-area'), 'editor area').classList.add('has-side');
}

/** The editors and a diff belong to the page: put back whichever is open. */
function restoreEditors(projectId: string, body: HTMLElement): ProjectEditor {
  const host = present(body.querySelector<HTMLElement>('#ws-editor'), 'editor area');
  const ed = ensureProjectEditor(projectId);
  if (kept.diffView?.projectId === projectId) {
    host.replaceChildren(kept.diffView.el);
  } else if (ed.tabs.tabs.length) {
    host.replaceChildren(ed.host);
    void showProjectEditorTab(ed, present(ed.tabs.active || ed.tabs.lastUsed(), 'tab'));
  }
  restoreSideEditor(projectId, body);
  return ed;
}

async function drawExplorer({ project, body, root, state }: FilesTab): Promise<void> {
  const list = present(body.querySelector<HTMLElement>('#ws-files-list'), 'file list');
  // The empty part of the tree acts on the folder itself; files dropped from outside move in.
  env.bindFileList(list, {
    menu: (at) => {
      showMenu(explorerMenuItems(project, root, null), at);
    },
    key: (event) => {
      onExplorerKey(event, { project, root, entry: null }, null);
    },
    paste: (folder, source) => explorerPaste(project, root, folder, source),
  });
  renderTimeline(project, state);
  await renderFileTree(project, list, state);
}

export async function renderFilesTab(project: Project, body: HTMLElement): Promise<void> {
  body.classList.add('ws-body--files');
  const root = currentFilesRoot(project);
  const view = filesSideView(project);
  const state = filesState(project, root);
  // The roots of the last draw (tree, Timeline, Search) go with it.
  body.querySelectorAll('#ws-files-list, #ws-timeline, #ws-search').forEach((element) => {
    unmountIsland(element, { sync: true });
  });
  const tab: FilesTab = { project, body, root, view, state, handlers: {} };
  mountTab(tab);
  bindFilesDivider(project, present(body.querySelector<HTMLElement>('.ws-files'), 'files tab'));
  tab.handlers = headHandlers(tab);
  const ed = restoreEditors(project.id, body);
  if (view === 'search') env.renderFilesSearch(project, root, body.querySelector<HTMLElement>('#ws-search'));
  else await drawExplorer(tab);
  const hasEditor = kept.diffView?.projectId === project.id || ed.tabs.tabs.length > 0;
  if (!hasEditor && state.selected && env.selectedProject()?.id === project.id) await openFileInProjectEditor(project, state.selected, { root });
}
