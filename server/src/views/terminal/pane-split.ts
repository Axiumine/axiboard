// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What a split starts, as the desktop's Split menus list it: a session like this one, another CLI with the folder's
// defaults, a plain terminal in a folder of the project, or a CLI set up in the New session form. And which open
// session of the list "Add to split" puts beside.
import { isList, isRecord } from '@axiboard/shared/is-record';
import type { Harness } from '@axiboard/shared/remote/dto-files';
import type { Project } from '@axiboard/shared/remote/dto';
import { projectOf, type PlaceProject } from '@axiboard/shared/session-places';
import { cliLabel, liveFromStates, sessionTitle, type Folder, type Session } from '@axiboard/shared/session-rows';
import { terminalFolders, type TerminalFolder } from '@axiboard/shared/terminal-folders';
import { act } from '../../ui/act';
import type { Choice, ViewTarget } from '../../ui/contract';
import type { Shell } from '../../ui/hooks';
import type { Way } from '../../ui/pane-commands';
import type { Preferences } from '../../ui/preferences';
import { sessionsOf } from '../../ui/sidebar-model';
import { starting } from '../session-overview/holding';
import { openOtherCli } from '../sessions/other-clis';
import { rememberStart } from '../sessions/start-again';
import { launchOf } from './launch-memory';
import { launchedId } from './session-terminal';

/** The target of the session that goes beside: the view follows it. */
export type Beside = ViewTarget & { readonly sessionId: string };

export interface SplitAsked {
  readonly title: string;
  /** The session it goes beside: what it starts is like it, and in its folder. */
  readonly beside: string;
  /** Where the view is, for a session the list does not hold. */
  readonly target: ViewTarget;
  readonly side: Way;
  /** Where it goes once it is chosen, when there may be no room as asked; null leaves the split. */
  readonly way?: (() => Promise<Way | null>) | undefined;
  /** The Session Overview that docks what is split, by its scope; none for the terminal view. */
  readonly dock?: string | undefined;
}

/** Where a split runs: its session's folder, project and track. */
interface Source {
  readonly session: Session | undefined;
  readonly projectPath: string | undefined;
  readonly project: Project | undefined;
  readonly place: { projectId?: string; trackId?: string };
}

const ownRuntime = (session: Session | undefined): string => (session?.type === 'terminal' ? 'terminal' : (session?.runtime ?? 'claude'));

function sourceOf(session: Session | undefined, projects: readonly Project[], target: ViewTarget): Source {
  const projectId = session?.projectId ?? target.projectId;
  const trackId = session?.trackId;
  const place = { ...(projectId ? { projectId } : {}), ...(trackId ? { trackId } : {}) };
  return { session, projectPath: session?.projectPath ?? target.folder, project: projects.find((one) => one.id === projectId), place };
}

const folderRows = ({ project, projectPath = '' }: Source): TerminalFolder[] => (project ? terminalFolders(project, projectPath) : [{ path: projectPath, hint: '' }]);

/** What a split can start: like this session, each CLI, a terminal in each folder, then each CLI set up in the form. */
export function splitChoices(session: Session | undefined, clis: readonly Harness[], folders: readonly TerminalFolder[]): Choice[] {
  const own = session ? (session.otherCli?.name ?? cliLabel(session)) : 'Claude Code';
  const enabled = clis.filter((one) => one.enabled);
  return [
    { id: 'like', title: 'Like this session', detail: own },
    ...enabled.map(({ id, label }) => ({ id: `cli:${id}`, title: label })),
    ...folders.map(({ path, hint }) => ({ id: `terminal:${path}`, title: 'Terminal', ...(hint ? { detail: hint } : {}) })),
    ...enabled.map(({ id, label }) => ({ id: `configure:${id}`, title: `${label}, configure…` })),
  ];
}

/** The New session form, filled with what the session was launched with for its own CLI; what it starts goes beside. */
function configure({ navigation }: Shell, preferences: Preferences, runtime: string, { source, asked }: { source: Source; asked: SplitAsked }): void {
  const remembered = runtime === ownRuntime(source.session) ? launchOf(preferences, asked.beside) : undefined;
  // Like a plain split, it runs where the session runs unless a worktree is asked for.
  const options = JSON.stringify({ ...remembered, worktree: false });
  const folder = source.projectPath ? { folder: source.projectPath } : {};
  const docked: Record<string, string> = asked.dock ? { dock: asked.dock, stay: asked.dock } : {};
  navigation.open('sessions.new', { ...source.place, ...folder, focusOn: { runtime, beside: asked.beside, side: asked.side, options, ...docked } });
}

