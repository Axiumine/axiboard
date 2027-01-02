// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The menus of the sidebar (legacy projects-view.js, "Menus"): the item specs of the new session
// menu, a project, a track and a session, the Move to... section, Stop all, the rows that open a
// project tab, fork, and Attach folder with its repository question. They return item lists for
// showContextMenu (src/renderer/ui/context-menu.ts); each click does what the legacy row did.
import { agentMenuRows, continueItem, menuAgents, needsDefaults, readDefaults } from '../agent-profiles/agent-menu';
import { openCatalog } from '../agent-profiles/catalog-actions';
import { learnMenuItems } from '../agent-profiles/learn-menu';
import { CATALOG_WORDS } from '../../../../shared/src/agents-catalog-list';
import { otherClis } from '../../state/other-clis';
import { hasSessionChanges } from '../../state/session-changes';
import { ICONS, PICONS, workboardIcon } from '../../ui/icons';
import { maybe } from '../../../common/maybe';
import { START_ONLY } from '../../../common/other-clis';
import { present } from '../../../common/present';
import { showSessionChanges } from '../session-changes/SessionChangesDialog';
import type { MenuEntry, MenuItem } from '../../ui/menu-model';
import { LAUNCH_CLIS, cliCanFork, cliIconClass, harnessIcon, harnessLabel, menuClis } from '../../ui/utils';
import { askRepoMode } from './menus-ask';
import { E, standIn } from './list-env';
import { withReveal } from '../sidebar/reveal';
import { accountLabel, claudeAccounts, severalAccounts } from '../../state/claude-accounts';
import { openNewAccountDialog, openProjectAccountPicker } from '../claude-account/ClaudeDirPicker';
import { modesOf } from '../dialogs/last-permissions';
import { toggleProjectStar } from './list-rows';
import { selectProject } from './drawers-render';
import { STOP_ICON } from './session-row';
import { terminalFolders } from './terminal-folders';
import { vcsMenuItems } from './vcs-menu';
import type { LaunchTarget, PProject, PSession, PTrack } from './types';
import { alertOnTarget, confirmOnTarget } from '../../ui/overlay-target';
import { laterMenuItems } from '../sidebar/later-menu';
import { pullRequestMenuItems } from '../sidebar/pull-request-menu';
import { stopProjectSessions } from '../sessions-tab/sessions-tab';

/**
 * Every folder a terminal can open in from a project launch menu. Keep the
 * current project/track cwd first so the first Terminal row preserves the old
 * single-row behavior, then offer the project folder and every attached
 * folder. A track cwd may point inside one of those roots, so include it even
 * when it is not itself an attached-folder row.
 */
export function terminalLaunchItems(project: PProject, target: LaunchTarget): MenuItem[] {
  return terminalFolders(project, target.projectPath).map(({ path: projectPath, hint }) => ({
    label: 'Terminal',
    icon: ICONS.terminal(14),
    hint,
    onClick: () => E.launchTerminalSession({ ...target, projectPath }),
  }));
}

/** The CLIs the user added, which Axiboard only starts, in the folder of the launch. */
const otherCliItems = (target: LaunchTarget): MenuItem[] => otherClis.get().map(({ id, name }) => ({ label: name, icon: ICONS.terminal(14), hint: START_ONLY, onClick: () => E.launchTerminalSession({ ...target, otherCli: { id, name } }) }));

/**
 * A session with one Claude account or another, when the computer has more:
 * first the project's own, then one row for each of the others, as a command
 * with its CLAUDE_CONFIG_DIR in front would start it, and a new one.
 */
function claudeAccountItems(project: PProject, hintLater: () => Promise<string>, start: (claudeConfigDir?: string) => void): MenuItem[] {
  const icon = harnessIcon('claude', 14, cliIconClass('claude'));
  const own = project.claudeConfigDir || null;
  return [
    { label: harnessLabel('claude'), icon, hint: own ? accountLabel(own) : 'automatic', hintLater, onClick: () => start() },
    ...claudeAccounts
      .get()
      .filter((account) => account.id !== own)
      .map((account) => ({ label: harnessLabel('claude'), icon, hint: account.label, hintLater, onClick: () => start(account.id) })),
    { label: `${harnessLabel('claude')}, new account…`, icon, onClick: () => openNewAccountDialog(start) },
  ];
}

