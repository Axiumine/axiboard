// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The header of the project's page in the main window (legacy renderOverview's template): the
// project's mark, name, status and actions, its folder chips, and the tab bar. The clicks go to
// the page functions as they are when the user clicks (showProjectTab, openProjectTabWindow, the
// menus and dialogs of the other modules).
import { useEffect, useSyncExternalStore } from 'react';
import type { MouseEvent, ReactElement, ReactNode } from 'react';
import { Icon } from '../../ui/Icon';
import { OneRow } from '../../ui/OneRow';
import { ICONS, PICONS } from '../../ui/icons';
import { ScrollingTabs } from '../../ui/ScrollingTabs';
import { ActivityTabEntry } from '../activity/ActivityTabEntry';
import { FactoryTabLabel } from '../factory/FactoryTabLabel';
import { QueueTabLabel } from '../merge-queue/QueueTabLabel';
import { afterOverview } from '../overview/edit/leave';
import { call } from './shell-page';
import { FolderChip } from './folder-git';
import { HeaderStatusDot } from './HeaderStatusDot';
import { htmlElements } from './html-elements';
import { PROJECT_WINDOW_TAB_LABELS } from './project-window';
import { own } from './shell-calls';
import { refreshVcs, subscribeVcs, tabWithRepo, vcsKey, vcsOf } from './vcs-presence';
import type { ShellProject, ShellSession } from './shell-state';

export interface ProjectHeaderProps {
  project: ShellProject;
  /** The tab on screen. */
  tabName: string;
  /** The session the Sessions tab brings back, when there is one. */
  tabSession: ShellSession | null;
  showSessionTab: boolean;
  /** Tasks running in the project. */
  running: number;
  /** The state of the project's sessions as a dot, or ''. */
  state: string;
  /** Where the tab bar was scrolled to before the page was drawn again. */
  tabsScroll: number;
  /** The page's draw: the tab bar starts from `tabsScroll` and shows the open tab again at each. */
  draw?: number;
}

/** A tab with the button beside it that opens the tab in a window of its own. */
export function TabGroup({ tab, onWindow, children }: Readonly<{ tab: string; onWindow?: () => void; children: ReactNode }>): ReactElement {
  const label = PROJECT_WINDOW_TAB_LABELS[tab];
  return (
    <span className="ws-tab-group">
      {children}
      <button type="button" className="ws-tab-window" data-window-tab={tab} title={`Open ${label} in a window of its own`} aria-label={`Open ${label} in a window of its own`} onClick={onWindow}>
        <Icon svg={ICONS.popOut(12)} />
      </button>
    </span>
  );
}

/** The Sessions tab: the project's open sessions, with the one in focus when there is one. */
function SessionTab({ project, tabName, tabSession }: Readonly<Pick<ProjectHeaderProps, 'project' | 'tabName' | 'tabSession'>>): ReactElement {
  return (
    <button
      type="button"
      className={`ws-tab ws-tab--session${tabName === 'session' ? ' active' : ''}`}
      data-tab="session"
      title={tabSession ? `The project's sessions, with ${call.sessionTitle(tabSession)} in focus` : "The project's open sessions"}
      onClick={() => {
        afterOverview(() => own.showProjectTab(project, 'session'));
      }}
    >
      Sessions{htmlElements(call.stateDot(call.sessionTabState(project), 'ws-tab-dot'))}
    </button>
  );
}

type TabButton = (name: string, className: string, title: string | undefined, children: ReactNode) => ReactElement;

/** The Git and Mercurial tabs: each one only for a project that has a repository of its kind. */
function VcsTabs({ tab, project }: Readonly<{ tab: TabButton; project: ShellProject }>): ReactElement {
  useSyncExternalStore(subscribeVcs, () => vcsKey(project.id));
  // The tab on screen may be of a repository the project turns out not to have: the page is drawn again.
  useEffect(() => {
    void refreshVcs(project).then(() => {
      const tab = call.projectTab(project);
      if (tabWithRepo(project.id, tab) !== tab) own.renderOverview();
    });
  });
  const { git, hg } = vcsOf(project.id);
  return (
    <>
      {git ? tab('git', 'ws-tab', 'Working changes, the commit graph with its actions (branch, merge, rebase, stash and more), the worktrees, and for a repository on GitHub its pull requests, issues and Actions, for one on GitLab its merge requests, issues and pipelines', 'Git') : null}
      {hg ? tab('hg', 'ws-tab', 'The Mercurial repositories: working changes and the commit graph with its actions (bookmark, merge, rebase, shelve and more)', 'Mercurial') : null}
    </>
  );
}

/** One line: the mark, the name with its status and folders, and the actions. */
function TitleRow({ project, running, state }: Readonly<Pick<ProjectHeaderProps, 'project' | 'running' | 'state'>>): ReactElement {
  return (
    <div className="ws-title-row">
      {htmlElements(call.markHtml(project, 28, 'proj-mark--lg'))}
      <div className="ws-title-text">
        <div className="ws-title-line">
          <span className="ws-title" title={project.name}>
            {project.name}
          </span>
          {htmlElements(call.projectStatusChip(project))}
          <span className="ws-title-status">
            <HeaderStatusDot project={project} state={state} />
          </span>
          <OneRow key={project.id} name={`folders:${project.id}`} className="ws-chips" itemClassName="ws-chip">
            <button type="button" className="ws-chip ws-chip--add" id="ws-add-folder" onClick={() => call.attachFolderAsk(project)}>
              <Icon svg={PICONS.plus(10)} />
              <span>folder</span>
            </button>
            {(project.folders || []).map((f) => (
              <FolderChip key={f.path} project={project} folder={f} />
            ))}
          </OneRow>
          <HeaderActions project={project} running={running} />
        </div>
      </div>
    </div>
  );
}

