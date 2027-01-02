// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { router, type Href } from 'expo-router';
import { useMemo, useState } from 'react';

import { useActionCommands } from '@/agents/actions/useActionCommands';
import { useAwayCommands } from '@/agents/away/useAwayCommands';
import { useAgentJumps } from '@/agents/roster/useAgentJumps';
import { agentsHref, openAsk } from '@/agents/routes';
import { useAppTabs } from '@/components/AppTabBar';
import { useSettingsEntries } from '@/components/settings/SettingsSearch';
import { useCenterDialogs } from '@/notifications/dialogs';
import { openSessionFromTabs } from '@/projects/open-session';
import { useNewUntitled } from '@/files/open-untitled';
import { useProjectTree } from '@/projects/queries';
import { useGlobalSettings } from '@/settings/queries';
import { useSettingsCaps } from '@/settings/caps';
import { settingsTabs } from '@/settings/tabs';
import { sessionTitle } from '@/sessions/model';
import { useListData } from '@/sessions/useListData';
import { ON_COMPUTER } from '@/shell/words';
import { useCapability } from '@/store/connection';
import { command, type PaletteCommand } from './command';
import { gitCommands } from './git-commands';
import { commandsHere } from './here';
import { usePalette } from './store';

export type { PaletteCommand };

/** The open sessions by their names: what `>!` lists. */
function useOpenSessions(): PaletteCommand[] {
  const { sessions, facts } = useListData(false);
  return useMemo(
    () =>
      sessions.flatMap((session) => {
        const state = facts.live[session.sessionId];
        if (!state || state.exited) return [];
        // Found by its agent's name too, as on the desktop.
        const label = session.agentName ? `${sessionTitle(session)} · ${session.agentName}` : sessionTitle(session);
        return [command(`session:${session.sessionId}`, label, 'Sessions', () => openSessionFromTabs(undefined, session, null))];
      }),
    [sessions, facts.live],
  );
}

/** One asking told from the next, for the screen that hears it. */
let asked = 0;
const goToSetting = (tab: string, setting = ''): void => router.navigate({ pathname: '/settings', params: { tab, setting, at: String(++asked) } });

/** The settings' tabs, and each setting by its title. */
function useSettingJumps(): PaletteCommand[] {
  const tabs = settingsTabs(useSettingsCaps(), useGlobalSettings().data);
  const { entries } = useSettingsEntries(tabs);
  return [...tabs.map((tab) => command(`settings:${tab.key}`, `Go to settings ${tab.label}`, 'Settings', () => goToSetting(tab.key))), ...entries.map((entry) => command(`setting:${entry.tab}:${entry.id}`, `Setting: ${entry.title}`, 'Settings', () => goToSetting(entry.tab, entry.id)))];
}

/** The commands that mean something on a device. */
function useCommands(): PaletteCommand[] {
  const newUntitled = useNewUntitled();
  const canSend = useCapability('send-notification');
  const hasVoice = useCapability('get-voice');
  const hasAgents = useCapability('get-agents');
  const canAskAgent = useCapability('prepare-agent-ask');
  const actions = useActionCommands();
  const away = useAwayCommands();
  return [
    command('new', 'New session', 'App', () => router.push('/new'), ['⌘N', 'Ctrl+N']),
    ...(hasAgents ? [command('app:agents', 'Agents', 'App', () => router.push(agentsHref))] : []),
    ...(canAskAgent ? [command('app:ask', 'Ask an agent', 'App', () => openAsk())] : []),
    ...actions,
    ...away,
    command('app:untitled', 'New untitled file', 'App', newUntitled),
    command('app:pair', 'Add a computer', 'App', () => router.push('/pair')),
    command('app:confirmations', 'Waiting for you', 'App', () => router.push('/confirmations')),
    ...(hasVoice ? [command('app:voice', 'Voice: its plan', 'App', () => router.push('/voice' as Href))] : []),
    ...(canSend ? [command('app:send', 'Send to a device', 'App', () => useCenterDialogs.getState().openSend())] : []),
    ...(router.canGoBack() ? [command('back', 'Back', 'App', () => router.back(), ['⌘[', 'Alt+Left'])] : []),
  ];
}

/** The places it goes to by name: the app's tabs, the tabs of the project in front, projects, settings, open sessions. */
function useJumps(sessions: PaletteCommand[]): PaletteCommand[] {
  const appTabs = useAppTabs();
  const hasPlans = useCapability('get-plans');
  const page = usePalette((s) => s.page);
  const projects = useProjectTree().data?.projects ?? [];
  const settings = useSettingJumps();
  const agents = useAgentJumps();
  return [
    ...(page?.tabs.map((tab) => command(`tab:${tab.key}`, `Go to tab ${tab.label}`, 'Project', () => page.select(tab.key))) ?? []),
    // Two pages with no icon of their own where the strip is, or in the phone's bar.
    ...(ON_COMPUTER ? [] : [command('page:needs', 'Go to Needs you', 'App', () => router.navigate('/needs' as Href))]),
    ...(hasPlans ? [command('page:plans', 'Go to Plans', 'App', () => router.navigate('/plans'))] : []),
    ...appTabs.map((tab) => command(`page:${tab.name}`, `Go to ${tab.label}`, 'App', () => router.navigate(tab.name === 'index' ? '/' : `/${tab.name as 'projects'}`), tab.name === 'settings' ? ['⌘,', 'Ctrl+,'] : undefined)),
    ...projects.map((project) => command(`project:${project.id}`, `Go to project ${project.name}`, 'Projects', () => router.push({ pathname: '/project/[id]', params: { id: project.id } }))),
    ...projects.map((project) => command(`new:${project.id}`, `New session in ${project.name}`, 'Projects', () => router.push({ pathname: '/new', params: { projectId: project.id } }))),
    ...agents,
    ...settings,
    ...sessions.map((session) => ({ ...session, label: `Go to session ${session.label}` })),
  ];
}

/** What the project in front and the screen in front do: Git, its files, the open file. */
function useHere(): PaletteCommand[] {
  const page = usePalette((s) => s.page);
  const git = page?.projectId && page.tabs.some((tab) => tab.key === 'git') ? gitCommands({ id: page.projectId, select: page.select }) : [];
  // Read once, as the palette opens: the box itself does not change what is in front.
  const [screen] = useState(commandsHere);
  return [...screen, ...git];
}

export function usePaletteCommands() {
  const sessions = useOpenSessions();
  const here = useHere();
  return { commands: [...here, ...useCommands()], jumps: useJumps(sessions), sessions };
}
