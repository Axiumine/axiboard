// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The Sessions tab's list as one live React tree (legacy sidebar.js built a detached element tree and
// morphed it into #sidebar-content): folders with their worktrees, or the flat list; each with its
// rows, slug groups and "+ N older" list. Collapsed headers, open older lists and a row with a rename
// input are state of the tree (`SidebarUi`), keyed by the ids the old DOM-patching render matched them by.
import { Fragment, useSyncExternalStore } from 'react';
import type { MouseEvent as ReactMouseEvent, ReactElement, ReactNode } from 'react';
import { ICONS } from '../../../ui/icons';
import { HtmlElement, htmlNodes } from '../../projects/html-nodes';
import type { SidebarSession } from '../types';
import { archiveFolderSessions, archiveGroupSessions, archiveOlderSessions, hideWorktree } from './actions';
import { env } from './env';
import { useEnforcedClass } from './enforce';
import { LATER_HEADER } from './later';
import type { ShownModel } from './later';
import type { AgentData } from './model-types';
import type { FolderData, ItemData, SessionsListData, SlugGroupData, WorktreeData } from './model';
import { SessionAgentMark, useAgentNow } from '../../agent-profiles/session-agent';
import { SessionRow } from './SessionRow';
import type { SidebarUi } from './ui-state';
import { present } from '../../../../common/present';
import { elementOf } from '../../../ui/event-target';
import { htmlElement } from '../../../ui/html-element';

const BRANCH_ICON = (size: number) =>
  `<svg width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M13 8c0-2.76-2.46-5-5.5-5S2 5.24 2 8h2l1-1 1 1h4"/><path d="M13 7.14A5.82 5.82 0 0 1 16.5 6c3.04 0 5.5 2.24 5.5 5h-3l-1-1-1 1h-3"/><path d="M5.89 9.71c-2.15 2.15-2.3 5.47-.35 7.43l4.24-4.25.7-.7.71-.71 2.12-2.12c-1.95-1.96-5.27-1.8-7.42.35"/><path d="M11 15.5c.5 2.5-.17 4.5-1 6.5h4c2-5.5-.5-12-1-14"/></svg>`;
const PLUS_ICON = (size: number) => `<svg width="${size}" height="${size}" viewBox="0 0 12 12" fill="none" stroke="currentColor" stroke-width="1.5"><line x1="6" y1="2" x2="6" y2="10"/><line x1="2" y1="6" x2="10" y2="6"/></svg>`;
const HIDE_ICON = '<svg width="10" height="10" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/></svg>';

interface TreeContext {
  ui: SidebarUi;
  /** sessionMap's record of each row's session, as it was when the list was drawn. */
  bound: Map<string, SidebarSession | undefined>;
  /** The number of the render that made the model. */
  generation: number;
}

/** A button of a header: `fn` gets the button, and the header's own toggle does not hear the click. */
const stop = (fn: (anchor: Element) => void) => (e: ReactMouseEvent<HTMLElement>) => {
  e.stopPropagation();
  fn(e.currentTarget);
};

/** The click lands inside a control of a header: the header's own toggle leaves it alone. */
const inside = (e: ReactMouseEvent, selectors: string[]): boolean => {
  const target = present(elementOf(e.target), 'target of the click');
  return selectors.some((selector) => !!target.closest(selector));
};

function ItemView({ item, ctx }: Readonly<{ item: ItemData; ctx: TreeContext }>): ReactElement {
  if (item.kind === 'session') return <SessionRow row={item} bound={ctx.bound.get(item.sessionId)} ui={ctx.ui} generation={ctx.generation} />;
  return <SlugGroup group={item} ctx={ctx} />;
}

/** An item of a list, under the heading of its group when it is the first of it. */
function HeadedItem({ item, list, ctx }: Readonly<{ item: ItemData; list: SessionsListData; ctx: TreeContext }>): ReactElement {
  const heading = list.headings?.[item.id];
  return (
    <>
      {heading ? (
        <div className="pane-sec sessions-heading">
          <span className="pane-sec-title">{heading.title}</span>
          <span className="pane-sec-count">{heading.count}</span>
        </div>
      ) : null}
      <ItemView item={item} ctx={ctx} />
    </>
  );
}

