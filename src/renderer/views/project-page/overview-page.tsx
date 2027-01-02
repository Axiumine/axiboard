// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The project's page: header, tab bar and the body of the tab on screen (legacy renderOverview),
// the Plan and Todos counts in the tab bar, and the Overview tab's body.
//
// The page is one React root on #project-viewer, drawn again in place on every renderOverview, so
// its elements stay (the tab bar, its scroll, the focus). Its `#ws-body` is empty and is what the
// tab's own renderer fills: for the tabs drawn here (Overview, Settings, Plan, Todos), whose trees
// draw again in place too, it is the same element from one draw of the tab to the next; for the
// tabs other modules fill (Session, Files, Git, Knowledge, Env, a window's note), it is a new element
// at each draw, as they expect an empty one (the D4 remount kept, with the window pin's: see below).
// The header's controls are React's; what the legacy code did to the DOM after drawing (the tab
// bar kept where it was scrolled to, the repository links, the window pin, the folder chip labels)
// is done after the tree is committed, in the order it was.
import type { ReactElement } from 'react';
import { mountIsland, unmountIsland } from '../../app/mount';
import { ProjectHeader } from './ProjectHeader';
import { ProjectWindowHeader, windowHeaderModel } from './ProjectWindowHeader';
import type { WindowHeaderModel } from './ProjectWindowHeader';
import { closeUnchanged } from '../overview/edit/open-edits';
import { OverviewGrid } from '../overview/OverviewGrid';
import { followVisit } from './project-visit';
import { paintFolderChipLabels, loadProjectGit } from './folder-git';
import { projectWindow } from './project-window';
import type { ProjectWindowInfo } from './project-window';
import { renderVcsBody, shownTab } from './vcs-body';
import { leaveWindowSessions, renderWindowSessions } from './WindowSessions';
import { call, maybe, state as pageState } from './shell-page';
import { own } from './shell-calls';
import { projectViewerEl, ui } from './shell-state';
import type { ShellProject, ShellSession } from './shell-state';
import { present } from '../../../common/present';

interface PageProps {
  project: ShellProject;
  tabName: string;
  tabSession: ShellSession | null;
  showSessionTab: boolean;
  running: number;
  state: string;
  tabsScroll: number;
  /** In a project window: the window's header, not the page's. */
  windowHeader: WindowHeaderModel | null;
  /** The body's key: the same while the tab is drawn here again, new at each draw for the others. */
  bodyKey: string;
  draw: number;
}

function ProjectPage({ project, tabName, tabSession, showSessionTab, running, state, tabsScroll, windowHeader, bodyKey, draw }: Readonly<PageProps>): ReactElement {
  return (
    <>
      {windowHeader ? <ProjectWindowHeader model={windowHeader} draw={draw} /> : <ProjectHeader project={project} tabName={tabName} tabSession={tabSession} showSessionTab={showSessionTab} running={running} state={state} tabsScroll={tabsScroll} draw={draw} />}
      <div key={bodyKey} className="ws-body" id="ws-body"></div>
    </>
  );
}

/** The page's draws: the key of a body that is new at each draw. */
let draws = 0;
/** The tabs whose body is drawn in place by this package (their trees reconcile). */
const IN_PLACE_TABS = new Set(['overview', 'settings', 'sessions', 'workboard']);

/** The window a project window is, or nothing in the main window. */
type Win = ProjectWindowInfo | null;

/** The tab to draw. The Session tab is the terminal under this header; outside the working layout there is nothing to put under it. */
function drawnTab(project: ShellProject): string {
  if (call.projectTab(project) === 'session' && !ui().working) call.setProjectTab(project, 'overview');
  return shownTab(project);
}

/** What the header says of the project's sessions and tasks, as they are now. */
function headerModel(project: ShellProject, tabName: string): Pick<PageProps, 'tabSession' | 'showSessionTab' | 'running' | 'state'> {
  const tabSession = call.projectTabSession(project);
  const showSessionTab = tabName === 'session' || !!tabSession || !!maybe.projectHasOpenSessions?.(project);
  const running = call.runningTasksFor(project);
  const state = call.groupState(call.projectSessionsAll(project));
  return { tabSession, showSessionTab, running, state };
}

/** The body's key: the same while the tab is drawn in it again, new at each draw for the others. */
function bodyKeyOf(projectId: string, tabName: string, win: Win): string {
  const inPlace = win?.tab !== 'note' && (IN_PLACE_TABS.has(tabName) || pageState.planTabs().has(tabName));
  return inPlace ? `tab:${projectId}:${tabName}` : `draw:${draws}`;
}

type TabBody = (project: ShellProject, body: HTMLElement, tabName: string, win: Win) => void;

const renderVcsTab: TabBody = (project, body, tabName, win) => renderVcsBody(project, body, { tab: tabName, win });