/** The agents a session can start with here, each through the dialog, then the way to the catalog; none, no rows. */
function agentItems(project: PProject, track: PTrack | null, target: LaunchTarget): MenuItem[] {
  if (needsDefaults(project.id)) void readDefaults(project.id);
  const agents = menuAgents(project.id, track?.id);
  if (!agents.length) return [];
  return [{ head: 'With an agent' }, ...agentMenuRows(agents, (agent) => E.showNewSessionDialog(target, agent.cli, { agentId: agent.id })), { label: CATALOG_WORDS.fromCatalog, icon: PICONS.search(13), onClick: openCatalog }, { sep: true }];
}

export function newSessionItems(project: PProject, track: PTrack | null): MenuItem[] {
  const target = E.launchTargetFor(project, track);
  const permissions = modesOf(target.projectPath);
  const start = async (cli: string, claudeConfigDir?: string): Promise<void> => {
    const o = await E.resolveDefaultSessionOptions(target);
    o.runtime = cli;
    if (claudeConfigDir) o.claudeConfigDir = claudeConfigDir;
    E.launchNewSession(target, o);
  };
  return [
    ...agentItems(project, track, target),
    ...menuClis().flatMap((cli) =>
      cli === 'claude' && severalAccounts()
        ? claudeAccountItems(
            project,
            () => permissions(cli),
            (claudeConfigDir) => {
              void start(cli, claudeConfigDir);
            },
          )
        : [{ label: harnessLabel(cli), icon: harnessIcon(cli, 14, cliIconClass(cli)), hintLater: () => permissions(cli), onClick: () => start(cli) }],
    ),
    ...otherCliItems(target),
    ...standIn('terminalLaunchItems', terminalLaunchItems)(project, target),
    { sep: true },
    ...menuClis().map((cli) => ({ label: `${harnessLabel(cli)}, configure…`, muted: true, onClick: () => E.showNewSessionDialog(target, cli) })),
  ];
}

export function showNewSessionMenu(project: PProject, track: PTrack | null, anchor: Element | null): void {
  const items: MenuItem[] = [...standIn('newSessionItems', newSessionItems)(project, track)];
  const tracks = (project.tracks || []).filter((t) => t.status !== 'done');
  if (tracks.length) {
    items.push({ sep: true }, { head: 'In a track' });
    for (const t of tracks) items.push({ label: t.name, icon: PICONS.list(13), submenu: standIn('newSessionItems', newSessionItems)(project, t) });
  }
  E.showContextMenu(items, { anchor });
}

/** The folder attached last, as it was picked (a worktree's is its repository), or null. */
export function lastAttachedFolder(project: PProject): string | null {
  const folder = project.folders?.at(-1);
  return folder?.sourcePath || folder?.path || null;
}

/**
 * One Attach, of one folder or several: a plain folder attaches as it is; for the repositories
 * among them one question asks how the project should work in them. Cancel attaches nothing.
 */
export async function attachFolderAsk(project: PProject): Promise<void> {
  const picked = await window.api.browseFolders(lastAttachedFolder(project));
  if (!picked?.length) return;
  const folders = await Promise.all(
    picked.map(async (path) => {
      let info: Awaited<ReturnType<typeof window.api.getFolderGitStatus>> = { git: false };
      try {
        info = await window.api.getFolderGitStatus(path);
      } catch {
        // Git cannot be asked: the folder attaches as it is.
      }
      return { path, info };
    }),
  );
  const repos = folders.filter((folder) => folder.info?.git);
  const [firstRepo] = repos;
  const repoMode = firstRepo
    ? await askRepoMode(
        repos.map((repo) => repo.path),
        firstRepo.info,
      )
    : 'in-place';
  if (!repoMode) return;
  // One after the other: each may ask for its branch, and they keep the order they were picked in.
  for (const folder of folders) await E.attachFolderFlow(project, folder.info?.git ? repoMode : 'in-place', folder.path);
}

