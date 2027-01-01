// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What can be done with one session now: the one list of its actions, for the menu ("." in the list, ctrl+] m, a right
// click) and for the palette and the keys (session-front.tsx). An action's id is its command's name (ui/commands.ts),
// where a key is given to it; its `run` asks first when it cannot be undone.
import type { Project, Session } from '@axiboard/shared/remote/dto';
import type { SetAsideDto } from '@axiboard/shared/remote/dto-session-extras';
import { pullRequestText, type SessionPullRequest } from '@axiboard/shared/session-next-step';
import { canFork, sessionTitle } from '@axiboard/shared/session-rows';
import { markRestarting } from '../session-overview/memory';
import { attachFile } from './attach';
import { newLikeThis } from './like-this';
import { restart } from './restart';
import { setAside } from './set-aside';
import { archive, change, fork, linkPull, move, rename, resume, stop, type Deps } from './session-actions';

export interface MenuFacts {
  readonly running: boolean;
  readonly unread: boolean;
  readonly projects: readonly Project[];
  readonly later: SetAsideDto | undefined;
  readonly pulls: readonly SessionPullRequest[];
  /** It made changes in Axiboard with its tools. */
  readonly changed: boolean;
  /** It is a pane of a saved split. */
  readonly inSplit?: boolean;
}

export interface MenuItem {
  readonly id: string;
  readonly title: string;
  readonly detail?: string;
  readonly run: () => unknown;
}

function openItems(deps: Deps, session: Session, { running }: MenuFacts): MenuItem[] {
  const at = { sessionId: session.sessionId };
  const terminal = session.type === 'terminal';
  return [
    ...(running ? [{ id: 'terminal', title: 'Terminal', run: () => deps.navigation.open('terminal.live', at) }] : []),
    ...(terminal ? [] : [{ id: 'chat', title: 'Chat', run: () => deps.navigation.open('sessions.chat', at) }]),
    ...(running ? [] : [{ id: 'resume', title: 'Resume', run: () => resume(deps, session) }]),
    ...(running || terminal ? [] : [{ id: 'resume-options', title: 'Resume with options…', run: () => deps.navigation.open('sessions.new', { sessionId: session.sessionId, focusOn: { resume: session.sessionId } }) }]),
    ...(running || !canFork(session) ? [] : [{ id: 'fork', title: 'Fork', detail: 'a new session that goes on from here', run: () => fork(deps, session) }]),
  ];
}

/** The desktop's Split menus, as one entry that asks which: the split view does it, told by its target. */
function splitItems(deps: Deps, session: Session, { inSplit }: MenuFacts): MenuItem[] {
  const splitting = [
    { id: 'right', title: 'Split right' },
    { id: 'down', title: 'Split down' },
    { id: 'add', title: 'Add to split', detail: 'an open session of the list' },
  ];
  // An archived session has no new split; one that is in a split can always leave it.
  const choices = [...(session.archived ? [] : splitting), ...(inSplit ? [{ id: 'remove', title: 'Remove from split', detail: 'it keeps running' }] : [])];
  if (!choices.length) return [];
  const ask = async (): Promise<void> => {
    const split = await deps.dialogs.pick({ title: 'Split', choices });
    if (split !== null) deps.navigation.open('terminal.live', { sessionId: session.sessionId, focusOn: { split } });
  };
  return [{ id: 'split', title: 'Split…', run: ask }];
}

function markItems(deps: Deps, session: Session, { running, unread, projects, later }: MenuFacts): MenuItem[] {
  const id = session.sessionId;
  const terminal = session.type === 'terminal';
  return [
    { id: 'rename', title: 'Rename…', run: () => rename(deps, session) },
    { id: 'star', title: session.starred ? 'Unpin' : 'Pin', run: () => change(deps, 'toggle-star', id) },
    ...(terminal
      ? []
      : [
          { id: 'move', title: 'Move to project…', run: () => move(deps, session, projects) },
          { id: 'unread', title: unread ? 'Mark as read' : 'Mark as unread', run: () => change(deps, unread ? 'mark-read' : 'mark-unread', id) },
        ]),
    ...(deps.link.has('set-session-later') && !terminal ? [{ id: 'later', title: 'Later…', run: () => setAside(deps, session, { running, before: later }) }] : []),
  ];
}

