// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import '@/remote/random';

import { QueryClientProvider } from '@tanstack/react-query';
import { StatusBar } from 'expo-status-bar';
import type { ComponentType } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { GestureHandlerRootView } from 'react-native-gesture-handler';
import { KeyboardProvider } from 'react-native-keyboard-controller';
import { SafeAreaProvider } from 'react-native-safe-area-context';

import NotificationsScreen from '@/app/(tabs)/notifications';
import ProcessesScreen from '@/app/(tabs)/processes';
import StatsScreen from '@/app/(tabs)/stats';
import { useReloadHold } from '@/app-theme/holds';
import { CommandsWindow } from '@/components/composer/CommandsWindow';
import { ImproveWindow } from '@/components/composer/ImproveWindow';
import { GitChanges } from '@/components/git/GitChanges';
import { NoteEditor } from '@/components/notes/NoteEditor';
import { NotificationDialogs, SendHeaderButton } from '@/components/notifications/NotificationDialogs';
import { PullRequestWebPage } from '@/components/pulls/PullRequestWebPage';
import { useHeldTab } from '@/components/project/useHeldTab';
import { SessionMapScreen } from '@/components/session-map/SessionMapScreen';
import { VoiceScreen } from '@/components/voice/VoiceScreen';
import { projectSessions } from '@/projects/model';
import { useProject } from '@/projects/queries';
import { queryClient } from '@/remote/query';
import { useSessionTitle } from '@/sessions/titles';
import { ON_COMPUTER } from '@/shell/words';
import { colors, statusBarStyle } from '@/theme';
import { ProjectWindow } from '@/windows/ProjectWindow';
import { SessionWindow } from '@/windows/SessionWindow';
import { SidebarWindow } from '@/windows/SidebarWindow';
import CompareScreen from '@/app/compare';
import CompareDiffScreen from '@/app/compare-diff';
import CompareFilesScreen from '@/app/compare-files';
import DiffScreen from '@/app/diff';
import FileScreen from '@/app/file';
import FileAtRevisionScreen from '@/app/file-at-revision';
import FileDiffScreen from '@/app/file-diff';
import UntitledScreen from '@/app/untitled';
import { isPage, parseWindowSpec, windowTitle, type PageKind, type WindowSpec } from '@/windows/window-spec';
import { WindowFrame } from '@/windows/WindowFrame';
import { WindowNavigation } from '@/windows/WindowNavigation';
import { WindowTabs } from '@/windows/WindowTabs';

/**
 * The root of a window of its own (modules/axiboard-window's
 * WindowActivity), registered as "window" beside Expo Router's "main". It
 * runs on the same JavaScript and the same connection as the main window,
 * so it shares its queries and live state, and costs only its views.
 */
export function WindowRoot({ window }: { window?: string }) {
  const spec = parseWindowSpec(window);
  return (
    <GestureHandlerRootView style={styles.fill}>
      <SafeAreaProvider>
        <KeyboardProvider>
          <QueryClientProvider client={queryClient}>
            <StatusBar style={statusBarStyle} />
            {spec ? <Window spec={spec} /> : <Text style={styles.empty}>Nothing to show here.</Text>}
          </QueryClientProvider>
        </KeyboardProvider>
      </SafeAreaProvider>
    </GestureHandlerRootView>
  );
}

function Window({ spec }: { spec: WindowSpec }) {
  // A restart for a new theme would put the window back to where it opened. On a computer it is a page apart, which the main one's restart leaves alone.
  useReloadHold(!ON_COMPUTER);
  return spec.kind === 'project' ? <ProjectPlace spec={spec} /> : <Place spec={spec} />;
}

/** A project, whose window can change tab in place: the one it was opened with is where it starts. */
function ProjectPlace({ spec }: { spec: Extract<WindowSpec, { kind: 'project' }> }) {
  const { projectId, file } = spec;
  const { project } = useProject(projectId);
  const nav = useHeldTab(projectId, !!project && projectSessions(project).length > 0, spec);
  const title = windowTitle({ ...spec, tab: nav.tab }, project?.name);
  return (
    <WindowFrame title={title}>
      <WindowNavigation title={title} tabs={<WindowTabs projectId={projectId} hasSessions={nav.hasSessions} active={nav.tab} onChange={nav.selectTab} />}>
        <View style={styles.fill}>
          <ProjectWindow projectId={projectId} nav={nav} file={file} />
        </View>
      </WindowNavigation>
    </WindowFrame>
  );
}

/** What has a header of its own: the window adds none. */
const BARE: readonly WindowSpec['kind'][] = ['session', 'session-map', 'sidebar'];

function Place({ spec }: { spec: Exclude<WindowSpec, { kind: 'project' }> }) {
  const { project } = useProject(spec.kind === 'note' ? spec.projectId : undefined);
  const isOfSession = spec.kind === 'session' || spec.kind === 'prompt-improver';
  const sessionName = useSessionTitle(isOfSession ? spec.sessionId : undefined);
  const title = windowTitle(spec, isOfSession ? sessionName : project?.name);
  return (
    <WindowFrame title={title}>
      <WindowNavigation title={title} bare={BARE.includes(spec.kind)} params={isPage(spec) ? spec.params : undefined} action={spec.kind === 'notifications' ? <SendHeaderButton /> : undefined}>
        <View style={styles.fill}>
          <Shown spec={spec} />
        </View>
      </WindowNavigation>
    </WindowFrame>
  );
}

const SCREENS: Readonly<Record<PageKind, ComponentType>> = {
  file: FileScreen,
  'file-diff': FileDiffScreen,
  diff: DiffScreen,
  'compare-files': CompareFilesScreen,
  'file-at-revision': FileAtRevisionScreen,
  compare: CompareScreen,
  'compare-diff': CompareDiffScreen,
  untitled: UntitledScreen,
};

function Shown({ spec }: { spec: Exclude<WindowSpec, { kind: 'project' }> }) {
  if (isPage(spec)) {
    const Screen = SCREENS[spec.kind];
    return <Screen />;
  }
  switch (spec.kind) {
    case 'note':
      return <NoteEditor projectId={spec.projectId} />;
    case 'stats':
      return <StatsScreen />;
    case 'processes':
      return <ProcessesScreen />;
    case 'notifications':
      // On a computer this page is apart and has its own dialogs; elsewhere the app's one draws them.
      return (
        <>
          <NotificationsScreen />
          {ON_COMPUTER ? <NotificationDialogs /> : null}
        </>
      );
    case 'session-map':
      return <SessionMapScreen />;
    case 'voice':
      return <VoiceScreen />;
    case 'sidebar':
      return <SidebarWindow />;
    case 'web':
      return <PullRequestWebPage url={spec.url} />;
    case 'git-changes':
      return <GitChanges projectId={spec.projectId} folder={spec.folder} />;
    case 'session':
      return <SessionWindow sessionId={spec.sessionId} />;
    case 'prompt-improver':
      return <ImproveWindow sessionId={spec.sessionId} draftId={spec.draftId} runtime={spec.runtime} />;
    case 'commands':
      return <CommandsWindow sessionId={spec.sessionId} runtime={spec.runtime} type={spec.type} />;
  }
}

const styles = StyleSheet.create({
  fill: { flex: 1, backgroundColor: colors.background },
  empty: { flex: 1, color: colors.textFaint, textAlign: 'center', marginTop: 48, backgroundColor: colors.background },
});
