// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What can be done with one session, with the words the phone app uses.
import type { RemoteMethod, Params } from '@axiboard/shared/remote/contract';
import type { Project, Session } from '@axiboard/shared/remote/dto';
import { sessionTitle, cleanDisplayName } from '@axiboard/shared/session-rows';
import { fieldsOf } from '../../../../src/common/unknown-values';
import type { Choice, Dialogs, Navigation } from '../../ui/contract';
import { act } from '../../ui/act';
import type { Preferences } from '../../ui/preferences';
import type { Link } from '../../link/link';
import { attempt } from '../attempt';

export interface Deps {
  readonly link: Link;
  readonly dialogs: Dialogs;
  readonly navigation: Navigation;
  readonly reload: () => void;
  /** Where what the sessions were started with is remembered (views/terminal/launch-memory.ts). */
  readonly preferences?: Preferences | undefined;
}

/** A call that changes something: what the computer refuses is said, and the lists are read again. */
export async function change<M extends RemoteMethod>(deps: Deps, method: M, ...params: Params<M>): Promise<boolean> {
  const done = await attempt(deps.dialogs, () => act(deps.link, method, ...params));
  deps.reload();
  return done;
}

export async function start(deps: Deps, spec: object, failed: string): Promise<void> {
  await attempt(deps.dialogs, async () => {
    const result = await deps.link.request('launch-session', spec);
    const { sessionId, error } = fieldsOf(result);
    if (typeof sessionId !== 'string') throw new Error(typeof error === 'string' && error ? error : failed);
    deps.reload();
    deps.navigation.open('terminal.live', { sessionId });
  });
}

export const resume = (deps: Deps, session: Session): Promise<void> => start(deps, { mode: 'resume', sessionId: session.sessionId }, 'Could not start the session');
export const fork = (deps: Deps, session: Session): Promise<void> => start(deps, { mode: 'fork', sessionId: session.sessionId }, 'Could not fork the session');

export async function rename(deps: Deps, session: Session): Promise<void> {
  const title = sessionTitle(session);
  const name = (await deps.dialogs.prompt({ title: 'Rename session', initial: title }))?.trim();
  if (!name || name === title) return;
  // Typing the session's own title back clears the custom name, as on the desktop.
  await change(deps, 'rename-session', session.sessionId, name === cleanDisplayName(session.aiTitle || session.summary) ? null : name);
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
  if (stops && done) deps.dialogs.notice(`Stopped and archived: ${sessionTitle(session)}`);
}

/** The places a session can be filed in: the open projects and their tracks, and none. */
function placeChoices(session: Session, projects: readonly Project[]): Choice[] {
  const open = projects.filter((project) => project.status !== 'done');
  const choices = open.flatMap((project): Choice[] => [
    { id: `${project.id}|`, title: project.name, ...(session.projectId === project.id && !session.trackId ? { detail: 'current' } : {}) },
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
  await change(deps, 'set-session-assignment', session.sessionId, projectId || null, trackId || null);
}

export async function linkPull(deps: Deps, session: Session): Promise<void> {
  const url = (await deps.dialogs.prompt({ title: 'Link a pull request', label: 'Address on GitHub. The pull requests that the CLI makes are linked by themselves.' }))?.trim();
  if (url) await change(deps, 'link-pull-request', session.sessionId, url);
}