/** "3 sessions", "1 task". */
const counted = (count: number, noun: string): string => `${count} ${noun}${count === 1 ? '' : 's'}`;

/**
 * "Stop all sessions" when some run, with today's question. "Stop all", tasks and
 * sessions together, only when a task runs too: it would say the same otherwise.
 */
export function stopAllMenuItems(project: PProject): MenuItem[] {
  const running = E.runningWorkInProject(project);
  if (!E.anyRunningWork(running)) return [];
  const sessions = running.sessions.length;
  const tasks = running.tasks.length;
  const items: MenuItem[] = [];
  if (sessions) items.push({ label: 'Stop all sessions', icon: STOP_ICON, hint: counted(sessions, 'session'), onClick: () => void stopProjectSessions(project) });
  if (!tasks && sessions) return items;
  const parts: string[] = [];
  if (sessions) parts.push(counted(sessions, 'session'));
  if (tasks) parts.push(counted(tasks, 'task'));
  if (running.busy?.length) parts.push(`${running.busy.length} working`);
  items.push({ label: 'Stop all', icon: STOP_ICON, hint: parts.join(', '), onClick: () => E.stopAllInProject(project) });
  return items;
}

/**
 * A row of the project menu that opens one of its tabs (Files, Git,
 * Settings) on the project's page, with the button at its right that opens
 * the tab in a window of its own instead, as beside the tab itself.
 */
export function projectTabMenuItem(project: PProject, tab: string, icon: string): MenuItem {
  const label = present(E.PROJECT_WINDOW_TAB_LABELS[tab], 'label of the project tab');
  return {
    label,
    icon,
    onClick: () => withReveal('selectProject', standIn('selectProject', selectProject))(project.id, { tab }),
    side: {
      icon: ICONS.popOut(12),
      title: `Open ${label} in a window of its own`,
      always: true,
      onClick: () => E.openProjectTabWindow(project, tab),
    },
  };
}

export function projectMenuItems(project: PProject, { fromPage = false }: { fromPage?: boolean } = {}): MenuItem[] {
  const isDone = project.status === 'done';
  const items: MenuEntry[] = [
    !fromPage && { label: 'Open overview', icon: PICONS.dashboard(14), onClick: () => withReveal('selectProject', standIn('selectProject', selectProject))(project.id, { tab: 'overview' }) },
    { label: 'New session', icon: PICONS.plus(14), submenu: standIn('newSessionItems', newSessionItems)(project, null) },
    { label: 'New track…', icon: PICONS.list(14), onClick: () => E.promptNewTrack(project) },
    { label: 'New squad…', icon: PICONS.tree(14), onClick: () => E.showSquadDialog(project) },
    { label: 'Note', icon: PICONS.note(14), onClick: () => E.openProjectNote(project) },
    { sep: true },
    { label: 'Rename…', icon: PICONS.pencil(14), onClick: () => E.renameProjectFlow(project) },
    { label: 'Attach folder…', icon: PICONS.folder(14), onClick: () => standIn('attachFolderAsk', attachFolderAsk)(project) },
    LAUNCH_CLIS.includes('claude') && {
      label: 'Claude account…',
      icon: harnessIcon('claude', 14, cliIconClass('claude')),
      hint: project.claudeConfigDir ? accountLabel(project.claudeConfigDir) : '',
      onClick: () => {
        void openProjectAccountPicker(project);
      },
    },
    { label: 'New scheduled task…', icon: PICONS.clock(14), onClick: () => E.showScheduleDialog({ projectId: project.id, trackId: null, project }) },
    standIn('projectTabMenuItem', projectTabMenuItem)(project, 'workboard', workboardIcon(14)),
    standIn('projectTabMenuItem', projectTabMenuItem)(project, 'files', PICONS.file(14)),
    ...vcsMenuItems(project, standIn('projectTabMenuItem', projectTabMenuItem)),
    standIn('projectTabMenuItem', projectTabMenuItem)(project, 'settings', ICONS.gear(14)),
    { label: 'Open project folder', icon: ICONS.folderOpen(14), onClick: () => window.api.openPath(project.root) },
    { sep: true },
    { label: project.starred ? 'Unstar project' : 'Star project', icon: E.starIconSvg(!project.starred, 14), onClick: () => standIn('toggleProjectStar', toggleProjectStar)(project) },
    ...E.snoozeMenuItems(project),
    ...standIn('stopAllMenuItems', stopAllMenuItems)(project),
    { label: isDone ? 'Reopen project' : 'Mark as done', icon: PICONS.check(14), onClick: () => E.toggleProjectDone(project) },
    { label: 'Remove project…', icon: PICONS.trash(14), danger: true, onClick: () => E.removeProjectFlow(project) },
  ];
  return items.filter((item): item is MenuItem => !!item);
}

