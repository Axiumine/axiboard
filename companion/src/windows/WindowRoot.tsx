// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import '@/remote/random';

import { QueryClientProvider } from '@tanstack/react-query';
import { StatusBar } from 'expo-status-bar';
import { useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { GestureHandlerRootView } from 'react-native-gesture-handler';
import { KeyboardProvider } from 'react-native-keyboard-controller';
import { SafeAreaProvider } from 'react-native-safe-area-context';

import NotificationsScreen from '@/app/(tabs)/notifications';
import ProcessesScreen from '@/app/(tabs)/processes';
import StatsScreen from '@/app/(tabs)/stats';
import { useReloadHold } from '@/app-theme/holds';
import { CommandsWindow } from '@/components/composer/CommandsWindow';
import { GitChanges } from '@/components/git/GitChanges';
import { NoteEditor } from '@/components/notes/NoteEditor';
import { NotificationDialogs, SendHeaderButton } from '@/components/notifications/NotificationDialogs';
import { PullRequestWebPage } from '@/components/pulls/PullRequestWebPage';
import { afterOverview } from '@/overview/edit/leave';
import { useProject } from '@/projects/queries';
import { queryClient } from '@/remote/query';
import { useSessionTitle } from '@/sessions/titles';
import { ON_COMPUTER } from '@/shell/words';
import { colors, statusBarStyle } from '@/theme';
import { ProjectWindow } from '@/windows/ProjectWindow';
import { SessionWindow } from '@/windows/SessionWindow';
import CompareFilesScreen from '@/app/compare-files';
import DiffScreen from '@/app/diff';
import FileScreen from '@/app/file';
import FileDiffScreen from '@/app/file-diff';
import { isPage, parseWindowSpec, windowTitle, type WindowSpec, type WindowTab } from '@/windows/window-spec';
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
  const { project } = useProject(spec.kind === 'project' || spec.kind === 'note' ? spec.projectId : undefined);
  const sessionName = useSessionTitle(spec.kind === 'session' ? spec.sessionId : undefined);
  // A project's window can change tab in place: the one it was opened with is where it starts.
  const [tab, setTab] = useState<WindowTab>(spec.kind === 'project' ? spec.tab : 'overview');
  const showTab = (next: WindowTab) => {
    if (spec.kind === 'project' && next !== 'overview') afterOverview(spec.projectId, () => setTab(next));
    else setTab(next);
  };
  const shown: WindowSpec = spec.kind === 'project' ? { ...spec, tab } : spec;
  const title = windowTitle(shown, spec.kind === 'session' ? sessionName : project?.name);
  return (
    <WindowFrame title={title}>
      <WindowNavigation title={title} bare={spec.kind === 'session'} params={isPage(spec) ? spec.params : undefined} tabs={spec.kind === 'project' ? <WindowTabs projectId={spec.projectId} active={tab} onChange={showTab} /> : undefined} action={spec.kind === 'notifications' ? <SendHeaderButton /> : undefined}>
        <View style={styles.fill}>
          {spec.kind === 'project' ? <ProjectWindow projectId={spec.projectId} tab={tab} onTab={showTab} /> : null}
          {spec.kind === 'note' ? <NoteEditor projectId={spec.projectId} /> : null}
          {spec.kind === 'stats' ? <StatsScreen /> : null}
          {spec.kind === 'processes' ? <ProcessesScreen /> : null}
          {/* On a computer this page is apart and has its own dialogs; elsewhere the app's one draws them. */}
          {spec.kind === 'notifications' ? (
            <>
              <NotificationsScreen />
              {ON_COMPUTER ? <NotificationDialogs /> : null}
            </>
          ) : null}
          {spec.kind === 'web' ? <PullRequestWebPage url={spec.url} /> : null}
          {spec.kind === 'file' ? <FileScreen /> : null}
          {spec.kind === 'file-diff' ? <FileDiffScreen /> : null}
          {spec.kind === 'diff' ? <DiffScreen /> : null}
          {spec.kind === 'compare-files' ? <CompareFilesScreen /> : null}
          {spec.kind === 'git-changes' ? <GitChanges projectId={spec.projectId} folder={spec.folder} /> : null}
          {spec.kind === 'session' ? <SessionWindow sessionId={spec.sessionId} /> : null}
          {spec.kind === 'commands' ? <CommandsWindow sessionId={spec.sessionId} runtime={spec.runtime} type={spec.type} /> : null}
        </View>
      </WindowNavigation>
    </WindowFrame>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1, backgroundColor: colors.background },
  empty: { flex: 1, color: colors.textFaint, textAlign: 'center', marginTop: 48, backgroundColor: colors.background },
});