/** What launch-session takes for a choice: like this session, another CLI or a terminal. */
function specOf(chosen: string, preferences: Preferences, { source, asked }: { source: Source; asked: SplitAsked }): object {
  const at = chosen.indexOf(':');
  const kind = at < 0 ? chosen : chosen.slice(0, at);
  const value = chosen.slice(at + 1);
  const where = { mode: 'new', projectPath: source.projectPath, ...source.place };
  if (kind === 'terminal') return { ...where, runtime: 'terminal', projectPath: value || source.projectPath };
  if (kind === 'cli') return { ...where, runtime: value };
  const runtime = ownRuntime(source.session);
  const options = runtime === 'terminal' ? undefined : launchOf(preferences, asked.beside);
  return { ...where, runtime, ...(options ? { options } : {}) };
}

async function read(shell: Shell, asked: SplitAsked): Promise<{ source: Source; choices: Choice[] }> {
  const [folders, clis, tree] = await Promise.all([shell.link.request('get-projects', false), shell.link.request('get-harnesses'), shell.link.request('get-project-tree', false)]);
  const source = sourceOf(
    sessionsOf({ folders }).find((one) => one.sessionId === asked.beside),
    tree.projects,
    asked.target,
  );
  return { source, choices: splitChoices(source.session, clis, folderRows(source)) };
}

/** Starts what was chosen; the id of the session, when it says one. */
async function startSplit(shell: Shell, preferences: Preferences, chosen: string, split: { source: Source; asked: SplitAsked }): Promise<string | undefined> {
  const { source } = split;
  const like = chosen === 'like' ? source.session : undefined;
  // Like one of a CLI the user added: that CLI again.
  if (like?.otherCli) return openOtherCli(shell.link, preferences, like.otherCli, { projectPath: like.projectPath, ...source.place });
  const spec = specOf(chosen, preferences, split);
  const sessionId = await starting(shell.link, async () => launchedId(await act(shell.link, 'launch-session', spec)));
  // One that never saves a message is started again by this.
  if (sessionId) rememberStart(preferences, sessionId, spec);
  return sessionId;
}

/** Asks what to split with and starts it; null when the user leaves it, or the New session form takes over. */
export async function askSplit(shell: Shell, preferences: Preferences, asked: SplitAsked): Promise<Beside | null> {
  const { source, choices } = await read(shell, asked);
  const chosen = await shell.dialogs.pick({ title: asked.title, choices });
  if (chosen === null) return null;
  const side = asked.way ? await asked.way() : asked.side;
  if (side === null) return null;
  if (chosen.startsWith('configure:')) {
    configure(shell, preferences, chosen.slice('configure:'.length), { source, asked: { ...asked, side } });
    return null;
  }
  const sessionId = await startSplit(shell, preferences, chosen, { source, asked });
  const { projectId } = source.place;
  return sessionId ? { sessionId, ...(projectId ? { projectId } : {}), ...(source.projectPath ? { folder: source.projectPath } : {}) } : null;
}

interface Offered {
  readonly shown: readonly string[];
  readonly projectId: string | undefined;
  /** To tell the project of a session that only its folder puts there. */
  readonly projects?: readonly PlaceProject[];
}

/** The open sessions that are not on screen: those of the project, or all of them for a session of none. */
export function addChoices(states: unknown, folders: readonly Folder[], { shown, projectId, projects = [] }: Offered): Choice[] {
  const rows = isList(states) ? states : [];
  const known = new Map(sessionsOf({ folders }).map((session) => [session.sessionId, session]));
  // One just started is in no list yet: its state says its project.
  const said = new Map(rows.filter(isRecord).map((row) => [row['sessionId'], row['projectId']]));
  const running = Object.entries(liveFromStates(rows)).filter(([id, state]) => !state.exited && !shown.includes(id));
  const ownerOf = (id: string): unknown => {
    const session = known.get(id);
    return (session && projectOf(session, projects)?.id) ?? session?.projectId ?? said.get(id);
  };
  const ofProject = running.filter(([id]) => !projectId || ownerOf(id) === projectId);
  return ofProject.map(([id]) => {
    const session = known.get(id);
    return session ? { id, title: sessionTitle(session), detail: cliLabel(session) } : { id, title: id };
  });
}

/** Asks which open session goes beside; null when there is none, or the user leaves it. */
export async function askAdd({ link, dialogs }: Shell, { shown, target }: { shown: readonly string[]; target: ViewTarget }): Promise<Beside | null> {
  const [states, folders, tree] = await Promise.all([link.request('get-session-states'), link.request('get-projects', false), link.request('get-project-tree', false)]);
  const choices = addChoices(states, folders, { shown, projectId: target.projectId, projects: tree.projects });
  if (!choices.length) {
    dialogs.notice('No other open session to add');
    return null;
  }
  const chosen = await dialogs.pick({ title: 'Add to split', choices });
  return chosen === null ? null : { sessionId: chosen };
}