export function trackMenuItems(project: PProject, track: PTrack): MenuItem[] {
  const sessions = E.sessionsOfTrack(project, track.id);
  const inherited = project.defaultCwd || project.root;
  const cwdOptions: Array<{ value: string | null; label: string }> = [{ value: null, label: `Project default (${E.pathBasename(inherited)})` }];
  if (project.defaultCwd) cwdOptions.push({ value: project.root, label: `Project folder (${E.pathBasename(project.root)})` });
  for (const f of project.folders || []) cwdOptions.push({ value: f.path, label: E.pathBasename(f.path) });
  const patch = async (fields: Record<string, unknown>): Promise<void> => {
    const r = await window.api.updateTrack(track.id, fields);
    if (r?.error) alertOnTarget(r.error);
    else E.loadProjects();
  };
  const [latest] = sessions;
  const items: MenuEntry[] = [
    latest ? { label: 'Resume latest', icon: PICONS.play(13), onClick: () => E.openSession(latest) } : null,
    { label: 'New session', icon: PICONS.plus(14), submenu: standIn('newSessionItems', newSessionItems)(project, track) },
    { label: 'New scheduled task…', icon: PICONS.clock(14), onClick: () => E.showScheduleDialog({ projectId: project.id, trackId: track.id, project }) },
    { label: 'Show all sessions', icon: PICONS.list(14), onClick: () => E.showTrackInDrawer(project, track.id) },
    { sep: true },
    { label: 'Rename…', icon: PICONS.pencil(14), onClick: () => E.renameTrackFlow(project, track) },
    { label: 'Sessions start in', icon: PICONS.folder(14), hint: track.cwd ? E.pathBasename(track.cwd) : 'default', submenu: cwdOptions.map((o) => ({ label: o.label, muted: (track.cwd || null) === o.value, hint: (track.cwd || null) === o.value ? 'current' : '', onClick: () => patch({ cwd: o.value }) })) },
    {
      label: 'CLI',
      icon: PICONS.terminal(14),
      hint: track.cli ? harnessLabel(track.cli) : 'ask',
      submenu: [{ label: 'Ask each time', muted: !track.cli, onClick: () => patch({ cli: null }) }, ...menuClis().map((cli) => ({ label: harnessLabel(cli), icon: harnessIcon(cli, 14, cliIconClass(cli)), muted: track.cli === cli, onClick: () => patch({ cli }) }))],
    },
    { sep: true },
    { label: track.status === 'done' ? 'Reopen track' : 'Mark as done', icon: PICONS.check(14), onClick: () => E.toggleTrackDone(project, track, patch) },
    { label: 'Delete track…', icon: PICONS.trash(14), danger: true, onClick: () => E.deleteTrackFlow(project, track) },
  ];
  return items.filter((item): item is MenuItem => !!item);
}

type Move = (projectId: string | null, trackId: string | null) => Promise<void>;

/** Files the session under a project and a track (null for General, or for no project). */
function sessionMove(session: PSession): Move {
  return async (projectId, trackId) => {
    const result = await window.api.setSessionAssignment(session.sessionId, projectId, trackId);
    if (result?.error) {
      alertOnTarget(result.error);
      return;
    }
    session.projectId = projectId;
    session.trackId = trackId;
    if (session.type === 'terminal') E.persistTerminalSession(session);
    E.loadProjects();
  };
}

