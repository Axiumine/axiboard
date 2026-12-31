// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { router, type Href } from 'expo-router';
import { useMemo } from 'react';

import { useAppTabs } from '@/components/AppTabBar';
import { useSettingsEntries } from '@/components/settings/SettingsSearch';
import { useCenterDialogs } from '@/notifications/dialogs';
import { openSessionFromTabs } from '@/projects/open-session';
import { useProjectTree } from '@/projects/queries';
import { useGlobalSettings } from '@/settings/queries';
import { settingsTabs } from '@/settings/tabs';
import { sessionTitle } from '@/sessions/model';
import { useListData } from '@/sessions/useListData';
import { useCapability } from '@/store/connection';
import { usePalette } from './store';

export type PaletteCommand = { id: string; label: string; group: string; run: () => void };

const command = (id: string, label: string, group: string, run: () => void): PaletteCommand => ({ id, label, group, run });

/** The open sessions by their names: what `>!` lists. */
function useOpenSessions(): PaletteCommand[] {
  const { sessions, facts } = useListData(false);
  return useMemo(
    () =>
      sessions.flatMap((session) => {
        const state = facts.live[session.sessionId];
        if (!state || state.exited) return [];
        return [command(`session:${session.sessionId}`, sessionTitle(session), 'Sessions', () => openSessionFromTabs(undefined, session, null))];
      }),
    [sessions, facts.live],
  );
}

/** One asking told from the next, for the screen that hears it. */
let asked = 0;
const goToSetting = (tab: string, setting = ''): void => router.navigate({ pathname: '/settings', params: { tab, setting, at: String(++asked) } });

/** The settings' tabs, and each setting by its title. */
function useSettingJumps(): PaletteCommand[] {
  const global = useCapability('get-global-settings');
  const knowledge = useCapability('get-knowledge-config');
  const improver = useCapability('get-prompt-improver-settings');
  const tabs = settingsTabs({ global, knowledge, improver }, useGlobalSettings().data);
  const { entries } = useSettingsEntries(tabs);
  return [...tabs.map((tab) => command(`settings:${tab.key}`, `Go to settings ${tab.label}`, 'Settings', () => goToSetting(tab.key))), ...entries.map((entry) => command(`setting:${entry.tab}:${entry.id}`, `Setting: ${entry.title}`, 'Settings', () => goToSetting(entry.tab, entry.id)))];
}

/** The commands that mean something on a device. */
function useCommands(): PaletteCommand[] {
  const canSend = useCapability('send-notification');
  const hasVoice = useCapability('get-voice');
  const hasAgents = useCapability('get-agents');
  return [
    command('new', 'New session', 'App', () => router.push('/new')),
    ...(hasAgents ? [command('app:agents', 'Agents', 'App', () => router.push('/agents'))] : []),
    command('app:pair', 'Add a computer', 'App', () => router.push('/pair')),
    command('app:confirmations', 'Waiting for you', 'App', () => router.push('/confirmations')),
    ...(hasVoice ? [command('app:voice', 'Voice: its plan', 'App', () => router.push('/voice' as Href))] : []),
    ...(canSend ? [command('app:send', 'Send to a device', 'App', () => useCenterDialogs.getState().openSend())] : []),
    ...(router.canGoBack() ? [command('back', 'Back', 'App', () => router.back())] : []),
  ];
}

/** The places it goes to by name: the app's tabs, the tabs of the project in front, projects, settings, open sessions. */
function useJumps(sessions: PaletteCommand[]): PaletteCommand[] {
  const appTabs = useAppTabs();
  const page = usePalette((s) => s.page);
  const projects = useProjectTree().data?.projects ?? [];
  const settings = useSettingJumps();
  return [
    ...(page?.tabs.map((tab) => command(`tab:${tab.key}`, `Go to tab ${tab.label}`, 'Project', () => page.select(tab.key))) ?? []),
    ...appTabs.map((tab) => command(`page:${tab.name}`, `Go to ${tab.label}`, 'App', () => router.navigate(tab.name === 'index' ? '/' : `/${tab.name as 'projects'}`))),
    ...projects.map((project) => command(`project:${project.id}`, `Go to project ${project.name}`, 'Projects', () => router.push({ pathname: '/project/[id]', params: { id: project.id } }))),
    ...projects.map((project) => command(`new:${project.id}`, `New session in ${project.name}`, 'Projects', () => router.push({ pathname: '/new', params: { projectId: project.id } }))),
    ...settings,
    ...sessions.map((session) => ({ ...session, label: `Go to session ${session.label}` })),
  ];
}

export function usePaletteCommands() {
  const sessions = useOpenSessions();
  return { commands: useCommands(), jumps: useJumps(sessions), sessions };
}