/** A slug group's name, count and time; a click opens or folds the group. */
function SlugHeader({ group, ui }: Readonly<{ group: SlugGroupData; ui: SidebarUi }>): ReactElement {
  return (
    <div
      className="slug-group-header"
      onClick={(e) => {
        if (inside(e, ['.slug-group-archive-btn'])) return;
        // The group's class as it is now decides, as classList.toggle did.
        const groupEl = present(e.currentTarget.parentElement, 'group of the header');
        ui.setCollapsed(group.id, !groupEl.classList.contains('collapsed'), true);
        env.saveExpandedSlugs();
      }}
    >
      <div className="slug-group-row">
        <span className="slug-group-expand">
          <span className="arrow">▶</span>
        </span>
        <div className="slug-group-info">
          <div className="slug-group-name">{group.name}</div>
          <div className="slug-group-meta">
            <span className={'slug-group-dot' + (group.hasRunning ? ' running' : '')} />
            <span className="slug-group-count">{group.countText}</span>
            {' ' + group.timeText}
            {group.folder ? (
              <span className="slug-group-folder" title={group.folder}>
                {group.folder}
              </span>
            ) : null}
          </div>
        </div>
        <button
          className="slug-group-archive-btn"
          title="Archive all sessions in group"
          onClick={(e) => {
            e.stopPropagation();
            void archiveGroupSessions(group.ordered.map((row) => row.sessionId));
          }}
        >
          {htmlNodes(ICONS.archive(14))}
        </button>
      </div>
    </div>
  );
}

function SlugGroup({ group, ctx }: Readonly<{ group: SlugGroupData; ctx: TreeContext }>): ReactElement {
  const { ui } = ctx;
  const collapsed = ui.isCollapsed(group.id);
  const className = 'slug-group' + (collapsed ? ' collapsed' : '') + (group.hasPromoted ? ' has-promoted' : '');
  const ref = useEnforcedClass<HTMLDivElement>(className);
  const rows = (list: SlugGroupData['all']): ReactNode => list.map((row) => <SessionRow key={row.id} row={row} bound={ctx.bound.get(row.sessionId)} ui={ui} generation={ctx.generation} />);
  return (
    <div className={className} id={group.id} ref={ref}>
      <SlugHeader group={group} ui={ui} />
      <div className="slug-group-sessions">
        {group.hasPromoted ? (
          <>
            {rows(group.promoted)}
            {group.rest.length > 0 ? (
              <>
                <div
                  className="slug-group-more"
                  id={'sgm-' + group.id}
                  onClick={() => {
                    ui.setCollapsed(group.id, false, true);
                    env.saveExpandedSlugs();
                  }}
                >{`+ ${group.rest.length} more`}</div>
                <div className="slug-group-older" id={'sgo-' + group.id}>
                  {rows(group.rest)}
                </div>
              </>
            ) : null}
          </>
        ) : (
          rows(group.all)
        )}
      </div>
    </div>
  );
}

/** A folder's, a worktree's or the flat list's rows, with their "+ N older" toggle and list. */
/** The classes of a list of rows: a worktree's, the flat list of every folder's, or a folder's own. */
function listClass(kind: SessionsListData['kind']): string {
  if (kind === 'worktree') return 'worktree-sessions';
  return kind === 'flat' ? 'project-sessions flat-sessions' : 'project-sessions';
}

function SessionsList({ list, ctx, children }: Readonly<{ list: SessionsListData; ctx: TreeContext; children?: ReactNode }>): ReactElement {
  const { ui } = ctx;
  const open = ui.isOlderOpen('older-' + list.folderKey);
  return (
    <div className={listClass(list.kind)} id={list.id}>
      {list.visible.map((item) => (
        <HeadedItem key={item.id} item={item} list={list} ctx={ctx} />
      ))}
      {list.older.length > 0 ? (
        <>
          <div
            className={'sessions-more-toggle' + (open ? ' expanded' : '')}
            id={'older-' + list.folderKey}
            onClick={(e) => {
              if (inside(e, ['.sessions-older-archive-btn'])) return;
              // The list's display as it is now decides, as the handler read it.
              const olderEl = present(htmlElement(e.currentTarget.nextElementSibling), 'list of older sessions');
              const showing = olderEl.style.display !== 'none';
              ui.setOlderOpen('older-' + list.folderKey, !showing);
            }}
          >
            <span className="sessions-more-label">{open ? '- hide older' : `+ ${list.olderCount} older`}</span>
            <button
              className="sessions-older-archive-btn"
              title="Archive all older sessions"
              aria-label="Archive all older sessions"
              onClick={(e) => {
                e.stopPropagation();
                void archiveOlderSessions(list.olderRows.map((row) => row.sessionId));
              }}
            >
              {htmlNodes(ICONS.archive(14))}
            </button>
          </div>
          <div className="sessions-older" id={'older-list-' + list.folderKey} style={open ? undefined : { display: 'none' }}>
            {list.older.map((item) => (
              <HeadedItem key={item.id} item={item} list={list} ctx={ctx} />
            ))}
          </div>
        </>
      ) : null}
      {children}
    </div>
  );
}