/** The open tracks of the session's own project, General, and a new one. */
function moveWithinItems(session: PSession, project: PProject, move: Move): MenuItem[] {
  const items: MenuItem[] = [{ head: `Move within ${project.name}` }];
  for (const t of (project.tracks || []).filter((t) => t.status !== 'done')) {
    const current = session.trackId === t.id;
    items.push({ label: t.name, muted: current, hint: current ? 'current' : '', onClick: current ? null : () => move(project.id, t.id) });
  }
  const inGeneral = !session.trackId;
  items.push({ label: 'General', muted: inGeneral, hint: inGeneral ? 'current' : '', onClick: inGeneral ? null : () => move(project.id, null) });
  items.push({
    label: 'New track from here…',
    onClick: async () => {
      const name = await E.showPromptDialog({ title: 'New track', label: 'Name', placeholder: 'Build' });
      if (!name) return;
      const created = await window.api.createTrack(project.id, { name, cwd: null });
      // Main may answer nothing, whatever the type says.
      if (maybe(created)?.error) {
        alertOnTarget(created.error);
        return;
      }
      await move(project.id, created.track.id);
    },
  });
  return items;
}

/** The other open projects to move to, each with its tracks when it has some; none when there is no other. */
function otherProjectItems(project: PProject | null, inMenu: boolean, move: Move): MenuItem[] {
  const others = (E.cachedProjectTreeAll?.projects || []).filter((p) => p.status !== 'done' && p.id !== project?.id);
  if (!others.length) return [];
  const projectRows: MenuItem[] = others.map((p) => {
    const tracks = (p.tracks || []).filter((t) => t.status !== 'done');
    return tracks.length ? { label: p.name, submenu: [{ label: 'General', onClick: () => move(p.id, null) }, ...tracks.map((t) => ({ label: t.name, onClick: () => move(p.id, t.id) }))] } : { label: p.name, onClick: () => move(p.id, null) };
  });
  // Behind one row, so the menu reads as an action. In the Sessions tab's
  // popover, for a session outside every project, they are the whole menu.
  if (project || inMenu) return [{ label: 'Move to project', icon: PICONS.folder(14), submenu: projectRows }];
  return [{ head: 'Move to project' }, ...projectRows];
}

/** Out of the project, for a session whose own record files it under one. */
function removeFromProjectItem(session: PSession, project: PProject | null, move: Move): MenuItem {
  return {
    label: `Remove from ${project ? project.name : 'project'}…`,
    icon: PICONS.x(13),
    hint: 'stays in the Sessions tab',
    onClick: () => {
      const name = project ? project.name : 'its project';
      if (!confirmOnTarget(`Remove ${E.sessionTitle(session)} from ${name}?\n\nThe session stays in the Sessions tab under its folder.`)) return;
      void move(null, null);
    },
  };
}

/**
 * Where a session can be moved. `inMenu`: the items sit among a session's
 * other actions (its right-click menu), so the projects go behind one "Move
 * to project" row, wherever the session is filed. Without it they are the
 * Sessions tab's Move to project… popover.
 */
export function sessionMoveItems(session: PSession, { inMenu = false }: { inMenu?: boolean } = {}): MenuItem[] {
  const info = E.projectForSession(session);
  const project = info?.project || null;
  const move = sessionMove(session);
  const moveItems: MenuItem[] = [];
  // A group of items, after a separator unless it opens the menu.
  const addGroup = (...items: MenuItem[]): void => {
    moveItems.push(...(moveItems.length ? [{ sep: true }] : []), ...items);
  };
  if (project) moveItems.push(...moveWithinItems(session, project, move));
  const others = otherProjectItems(project, inMenu, move);
  if (others.length) addGroup(...others);
  if (session.projectId) {
    addGroup(removeFromProjectItem(session, project, move));
  } else if (info?.byCwd) addGroup({ label: 'Filed by its folder', disabled: true });
  return moveItems;
}

/**
 * Fork a session. The fork runs in the source's folder and is filed where the
 * source is, so the project's lists show it straight away.
 */
export function forkSessionInPlace(session: PSession): void {
  const info = E.projectForSession(session);
  const target = info ? { ...E.launchTargetFor(info.project, (info.project.tracks || []).find((t) => t.id === session.trackId) || null), projectPath: session.projectPath } : { projectPath: session.projectPath };
  E.forkSession(session, target);
}

