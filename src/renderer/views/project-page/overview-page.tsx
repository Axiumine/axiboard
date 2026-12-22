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
import { mountIsland } from '../../app/mount';
import { ProjectHeader } from './ProjectHeader';
import { ProjectWindowHeader, windowHeaderModel } from './ProjectWindowHeader';
import type { WindowHeaderModel } from './ProjectWindowHeader';
import { OverviewBody } from './OverviewBody';
import { TrackCards } from './TrackCard';
import { paintFolderChipLabels, loadProjectGit } from './folder-git';
import { projectWindow } from './project-window';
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

function ProjectPage({ project, tabName, tabSession, showSessionTab, running, state, tabsScroll, windowHeader, bodyKey, draw }: PageProps): ReactElement {
  return (
    <>
      {windowHeader
        ? <ProjectWindowHeader model={windowHeader} draw={draw} />
        : <ProjectHeader project={project} tabName={tabName} tabSession={tabSession} showSessionTab={showSessionTab} running={running} state={state} tabsScroll={tabsScroll} draw={draw} />}
      <div key={bodyKey} className="ws-body" id="ws-body"></div>
    </>
  );
}

/** The page's draws: the key of a body that is new at each draw. */
let draws = 0;
/** The tabs whose body is drawn in place by this package (their trees reconcile). */
const IN_PLACE_TABS = new Set(['overview', 'settings']);

export function renderOverview(): void {
  const project = call.selectedProject();
  const viewer = projectViewerEl();
  if (!project || !viewer) return;
  call.hideSessionHoverPreview();
  // The Session tab is the terminal under this header; outside the working
  // layout there is nothing to put under it.
  if (call.projectTab(project) === 'session' && !ui().working) call.setProjectTab(project, 'overview');
  const tabName = call.projectTab(project);
  const tabSession = call.projectTabSession(project);
  const showSessionTab = tabName === 'session' || !!tabSession
    || !!maybe.projectHasOpenSessions?.(project);
  const running = call.runningTasksFor(project);
  const sessions = call.projectSessionsAll(project);
  const state = call.groupState(sessions);

  const win = projectWindow();
  const windowHeader = win ? windowHeaderModel(project, tabName) : null;
  // The tab bar keeps where it was scrolled to when the page is drawn again.
  const tabsScroll = viewer.querySelector('.ws-tabs')?.scrollLeft || 0;
  draws += 1;
  const inPlace = !(win && win.tab === 'note') && (IN_PLACE_TABS.has(tabName) || pageState.planTabs().has(tabName));
  const bodyKey = inPlace ? `tab:${project.id}:${tabName}` : `draw:${draws}`;
  mountIsland(viewer, <ProjectPage project={project} tabName={tabName} tabSession={tabSession} showSessionTab={showSessionTab} running={running} state={state} tabsScroll={tabsScroll} windowHeader={windowHeader} bodyKey={bodyKey} draw={draws} />, { sync: true });
  if (!win) paintFolderChipLabels(project, present(viewer.querySelector('.ws-chips'), 'folder chips'));
  maybe.bindRepoWebLinks?.(viewer.querySelector('.ws-chips'));

  const body = present(viewer.querySelector<HTMLElement>('#ws-body'), 'page body');
  // The Session tab's content is the terminal area, laid out under the header by CSS.
  if (win && win.tab === 'note') call.renderNoteWindow(project, body);
  else if (tabName === 'session') body.replaceChildren();
  else if (tabName === 'settings') call.renderSettings(project, body);
  else if (tabName === 'files') call.renderFilesTab(project, body);
  else if (pageState.planTabs().has(tabName)) call.renderPlanTab(project, body, tabName);
  else if (tabName === 'git' && win && win.compare) own.renderGitCompareWindow(project, body);
  else if (tabName === 'git' && win && win.file) own.renderGitFileWindow(project, body);
  else if (tabName === 'git' && win && win.changes) own.renderGitChangesWindow(project, body);
  else if (tabName === 'git') call.renderProjectGitWorkspace(project, body);
  else if (tabName === 'factory') call.renderFactoryTab(project, body);
  else if (tabName === 'activity') call.renderActivityTab(project, body, () => own.showProjectTab(project, 'overview'));
  else if (tabName === 'knowledge') call.renderKnowledgeTab(project, body);
  else if (tabName === 'env') call.renderEnvTab(project, body);
  else own.renderOverviewBody(project, body);

  if (win) call.setupWindowPin(viewer.querySelector<HTMLElement>('#tool-window-pin'));
  call.loadProjectFiles(project).then(() => { if (call.selectedProject()?.id === project.id) own.renderPlanMeta(project); });
  loadProjectGit(project).then(changed => { if (changed && call.selectedProject()?.id === project.id) own.applyGitStatus(project); });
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
  const open = call.parseTodos(call.fileContent(project, 'todos.md')).filter(t => !t.done).length;
  if (todosMeta) todosMeta.textContent = open ? String(open) : '';
}

export function renderOverviewBody(project: ShellProject, body: HTMLElement): void {
  const tracks = project.tracks || [];
  const hint = !tracks.length && !project.sessions.length;
  // The cards: General, then the live tracks and the finished ones below (TrackCards).
  mountIsland(body, <OverviewBody hint={hint} cards={<TrackCards project={project} />} onNewTrack={() => { void call.promptNewTrack(project); }} />, { sync: true });
  call.renderSideCards(project, present(body.querySelector<HTMLElement>('#ws-side'), 'side cards'));
  call.loadProjectFiles(project).then(() => {
    if (call.selectedProject()?.id !== project.id || call.projectTab(project) !== 'overview') return;
    if (own.editingInPage()) return;
    const side = present(projectViewerEl(), 'project page').querySelector<HTMLElement>('#ws-side');
    if (side) call.renderSideCards(project, side);
  });
}