function WorktreeGroup({ wt, ctx }: Readonly<{ wt: WorktreeData; ctx: TreeContext }>): ReactElement {
  const { ui } = ctx;
  const key = 'ph-' + wt.id;
  const className = 'worktree-header' + (ui.isCollapsed(key) ? ' collapsed' : '');
  const ref = useEnforcedClass<HTMLDivElement>(className);
  return (
    <div className="worktree-group" id={wt.id}>
      <div
        className={className}
        id={key}
        ref={ref}
        onClick={(e) => {
          if (inside(e, ['.worktree-new-btn', '.worktree-hide-btn', '.project-task-btn'])) return;
          ui.setCollapsed(key, !e.currentTarget.classList.contains('collapsed'), true);
        }}
      >
        <span className="worktree-branch-icon">{htmlNodes(BRANCH_ICON(16))}</span> <span className="worktree-name">{wt.name}</span>
        <button
          className="worktree-hide-btn"
          title="Hide worktree"
          onClick={(e) => {
            e.stopPropagation();
            void hideWorktree(wt.project.projectPath);
          }}
        >
          {htmlNodes(HIDE_ICON)}
        </button>
        {wt.taskButtonHtml ? <HtmlElement html={wt.taskButtonHtml} onClick={stop((anchor) => env.showTaskPopover(wt.project, anchor))} /> : null}
        <button className="project-new-btn worktree-new-btn" title="New session in worktree" onClick={stop((anchor) => env.showNewSessionPopover(wt.project, anchor))}>
          {htmlNodes(PLUS_ICON(10))}
        </button>
      </div>
      <SessionsList list={wt.list} ctx={ctx} />
    </div>
  );
}

/** The buttons that end a folder's header: its settings, archiving its sessions and a new one. */
function FolderButtons({ project }: Readonly<{ project: FolderData['project'] }>): ReactElement {
  return (
    <>
      <button
        className="project-settings-btn"
        title="Folder settings"
        onClick={(e) => {
          e.stopPropagation();
          env.openSettingsViewer('project', project.projectPath);
        }}
      >
        {htmlNodes(ICONS.gear(16))}
      </button>
      <button
        className="project-archive-btn"
        title="Archive all sessions"
        onClick={(e) => {
          e.stopPropagation();
          void archiveFolderSessions(project.projectPath, project.sessions);
        }}
      >
        {htmlNodes(ICONS.archive(18))}
      </button>
      <button className="project-new-btn" title="New session" onClick={stop((anchor) => env.showNewSessionPopover(project, anchor))}>
        {htmlNodes(PLUS_ICON(12))}
      </button>
    </>
  );
}

function FolderGroup({ folder, ctx }: Readonly<{ folder: FolderData; ctx: TreeContext }>): ReactElement {
  const { ui } = ctx;
  const { project } = folder;
  const key = 'ph-' + folder.id;
  const className = 'project-header' + (folder.inProject ? ' project-header--in-project' : '') + (ui.isCollapsed(key) ? ' collapsed' : '');
  const ref = useEnforcedClass<HTMLDivElement>(className);
  return (
    <div className="project-group" id={folder.id}>
      <div
        className={className}
        id={key}
        title={folder.title}
        ref={ref}
        onClick={(e) => {
          if (inside(e, ['.project-new-btn', '.project-archive-btn', '.project-settings-btn', '.project-schedule-btn', '.project-task-btn'])) return;
          ui.setCollapsed(key, !e.currentTarget.classList.contains('collapsed'), true);
        }}
      >
        <span className="arrow">▼</span>{' '}
        {folder.branchMark ? (
          <>
            <span className="worktree-branch-icon project-worktree-icon">{htmlNodes(BRANCH_ICON(14))}</span>{' '}
          </>
        ) : null}
        <span className="project-name">{folder.shortName}</span>
        {folder.taskButtonHtml ? <HtmlElement html={folder.taskButtonHtml} onClick={stop((anchor) => env.showTaskPopover(project, anchor))} /> : null}
        <HtmlElement html={folder.scheduleButtonHtml} onClick={stop((anchor) => env.showFolderScheduleMenu(project.projectPath, anchor))} />
        <FolderButtons project={project} />
      </div>
      <SessionsList list={folder.list} ctx={ctx}>
        {folder.worktrees.map((wt) => (
          <WorktreeGroup key={wt.id} wt={wt} ctx={ctx} />
        ))}
      </SessionsList>
    </div>
  );
}

