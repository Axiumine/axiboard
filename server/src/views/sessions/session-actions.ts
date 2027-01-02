// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What can be done with one session, with the words the phone app uses.
import type { RemoteMethod, Params } from '@axiboard/shared/remote/contract';
import { busyNote, listLines, runningWorkLines, type RunningWork } from '@axiboard/shared/project-questions';
import type { OtherCli } from '@axiboard/shared/other-cli';
import type { Project, Session } from '@axiboard/shared/remote/dto';
import { sessionTitle, cleanDisplayName } from '@axiboard/shared/session-rows';
import { projectOf } from '@axiboard/shared/session-places';
import type { Choice, Dialogs, Navigation } from '../../ui/contract';
import { act } from '../../ui/act';
import { changeDead, dropDead, isDead } from '../../ui/dead-sessions';
import type { Preferences } from '../../ui/preferences';
import type { Link } from '../../link/link';
import { attempt } from '../attempt';
import { starting } from '../session-overview/holding';
import { optionsProblem } from './options-form';
import { openOtherCli, type OtherPlace } from './other-clis';
import { launch, rememberStart, resumeSession } from './start-again';

export interface Deps {
  readonly link: Link;
  readonly dialogs: Dialogs;
  readonly navigation: Navigation;
  readonly reload: () => void;
  /** Where what the sessions were started with is remembered (views/terminal/launch-memory.ts). */
  readonly preferences?: Preferences | undefined;
  /** Puts a text on the clipboard (ui/clipboard.ts). */
  readonly copy?: ((text: string) => unknown) | undefined;
}

/** A call that changes something: what the computer refuses is said, and the lists are read again. */
export async function change<M extends RemoteMethod>(deps: Deps, method: M, ...params: Params<M>): Promise<boolean> {
  const done = await attempt(deps.dialogs, () => act(deps.link, method, ...params));
  deps.reload();
  return done;
}

function show(deps: Deps, sessionId: string): void {
  deps.reload();
  deps.navigation.open('terminal.live', { sessionId });
}

export async function start(deps: Deps, spec: object, failed: string): Promise<void> {
  await attempt(deps.dialogs, async () => {
    const sessionId = await starting(deps.link, () => launch(deps.link, spec, failed));
    rememberStart(deps.preferences, sessionId, spec);
    show(deps, sessionId);
  });
}

/** A terminal of a CLI the user added. */
export async function startOtherCli(deps: Deps, cli: OtherCli, place: OtherPlace): Promise<void> {
  await attempt(deps.dialogs, async () => show(deps, await openOtherCli(deps.link, deps.preferences, cli, place)));
}

/** Whether it is in the archive. A caller that knows the id alone gives no folder: the lists are read for it. */
async function isArchived(link: Link, session: Session): Promise<boolean> {
  if (session.projectPath) return !!session.archived;
  const folders = await link.request('get-projects', true).catch(() => []);
  return folders.some(({ sessions }) => sessions.some((one) => one.sessionId === session.sessionId && !!one.archived));
}

/**
 * With `options`, those of "Resume with options", checked as the desktop's form checks them. Out of the archive first, as
 * the button says: the engine resumes no archived session.
 */
export async function resume(deps: Deps, session: Session, options?: Record<string, unknown>): Promise<void> {
  const { sessionId } = session;
  const refused = options ? optionsProblem(session.runtime || 'claude', options) : '';
  if (refused) {
    deps.dialogs.notice(refused, 'error');
    return;
  }
  if ((await isArchived(deps.link, session)) && !(await change(deps, 'archive-session', sessionId, 0))) return;
  await attempt(deps.dialogs, async () => show(deps, await resumeSession(deps.link, deps.preferences, { sessionId, options })));
}

export const fork = (deps: Deps, session: Session): Promise<void> => start(deps, { mode: 'fork', sessionId: session.sessionId }, 'Could not fork the session');

export async function rename(deps: Deps, session: Session): Promise<void> {
  const title = sessionTitle(session);
  const name = (await deps.dialogs.prompt({ title: 'Rename session', label: 'Name', verb: 'rename', initial: title }))?.trim();
  if (!name || name === title) return;
  // Typing the session's own title back clears the custom name, as on the desktop.
  const custom = name === cleanDisplayName(session.aiTitle || session.summary) ? null : name;
  if (await change(deps, 'rename-session', session.sessionId, custom)) changeDead(deps.link, session.sessionId, { name: custom });
}

export async function pin(deps: Deps, session: Session): Promise<void> {
  if (await change(deps, 'toggle-star', session.sessionId)) changeDead(deps.link, session.sessionId, { starred: session.starred ? 0 : 1 });
}

export async function stop(deps: Deps, session: Session): Promise<void> {
  if (!(await deps.dialogs.confirm({ title: 'Stop this session?', text: sessionTitle(session), yes: 'Stop', danger: true }))) return;
  await change(deps, 'stop-session', session.sessionId);
}