function extraItems(deps: Deps, session: Session, { pulls, changed }: MenuFacts): MenuItem[] {
  if (session.type === 'terminal') return [];
  const id = session.sessionId;
  const name = (pull: SessionPullRequest): string => `${pull.repo.slice(pull.repo.indexOf('/') + 1)}#${pull.number}`;
  const linking = deps.link.has('link-pull-request');
  return [
    ...(deps.link.has('continue-session') ? [{ id: 'continue', title: 'Continue in…', detail: 'a new session that may read this one', run: () => deps.navigation.open('sessions.handoff', { sessionId: id }) }] : []),
    ...(deps.link.has('get-agents') ? [{ id: 'ask-agent', title: 'Ask an agent…', detail: 'about this session or a text', run: () => deps.navigation.open('agents.ask', { focusOn: { from: id } }) }] : []),
    ...(changed ? [{ id: 'changes', title: 'Changes it made', run: () => deps.navigation.open('sessions.changes', { sessionId: id }) }] : []),
    ...pulls.map((pull) => ({ id: `open:${pull.url}`, title: `Open ${name(pull)}`, detail: pullRequestText(pull, Date.now()), run: () => deps.dialogs.notice(pull.url) })),
    ...(linking ? [{ id: 'link-pull-request', title: 'Link pull request…', run: () => linkPull(deps, session) }] : []),
    ...(linking ? pulls.map((pull) => ({ id: `unlink:${pull.url}`, title: `Unlink ${name(pull)}`, run: () => change(deps, 'unlink-pull-request', id, pull.url) })) : []),
  ];
}

/** A restart ends the session to start it again: its card of the Session Overview keeps its place meanwhile. */
async function restartInPlace(deps: Deps, session: Session): Promise<void> {
  const done = markRestarting(session.sessionId);
  try {
    await restart(deps, session);
  } finally {
    done();
  }
}

/** What a running session takes: a file, and a restart that makes its shell load local.sh again. */
function runningItems(deps: Deps, session: Session, { running }: MenuFacts): MenuItem[] {
  if (!running) return [];
  return [
    ...(deps.link.has('save-session-attachment') ? [{ id: 'attach', title: 'Attach a file…', run: () => attachFile(deps.link, deps.dialogs, session.sessionId) }] : []),
    ...(session.type !== 'terminal' && deps.link.has('get-active-sessions') ? [{ id: 'restart', title: 'Restart', detail: 'stops it and resumes it', run: () => restartInPlace(deps, session) }] : []),
  ];
}

function endItems(deps: Deps, session: Session, { running }: MenuFacts): MenuItem[] {
  const folder = { projectId: session.projectId ?? undefined, folder: session.projectPath };
  // Stop beside Restart, and on screen in a menu of the height of a dialog.
  return [
    ...(running ? [{ id: 'stop', title: 'Stop', run: () => stop(deps, session) }] : []),
    { id: 'new', title: 'New session like this one', run: () => newLikeThis(deps, session) },
    { id: 'new-here', title: 'New session here…', run: () => deps.navigation.open('sessions.new', folder.projectId ? { projectId: folder.projectId, folder: folder.folder } : { folder: folder.folder }) },
    ...(session.type === 'terminal' ? [] : [{ id: 'archive', title: session.archived ? 'Unarchive' : 'Archive', ...(running && !session.archived ? { detail: 'stops it first' } : {}), run: () => archive(deps, session, running) }]),
  ];
}

export const menuOf = (deps: Deps, session: Session, facts: MenuFacts): MenuItem[] => [...openItems(deps, session, facts), ...splitItems(deps, session, facts), ...markItems(deps, session, facts), ...extraItems(deps, session, facts), ...runningItems(deps, session, facts), ...endItems(deps, session, facts)];

/** Asks which of the items, and runs it. */
export async function openMenu(deps: Deps, session: Session, facts: MenuFacts): Promise<void> {
  const items = menuOf(deps, session, facts);
  const picked = await deps.dialogs.pick({ title: sessionTitle(session), choices: items.map(({ id, title, detail }) => ({ id, title, ...(detail ? { detail } : {}) })) });
  await items.find(({ id }) => id === picked)?.run();
}