/** The tabs before Plan: the Overview, the sessions while there are some, and the Workboard. */
function LeadTabs({ tab, project, tabName, tabSession, showSessionTab }: Readonly<{ tab: TabButton } & Pick<ProjectHeaderProps, 'project' | 'tabName' | 'tabSession' | 'showSessionTab'>>): ReactElement {
  return (
    <>
      {tab('overview', 'ws-tab', undefined, 'Overview')}
      {showSessionTab ? <SessionTab project={project} tabName={tabName} tabSession={tabSession} /> : null}
      {tab('workboard', 'ws-tab', 'The canvas of the project: notes, shapes, drawings and documents laid out on boards', 'Workboard')}
    </>
  );
}

/** The tabs after Plan and Todos: the folder's files, Git and Mercurial, the software factory, the activity of the agents, the code graph, the preload, the merge queue and the settings. */
function TailTabs({ tab, project }: Readonly<{ tab: TabButton; project: ShellProject }>): ReactElement {
  const projectId = project.id;
  return (
    <>
      {tab('files', 'ws-tab', 'The project folder: the brief and anything else the project keeps', 'Files')}
      <VcsTabs tab={tab} project={project} />
      {tab('queue', 'ws-tab', 'The merge queue: the commits sessions sent, their checks and what landed', <QueueTabLabel projectId={projectId} />)}
      {tab('factory', 'ws-tab', 'Plan items, todos and issues taken from intake to a pull request, alone and within the level you choose', <FactoryTabLabel projectId={projectId} />)}
      <ActivityTabEntry projectId={projectId} tab={tab} />
      {tab('knowledge', 'ws-tab', 'The attached folders as code graphs (codebase-memory-mcp): architecture, search, call traces, the impact of a change, Cypher queries and more', 'Node Knowledge')}
      {tab('env', 'ws-tab', 'The local.sh of the project folder and of each attached folder, which a session sources before it starts', 'Preload')}
      {tab('settings', 'ws-tab', undefined, 'Settings')}
    </>
  );
}

/** The buttons at the right of the title: the note, the tasks, the schedules, a new session and the menu. */
function HeaderActions({ project, running }: Readonly<Pick<ProjectHeaderProps, 'project' | 'running'>>): ReactElement {
  return (
    <div className="ws-actions">
      <button type="button" className="ws-btn" id="ws-note" title="The project's notes (note.md), in a panel over the app" onClick={() => call.openProjectNote(project)}>
        <Icon svg={PICONS.note(12)} />
        <span>Note</span>
        <span className="ws-note-dot" role="img" aria-label="The note has text" hidden={!project.hasNote}></span>
      </button>
      <button type="button" className="ws-btn project-task-btn" id="ws-tasks" data-project-id={project.id} data-project-path={project.root} data-project-paths={call.taskPseudoProject(project).projectPaths.join('\n')} onClick={(e) => call.showTaskPopover(call.taskPseudoProject(project), e.currentTarget)}>
        <Icon svg={PICONS.play(12)} />
        <span>Tasks</span>
        <span className="project-task-count ws-badge" style={running ? undefined : { display: 'none' }}>
          {running || ''}
        </span>
      </button>
      {htmlElements(call.scheduleButtonHtml(project, 'ws-schedules'), { onClick: (e: MouseEvent<HTMLElement>) => call.showProjectScheduleMenu(project, e.currentTarget) })}
      <button type="button" className="ws-btn ws-btn--primary" id="ws-new" onClick={(e) => call.showNewSessionMenu(project, null, e.currentTarget)}>
        <Icon svg={PICONS.plus(12)} />
        <span>New session</span>
        <Icon svg={PICONS.chevronDown(11)} />
      </button>
      <button type="button" className="ws-btn ws-btn--icon" id="ws-more" title="More" onClick={(e) => call.showContextMenu(call.projectMenuItems(project, { fromPage: true }), { anchor: e.currentTarget })}>
        <Icon svg={PICONS.dots(14)} />
      </button>
    </div>
  );
}

export function ProjectHeader({ project, tabName, tabSession, showSessionTab, running, state, tabsScroll, draw = 0 }: Readonly<ProjectHeaderProps>): ReactElement {
  /** A tab button and the one that opens it in a window. */
  const tab = (name: string, className: string, title: string | undefined, children: ReactNode): ReactElement => (
    <TabGroup
      tab={name}
      onWindow={() => {
        void own.openProjectTabWindow(project, name);
      }}
    >
      <button
        type="button"
        className={className + (tabName === name ? ' active' : '')}
        data-tab={name}
        title={title}
        onClick={() => {
          afterOverview(() => own.showProjectTab(project, name), { projectId: project.id, tab: name });
        }}
      >
        {children}
      </button>
    </TabGroup>
  );

  return (
    <div className="ws-header">
      <TitleRow project={project} running={running} state={state} />
      <ScrollingTabs className="ws-tabs" activeSelector=".ws-tab.active" scrollLeft={tabsScroll} revealKey={draw}>
        <LeadTabs tab={tab} project={project} tabName={tabName} tabSession={tabSession} showSessionTab={showSessionTab} />
        {tab(
          'plan',
          'ws-tab',
          'The phases of the plan, with the sessions that worked on them',
          <>
            Plan <span className="ws-tab-meta" id="ws-tab-plan-meta"></span>
          </>,
        )}
        {tab(
          'todos',
          'ws-tab',
          'The todos, with the sessions that worked on them',
          <>
            Todos <span className="ws-tab-meta" id="ws-tab-todos-meta"></span>
          </>,
        )}
        <TailTabs tab={tab} project={project} />
      </ScrollingTabs>
    </div>
  );
}
