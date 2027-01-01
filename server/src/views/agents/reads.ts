// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What more than one section of an agent's page reads, and the words they share for a session and a time.
import { relativeTime, sessionTitle } from '@axiboard/shared/session-rows';
import { plainText } from '../../ui/kit';
import { useLoaded, useShell } from '../../ui/hooks';
import { useLiveSessions, type LiveSessions } from '../../ui/live-sessions';
import { sessionsOf } from '../../ui/sidebar-model';
import { ask, CHANGES, request } from './data';
import { cliName } from './model';

export const useMemory = (id: string) => useLoaded(`agent-memory:${id}`, (link) => ask(link, 'get-agent-memory', id), CHANGES);

export const useSkills = (id: string) => useLoaded(`agent-skills:${id}`, (link) => ask(link, 'get-agent-skills', id), CHANGES);

export const useActions = (id: string) => useLoaded(`agent-actions:${id}`, (link) => ask(link, 'get-agent-actions', id), CHANGES);

/** Its cases, the change of the instructions that waits, the last run and the last calibration. */
export const useTrials = (id: string) => useLoaded(`agent-trials:${id}`, (link) => request(link, 'get-agent-trials', id), CHANGES);

export const ageOf = (at: string): string => relativeTime(at, Date.now());

/** The title of a session; `gone` for one the lists do not have. */
export function sessionNamer(store: Pick<LiveSessions, 'folders'>): (sessionId: string, gone?: string) => string {
  const byId = new Map(sessionsOf(store).map((session) => [session.sessionId, session]));
  return (sessionId, gone = 'a session') => {
    const session = byId.get(sessionId);
    return session ? plainText(sessionTitle(session)) : gone;
  };
}

/** Opens a session where it is: its terminal while it runs, else its chat. */
export function useOpenSession(): (sessionId: string) => void {
  const { navigation } = useShell();
  const { live } = useLiveSessions();
  return (sessionId) => {
    const state = live[sessionId];
    navigation.open(state && !state.exited ? 'terminal.live' : 'sessions.chat', { sessionId });
  };
}

/** The account of Claude Code it names, or what "Automatic" does; '' for another CLI, and where there are no accounts. */
function useAccount(cli: string, dir: string): string {
  const loaded = useLoaded(`account:${cli}:${dir}`, async (link) => {
    if (cli !== 'claude' || !link.has('get-claude-accounts')) return '';
    const { accounts } = await link.request('get-claude-accounts');
    // As on the desktop: a folder that is no known account is named, not called Automatic.
    return accounts.find((account) => account.id === dir)?.label ?? (dir || 'Automatic account');
  });
  return loaded.data ?? '';
}

/** What an agent runs on, as the desktop names it: its account of Claude Code, or the CLI's own login. */
export function useLogin(cli: string, dir: string): string {
  const account = useAccount(cli, dir);
  if (cli === 'claude') return account;
  return cli ? `${cliName(cli)} login` : '';
}