/** Marks a session read or unread. */
function readItem(session: PSession): MenuItem {
  const unread = !!E.responseReadySessions && E.responseReadySessions.has(session.sessionId);
  return {
    label: unread ? 'Mark as read' : 'Mark as unread',
    icon: unread ? ICONS.markRead(14) : ICONS.markUnread(14),
    onClick: () => {
      if (unread) E.clearUnread(session.sessionId);
      else E.markUnread(session.sessionId);
      E.refreshSidebar();
    },
  };
}

/** What to do with a session's work: stop, resume, fork, read it, continue it. */
function sessionActionItems(session: PSession, running: boolean): MenuEntry[] {
  // A plain terminal has no agent: it is not resumed, forked or read.
  const agent = session.type !== 'terminal';
  return [
    running ? { label: 'Stop', icon: STOP_ICON, onClick: () => E.confirmAndStopSession(session.sessionId) } : null,
    agent && !running ? { label: 'Resume with config…', icon: ICONS.launchConfig(14), onClick: () => E.showResumeSessionDialog(session) } : null,
    agent && cliCanFork(session.runtime) ? { label: 'Fork', icon: PICONS.fork(14), onClick: () => standIn('forkSessionInPlace', forkSessionInPlace)(session) } : null,
    agent ? readItem(session) : null,
    agent ? { label: 'View messages', icon: PICONS.messages(14), onClick: () => E.showJsonlViewer(session) } : null,
    hasSessionChanges(session.sessionId) ? { label: 'Changes it made', icon: PICONS.clock(14), onClick: () => showSessionChanges(session.sessionId, E.sessionTitle(session)) } : null,
    agent ? continueItem({ label: 'Continue in…', icon: PICONS.rebase(14) }, (agentId) => E.showContinueDialog(session.sessionId, undefined, agentId)) : null,
    ...learnMenuItems(session),
  ].filter(Boolean);
}

/** What to do with a session's row: split, pin, rename, copy its id, dismiss or archive it. */
function sessionStateItems(session: PSession): MenuEntry[] {
  return [
    ...(E.splitMenuItems ? E.splitMenuItems(session) : []),
    { label: session.starred ? 'Unpin session' : 'Pin session', icon: E.starIconSvg(!session.starred, 14), onClick: () => E.toggleSessionStar(session) },
    { label: 'Rename…', icon: PICONS.pencil(14), onClick: () => E.renameSessionFlow(session) },
    { label: 'Copy session ID', onClick: () => window.api.writeClipboard(session.sessionId) },
    E.isDismissibleSession(session.sessionId) ? { label: 'Dismiss', icon: PICONS.x(14), hint: 'never started', onClick: () => E.dismissSession(session.sessionId) } : null,
    session.type !== 'terminal' ? { label: session.archived ? 'Unarchive' : 'Archive', icon: PICONS.archive(14), onClick: () => E.toggleArchiveSession(session) } : null,
  ].filter(Boolean);
}

export function sessionMenuItems(session: PSession): MenuItem[] {
  const moveItems = standIn('sessionMoveItems', sessionMoveItems)(session, { inMenu: true });
  const running = E.isSessionRunning(session.sessionId);
  const sessionActions = sessionActionItems(session, running);
  const stateActions = sessionStateItems(session);
  // Who launched it, and whom it launched (session-launches.js).
  const launchItems = E.launchMenuItems ? E.launchMenuItems(session, E.currentLaunchIndex(), E.selectSession) : [];
  const all: MenuEntry[] = [
    ...sessionActions,
    ...pullRequestMenuItems(session),
    ...laterMenuItems(session, running),
    sessionActions.length && launchItems.length ? { sep: true } : null,
    ...launchItems,
    (sessionActions.length || launchItems.length) && moveItems.length ? { sep: true } : null,
    ...moveItems,
    moveItems.length && stateActions.length ? { sep: true } : null,
    ...stateActions,
  ];
  return all.filter((item): item is MenuItem => !!item);
}