/** The sessions set aside until later, under a heading that folds as a folder's does. */
function LaterGroup({ list, ctx }: Readonly<{ list: SessionsListData; ctx: TreeContext }>): ReactElement {
  const { ui } = ctx;
  const className = 'project-header later-header' + (ui.isCollapsed(LATER_HEADER) ? ' collapsed' : '');
  const ref = useEnforcedClass<HTMLDivElement>(className);
  return (
    <div className="project-group later-group">
      <div
        className={className}
        id={LATER_HEADER}
        title="Set aside until later"
        ref={ref}
        onClick={(e) => {
          ui.setCollapsed(LATER_HEADER, !e.currentTarget.classList.contains('collapsed'), true);
        }}
      >
        <span className="arrow">▼</span> <span className="project-name">Later</span>
      </div>
      <SessionsList list={list} ctx={ctx} />
    </div>
  );
}

/** An agent and the sessions it is at work in, under a heading that folds as a folder's does: its look, its name, what it is for. */
function AgentGroup({ agent, ctx }: Readonly<{ agent: AgentData; ctx: TreeContext }>): ReactElement {
  const { ui } = ctx;
  const key = 'ph-' + agent.id;
  const className = 'project-header agent-header' + (ui.isCollapsed(key) ? ' collapsed' : '');
  const ref = useEnforcedClass<HTMLDivElement>(className);
  const now = useAgentNow(agent.agentId, agent.name);
  const count = agent.list.visible.length + agent.list.older.length;
  return (
    <div className="project-group agent-group" id={agent.id}>
      <div
        className={className}
        id={key}
        title={now.title}
        ref={ref}
        onClick={(e) => {
          ui.setCollapsed(key, !e.currentTarget.classList.contains('collapsed'), true);
        }}
      >
        <span className="arrow">▼</span>
        {agent.agentId === null ? <span className="agent-none">{htmlNodes(ICONS.terminal(14))}</span> : <SessionAgentMark session={{ agentId: agent.agentId, agentName: agent.name }} size={26} />}
        <span className="agent-names">
          <span className="project-name">{now.name}</span>
          {now.role ? <span className="agent-role">{now.role}</span> : null}
        </span>
        <span className="agent-state" />
        <span className="agent-count">{count}</span>
      </div>
      <SessionsList list={agent.list} ctx={ctx} />
    </div>
  );
}

export interface SessionsTreeProps {
  model: ShownModel;
  ui: SidebarUi;
  bound: Map<string, SidebarSession | undefined>;
  generation: number;
}

/** The root: what #sidebar-content holds. */
export function SessionsTree({ model, ui, bound, generation }: Readonly<SessionsTreeProps>): ReactElement {
  // A change of the tree's own state (a collapse, a rename) draws it again with the same model.
  useSyncExternalStore(ui.subscribe, ui.getVersion);
  const ctx: TreeContext = { ui, bound, generation };
  return (
    <>
      {(model.folders || []).map((folder) => (
        <Fragment key={folder.id}>
          <FolderGroup folder={folder} ctx={ctx} />
        </Fragment>
      ))}
      {(model.agents ?? []).map((agent) => (
        <AgentGroup key={agent.id} agent={agent} ctx={ctx} />
      ))}
      {model.flat ? <SessionsList list={model.flat} ctx={ctx} /> : null}
      {model.later ? <LaterGroup list={model.later} ctx={ctx} /> : null}
    </>
  );
}