/** What fills the body of each tab; the Plan and Todos tabs are the plan's, and any other tab shows the Overview. */
const TAB_BODIES = new Map<string, TabBody>([
  // The Session tab's content is the terminal area, laid out under the header by CSS.
  ['session', (_project, body) => body.replaceChildren()],
  ['sessions', renderWindowSessions],
  ['settings', (project, body) => call.renderSettings(project, body)],
  ['files', (project, body) => call.renderFilesTab(project, body)],
  ['git', renderVcsTab],
  ['hg', renderVcsTab],
  ['factory', (project, body) => call.renderFactoryTab(project, body)],
  ['activity', (project, body) => call.renderActivityTab(project, body, () => own.showProjectTab(project, 'overview'))],
  ['knowledge', (project, body) => call.renderKnowledgeTab(project, body)],
  ['env', (project, body) => call.renderEnvTab(project, body)],
  ['queue', (project, body) => call.renderMergeQueueTab(project, body)],
  ['workboard', (project, body) => call.renderWorkboardTab(project, body)],
]);

/** Fill `#ws-body` with the tab on screen, or with the note in a note's window. */
function fillBody(project: ShellProject, body: HTMLElement, tabName: string, win: Win): void {
  if (win?.tab === 'note') {
    call.renderNoteWindow(project, body);
    return;
  }
  const fill = TAB_BODIES.get(tabName);
  if (fill) fill(project, body, tabName, win);
  else if (pageState.planTabs().has(tabName)) call.renderPlanTab(project, body, tabName);
  else own.renderOverviewBody(project, body);
}

/** Read the plan's files and the folders' git state again, and patch what shows them if the project is still on screen. */
function refreshPage(project: ShellProject): void {
  void call.loadProjectFiles(project).then(() => {
    if (call.selectedProject()?.id === project.id) own.renderPlanMeta(project);
  });
  void loadProjectGit(project).then((changed) => {
    if (changed && call.selectedProject()?.id === project.id) own.applyGitStatus(project);
  });
}

export function renderOverview(): void {
  const project = call.selectedProject();
  const viewer = projectViewerEl();
  if (!project || !viewer) return;
  call.hideSessionHoverPreview();
  const tabName = drawnTab(project);
  const header = headerModel(project, tabName);

  const win = projectWindow();
  const windowHeader = win ? windowHeaderModel(project, tabName) : null;
  // The tab bar keeps where it was scrolled to when the page is drawn again.
  const tabsScroll = viewer.querySelector('.ws-tabs')?.scrollLeft || 0;
  draws += 1;
  const bodyKey = bodyKeyOf(project.id, tabName, win);
  mountIsland(viewer, <ProjectPage project={project} tabName={tabName} {...header} tabsScroll={tabsScroll} windowHeader={windowHeader} bodyKey={bodyKey} draw={draws} />, { sync: true });
  leaveOverviewBody();
  leaveWindowSessions();
  call.leaveWorkboardTab();
  followVisit();
  if (!win) paintFolderChipLabels(project, present(viewer.querySelector('.ws-chips'), 'folder chips'));
  maybe.bindRepoWebLinks?.(viewer.querySelector('.ws-chips'));

  fillBody(project, present(viewer.querySelector<HTMLElement>('#ws-body'), 'page body'), tabName, win);

  if (win) call.setupWindowPin(viewer.querySelector<HTMLElement>('#tool-window-pin'));
  refreshPage(project);
}

/** The notes after the Plan and Todos tabs: phases done of all, and the open todos. */
export function renderPlanMeta(project: ShellProject): void {
  const viewer = projectViewerEl();
  const planMeta = viewer?.querySelector('#ws-tab-plan-meta');
  const plan = call.parsePlan(call.fileContent(project, 'plan-tracker.md'));
  const archive = call.archivedCounts(project);
  const total = plan.phases.length + archive.phases;
  if (planMeta) planMeta.textContent = total ? `${plan.done + archive.phasesDone}/${total}` : '';
  const todosMeta = viewer?.querySelector('#ws-tab-todos-meta');
  const open = call.parseTodos(call.fileContent(project, 'todos.md')).filter((t) => !t.done).length;
  if (todosMeta) todosMeta.textContent = open ? String(open) : '';
}

/** The body the Overview's widgets are in, a React root of its own. */
let overviewBody: HTMLElement | null = null;

/** The page took that body away, for another tab or project: what listens and reads in it ends with it. */
function leaveOverviewBody(): void {
  if (!overviewBody || overviewBody.isConnected) return;
  unmountIsland(overviewBody);
  overviewBody = null;
  closeUnchanged();
}

/** The Overview keeps itself up to date (OverviewGrid): it stays as it is when the page is drawn again around it. */
export function renderOverviewBody(project: ShellProject, body: HTMLElement): void {
  overviewBody = body;
  mountIsland(body, <OverviewGrid project={project} />, { sync: true });
}