/** Archiving a live session stops it first, as on the desktop, and says so: it may be a key that archived it. */
export async function archive(deps: Deps, session: Session, running: boolean): Promise<void> {
  const stops = !session.archived && running;
  if (stops && !(await change(deps, 'stop-session', session.sessionId))) return;
  const done = await change(deps, 'archive-session', session.sessionId, session.archived ? 0 : 1);
  if (done) dropDead(deps.link, session.sessionId);
  if (stops && done) deps.dialogs.notice(`Stopped and archived: ${sessionTitle(session)}`);
}

/** The places a session can be filed in: the open projects and their tracks, and none. */
function placeChoices(session: Session, projects: readonly Project[]): Choice[] {
  const open = projects.filter((project) => project.status !== 'done');
  // The one it is listed in: one that only its folder puts there is in it too, as the desktop marks it.
  const at = projectOf(session, projects)?.id;
  const choices = open.flatMap((project): Choice[] => [
    { id: `${project.id}|`, title: project.name, ...(at === project.id && !session.trackId ? { detail: 'current' } : {}) },
    ...project.tracks.filter((track) => track.status !== 'done').map((track) => ({ id: `${project.id}|${track.id}`, title: `${project.name} › ${track.name}`, ...(session.trackId === track.id ? { detail: 'current' } : {}) })),
  ]);
  return session.projectId ? [...choices, { id: '|', title: 'Remove from its project', detail: 'stays in the Sessions list' }] : choices;
}

export async function move(deps: Deps, session: Session, projects: readonly Project[]): Promise<void> {
  const choices = placeChoices(session, projects);
  if (!choices.length) {
    deps.dialogs.notice('No projects on this computer yet');
    return;
  }
  const picked = await deps.dialogs.pick({ title: 'Move to', choices });
  if (picked === null) return;
  const [projectId, trackId] = picked.split('|');
  const filed = { projectId: projectId || null, trackId: trackId || null };
  if (await change(deps, 'set-session-assignment', session.sessionId, filed.projectId, filed.trackId)) changeDead(deps.link, session.sessionId, filed);
}

export async function linkPull(deps: Deps, session: Session): Promise<void> {
  const url = (await deps.dialogs.prompt({ title: 'Link a pull request', label: 'Address on GitHub, such as https://github.com/owner/repo/pull/12. The pull requests that the CLI makes are linked by themselves.', verb: 'link' }))?.trim();
  if (url) await change(deps, 'link-pull-request', session.sessionId, url);
}

/**
 * The page the way a session opens from a list: its terminal, or its chat once it ended; a plain terminal is started. One
 * that died before it saved a message has no chat: its terminal shows what it wrote. One of a CLI the user added is shown
 * as it is, and a click starts nothing.
 */
export function openSession(deps: Deps, session: Session, running: (sessionId: string) => boolean): void {
  if (running(session.sessionId) || isDead(deps.link, session.sessionId) || session.otherCli) deps.navigation.open('terminal.live', { sessionId: session.sessionId });
  else if (session.type === 'terminal') void resume(deps, session);
  else deps.navigation.open('sessions.chat', { sessionId: session.sessionId });
}

/** "New session, as usual": the first CLI that is on, with the folder's own settings, as the desktop's "New" there. */
export async function startUsual(deps: Deps, where: { readonly projectPath: string; readonly projectId?: string }): Promise<void> {
  await attempt(deps.dialogs, async () => {
    const harnesses = await deps.link.request('get-harnesses');
    const runtime = harnesses.find((one) => one.enabled)?.id ?? 'claude';
    await start(deps, { mode: 'new', ...where, runtime }, 'Could not start the session');
  });
}

/** One question before every running session a search shows is stopped. */
export function askStopFound(dialogs: Dialogs, sessions: RunningWork['sessions'], query: string): Promise<boolean> {
  const running = { sessions, tasks: [] };
  const title = `Stop ${sessions.length} running session${sessions.length === 1 ? '' : 's'} matching "${query}"?`;
  const text = [busyNote(running), listLines(runningWorkLines(running))].filter(Boolean).join('\n');
  return dialogs.confirm({ title, text, yes: 'Stop', danger: true });
}

export async function stopFound(deps: Deps, sessions: RunningWork['sessions'], query: string): Promise<void> {
  if (!(await askStopFound(deps.dialogs, sessions, query))) return;
  // One that cannot be stopped is said, and the others are stopped all the same.
  for (const { sessionId } of sessions) await attempt(deps.dialogs, () => act(deps.link, 'stop-session', sessionId));
  deps.reload();
}

/** Archives those that are not archived yet, a running one stopped first. A plain terminal has nothing to archive. */
export async function archiveEach(deps: Deps, sessions: readonly Session[], running: (sessionId: string) => boolean): Promise<void> {
  await attempt(deps.dialogs, async () => {
    for (const { sessionId } of sessions.filter((one) => !one.archived && one.type !== 'terminal')) {
      if (running(sessionId)) await act(deps.link, 'stop-session', sessionId);
      await act(deps.link, 'archive-session', sessionId, 1);
      dropDead(deps.link, sessionId);
    }
  });
  deps.reload();
}
