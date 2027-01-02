// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import '@/remote/random';
import '@/projects/plan-writers';

import { QueryClientProvider } from '@tanstack/react-query';
import { router, type Href } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { useEffect, type ReactNode } from 'react';
import { AppState, StyleSheet, View } from 'react-native';
import { KeyboardProvider, useKeyboardState } from 'react-native-keyboard-controller';

import { ThemeNotice } from '@/app-theme/ThemeNotice';
import { ThemeSync } from '@/app-theme/ThemeSync';
import { ActionShortcuts } from '@/components/agents/actions/ActionShortcuts';
import { useThemeChange } from '@/app-theme/restart';
import { AttentionToast } from '@/components/AttentionToast';
import { ConnectionBanner } from '@/components/ConnectionBanner';
import { ConfirmationBar, useAsking } from '@/components/confirmations/ConfirmationBar';
import { VoiceBar, useVoiceBar } from '@/components/voice/VoiceBar';
import { DemoBar } from '@/components/demo/DemoBar';
import { isDemo } from '@/demo/demo';
import { DownloadBar } from '@/components/files/DownloadBar';
import { NoteFloating } from '@/components/notes/NoteFloating';
import { NotificationDialogs } from '@/components/notifications/NotificationDialogs';
import { PhotoEditor } from '@/components/photos/PhotoEditor';
import { SyncBar } from '@/components/SyncBar';
import { useDownload } from '@/files/download';
import { localFileHref, openedRecently } from '@/files/incoming';
import { AppStack as Stack } from '@/layout/AppStack';
import { BottomInsetTaken } from '@/layout/bottomInset';
import { ListOver } from '@/computer/ListOver';
import { SidebarDivider } from '@/layout/SidebarDivider';
import { useDisplaySize } from '@/layout/size';
import { useSideRoom } from '@/layout/sideRoom';
import { isDuoModel } from '@/layout/hinge';
import { onFront } from '@/notifications/front';
import { CommandPalette } from '@/palette/Palette';
import { NotificationTaps } from '@/notifications/NotificationTaps';
import { queryClient } from '@/remote/query';
import { ShareReceiver } from '@/share/ShareReceiver';
import { ShellCommands } from '@/shell/ShellCommands';
import { StatusBar as ComputerStatusBar, useStatusBarShown } from '@/computer/StatusBar';
import { ON_COMPUTER } from '@/shell/words';
import { useConnection } from '@/store/connection';
import { useDonateUsage } from '@/store/donate';
import { chrome, colors, statusBarStyle } from '@/theme';
import { takeLaunchDocument } from '../../modules/axiboard-documents';

export default function RootLayout() {
  // The time of use that brings back the donation box of the Projects tab.
  useDonateUsage();
  useEffect(() => {
    useConnection.getState().init();
    // iOS drops the socket in the background; reconnect as soon as the app is back.
    const subscription = AppState.addEventListener('change', (state) => {
      if (state === 'active') useConnection.getState().reconnect();
    });
    const stop = onFront((front) => useConnection.getState().setForeground(front));
    return () => {
      subscription.remove();
      stop();
    };
  }, []);
  // A cold start from another app's "Open with": the router can give up on the file
  // (it waits 150 ms for it); if no local file screen opened it, it opens here.
  useEffect(() => {
    const timer = setTimeout(() => {
      const document = takeLaunchDocument();
      if (document && !openedRecently(document.uri, Date.now())) router.push(localFileHref(document.uri) as Href);
    }, 1500);
    return () => clearTimeout(timer);
  }, []);

  // A change of Android's display size keeps the activity, but switches, fields and icons keep the sizes they were made
  // with: the screens are drawn anew, and the router keeps the ones that are open.
  const displaySize = useDisplaySize();

  return (
    // Keyboard height and movement, for screens that keep a field above the keyboard.
    <KeyboardProvider>
      <QueryClientProvider client={queryClient}>
        <StatusBar style={statusBarStyle} />
        <WithDownloadBar key={displaySize}>
          <Stack
            screenOptions={{
              // The line under a header drawn in JavaScript (a computer's) is light unless told.
              headerStyle: { backgroundColor: chrome.header.background, ...(ON_COMPUTER ? { borderBottomColor: colors.border } : {}) },
              // On a phone the line of the computer comes under it, with an edge of its own.
              ...(ON_COMPUTER ? {} : { headerShadowVisible: false }),
              headerTintColor: chrome.header.text,
              headerTitleStyle: { color: chrome.header.text },
              contentStyle: { backgroundColor: colors.background },
            }}
          >
            <Stack.Screen name="(tabs)" options={{ headerShown: false, title: 'Back' }} />
            <Stack.Screen name="pair" options={{ title: 'Pair with a computer' }} />
            <Stack.Screen name="task-log" options={{ title: 'Task' }} />
            <Stack.Screen name="first-steps" options={{ title: 'Set up Axiboard' }} />
            <Stack.Screen name="computer-log" options={{ title: 'Log of the computer' }} />
            <Stack.Screen name="tasks" options={{ title: 'Tasks' }} />
            <Stack.Screen name="new-project" options={{ title: 'New project' }} />
            <Stack.Screen name="new" options={{ title: 'New session' }} />
            <Stack.Screen name="confirmations" options={{ title: 'Waiting for you' }} />
            <Stack.Screen name="voice" options={{ title: 'Voice' }} />
            <Stack.Screen name="knowledge/map" options={{ title: 'Code map' }} />
            <Stack.Screen name="knowledge/lens" options={{ title: 'Lens' }} />
            <Stack.Screen name="agents/index" options={{ title: 'Agents' }} />
            <Stack.Screen name="agents/[id]" options={{ title: 'Agent' }} />
            <Stack.Screen name="agents/new" options={{ title: 'New agent' }} />
            <Stack.Screen name="agents/ask" options={{ title: 'Ask an agent' }} />
            <Stack.Screen name="agents/learn" options={{ title: 'Learn' }} />
            <Stack.Screen name="agents/import" options={{ title: 'Import an agent' }} />
            <Stack.Screen name="agents/import-json" options={{ title: 'Import agents and squads' }} />
            <Stack.Screen name="agents/squads" options={{ title: 'Agents & Squads' }} />
            <Stack.Screen name="agents/squad" options={{ title: 'Squad' }} />
            <Stack.Screen name="agents/export" options={{ title: 'Export the agent' }} />
            <Stack.Screen name="agents/duel" options={{ title: 'Try with two agents' }} />
            <Stack.Screen name="agents/duel-compare" options={{ title: 'Compare the two tries' }} />
            <Stack.Screen name="agents/review" options={{ title: 'Review' }} />
            <Stack.Screen name="agents/branch" options={{ title: 'Branch check' }} />
            <Stack.Screen name="agents/who-changed" options={{ title: 'Who changed it' }} />
            <Stack.Screen name="agents/hand-over" options={{ title: 'Hand over tonight' }} />
            <Stack.Screen name="agents/unattended" options={{ title: 'While you are away' }} />
            <Stack.Screen name="new-squad" options={{ title: 'New squad' }} />
            <Stack.Screen name="genui" options={{ title: 'Interface' }} />
            <Stack.Screen name="squad-messages" options={{ title: 'Squad messages' }} />
            <Stack.Screen name="agent-setup" options={{ title: 'Agent setup changes' }} />
            <Stack.Screen name="session/[id]" options={{ title: 'Session' }} />
            <Stack.Screen name="project/[id]/index" options={{ title: 'Project' }} />
            <Stack.Screen name="session-map" options={{ title: 'Session map', headerShown: false }} />
            <Stack.Screen name="folders" options={{ title: 'Choose a folder' }} />
            <Stack.Screen name="folder-settings" options={{ title: 'Folder settings' }} />
            <Stack.Screen name="files" options={{ title: 'Files' }} />
            <Stack.Screen name="file" options={{ title: 'File' }} />
            <Stack.Screen name="local-file" options={{ title: 'File' }} />
            <Stack.Screen name="compare-files" options={{ title: 'Compare' }} />
            <Stack.Screen name="knowledge/file" options={{ title: 'Symbols' }} />
            <Stack.Screen name="go-to-file" options={{ title: 'Go to file' }} />
            <Stack.Screen name="untitled" options={{ title: 'Untitled' }} />
            <Stack.Screen name="timeline" options={{ title: 'Timeline' }} />
            <Stack.Screen name="file-diff" options={{ title: 'Change' }} />
            <Stack.Screen name="file-at-revision" options={{ title: 'File' }} />
            <Stack.Screen name="schedule" options={{ title: 'Schedule' }} />
            <Stack.Screen name="schedules" options={{ title: 'Schedules' }} />
            <Stack.Screen name="prompt-improver-template" options={{ title: 'Improver prompt' }} />
            <Stack.Screen name="git" options={{ title: 'Git' }} />
            <Stack.Screen name="diff" options={{ title: 'Diff' }} />
            <Stack.Screen name="graph" options={{ title: 'Git Graph' }} />
            <Stack.Screen name="knowledge/symbol" options={{ title: 'Symbol' }} />
            <Stack.Screen name="compare" options={{ title: 'Compare' }} />
            {/* On a Duo the diff is the other screen of the pair: it must be there at once, not slide in over the table. */}
            <Stack.Screen name="compare-diff" options={{ title: 'Compare', ...(isDuoModel() ? { animation: 'none' as const } : {}) }} />
            <Stack.Screen name="installers" options={{ title: 'Installers' }} />
            <Stack.Screen name="licenses/index" options={{ title: 'Licenses' }} />
            <Stack.Screen name="licenses/[index]" options={{ title: 'License' }} />
            <Stack.Screen name="worktrees/new" options={{ title: 'New worktree' }} />
            <Stack.Screen name="worktrees/remove" options={{ title: 'Remove worktree' }} />
            <Stack.Screen name="worktrees/merged" options={{ title: 'Remove merged' }} />
            <Stack.Screen name="worktrees/remove-many" options={{ title: 'Remove worktrees' }} />
            <Stack.Screen name="worktrees/settings" options={{ title: 'Worktree settings' }} />
            <Stack.Screen name="worktrees/folder" options={{ title: 'Worktree folder' }} />
            <Stack.Screen name="worktrees/changes" options={{ title: 'Uncommitted and unpushed' }} />
            <Stack.Screen name="pulls/merge" options={{ title: 'Merge pull request' }} />
            <Stack.Screen name="pulls/[number]" options={{ title: 'Pull request' }} />
            <Stack.Screen name="pulls/edit" options={{ title: 'Comment' }} />
            <Stack.Screen name="pulls/conflicts" options={{ title: 'Conflicts' }} />
            <Stack.Screen name="pulls/base" options={{ title: 'Change base' }} />
            <Stack.Screen name="pulls/review" options={{ title: 'Review' }} />
            <Stack.Screen name="pulls/side" options={{ title: 'Sidebar' }} />
            {/* A pull request's page on GitHub: over the tab (Open here), or on a screen of its own. */}
            <Stack.Screen name="pulls/web" options={{ title: 'Pull request', presentation: 'modal' }} />
            <Stack.Screen name="pulls/web-full" options={{ title: 'Pull request' }} />
            {/* GitHub Actions: a run, a job, Run workflow, a review, Management, a workflow file. */}
            <Stack.Screen name="actions/run/[id]" options={{ title: 'Workflow run' }} />
            <Stack.Screen name="actions/job/[id]" options={{ title: 'Job' }} />
            <Stack.Screen name="actions/dispatch" options={{ title: 'Run workflow' }} />
            <Stack.Screen name="actions/review" options={{ title: 'Review deployments' }} />
            <Stack.Screen name="actions/pending" options={{ title: 'Pending jobs' }} />
            <Stack.Screen name="actions/caches" options={{ title: 'Caches' }} />
            <Stack.Screen name="actions/runners" options={{ title: 'Runners' }} />
            <Stack.Screen name="actions/deployments" options={{ title: 'Deployments' }} />
            <Stack.Screen name="actions/file" options={{ title: 'Workflow file' }} />
            {/* An issue of GitHub, and a comment on it; then GitLab's pages. */}
            <Stack.Screen name="issues/[number]" options={{ title: 'Issue' }} />
            <Stack.Screen name="issues/write" options={{ title: 'Comment' }} />
            <Stack.Screen name="gitlab/mr/[iid]" options={{ title: 'Merge request' }} />
            <Stack.Screen name="gitlab/issue/[number]" options={{ title: 'Issue' }} />
            <Stack.Screen name="gitlab/pipeline/[id]" options={{ title: 'Pipeline' }} />
            <Stack.Screen name="gitlab/job/[id]" options={{ title: 'Job' }} />
            <Stack.Screen name="gitlab/write" options={{ title: 'Comment' }} />
            <Stack.Screen name="gitlab/run" options={{ title: 'Run pipeline' }} />
            <Stack.Screen name="gitlab/schedules" options={{ title: 'Schedules' }} />
            <Stack.Screen name="gitlab/schedule" options={{ title: 'Schedule' }} />
            <Stack.Screen name="gitlab/manage" options={{ title: 'Manage' }} />
            <Stack.Screen name="gitlab/ci" options={{ title: 'CI/CD file' }} />
          </Stack>
          <SidebarDivider />
          <ListOver />
        </WithDownloadBar>
        <NotificationTaps />
        {/* What another app shares opens New session. */}
        <ShareReceiver />
        {/* Axiboard Remote's menu, links and notifications; nothing on a phone. */}
        <ShellCommands />
        {/* The keys of the agents' actions, on a computer. */}
        <ActionShortcuts />
        {/* A session's alert while the app is open and the system may not show notifications. */}
        {/* After the screens: it navigates once they are there. */}
        <ThemeSync />
        <AttentionToast />
        <SyncBar />
        {/* Over every screen, and kept through navigation. */}
        <NoteFloating />
        {/* Send, and what another device sent: from the Notifications tab, the bell or a system notification. */}
        <NotificationDialogs />
        {/* The command palette: from a keyboard's Ctrl+Shift+P (Cmd+Shift+P) or the Sessions tab's button. */}
        <CommandPalette />
        {/* A photo on its way to a session, cropped and drawn on first. */}
        <PhotoEditor />
      </QueryClientProvider>
    </KeyboardProvider>
  );
}

/**
 * The screens, and under them the voice's plan, the questions of sessions, the download bar while a file comes down from
 * the computer or goes up to it, whatever screen is open, and the notice of a
 * new theme that waits for a restart. Last, on a computer and on DeX, the
 * status bar. Not while typing: the keyboard covers
 * that part of the window, and the composer must sit right on it.
 */
function WithDownloadBar({ children }: { children: ReactNode }) {
  const downloading = useDownload((s) => !!s.current);
  const waiting = useThemeChange((s) => !!s.waiting?.said);
  const typing = useKeyboardState((s) => s.isVisible);
  const shown = downloading && !typing;
  const notice = waiting && !typing;
  const count = useAsking();
  const asking = count > 0 && !typing;
  const voice = useVoiceBar();
  const telling = voice !== null && !typing;
  const status = useStatusBarShown() && !typing;
  const demo = useConnection((s) => isDemo(s.desktop)) && !typing;
  // The demo's bar is the lowest: it takes the edge of the screen from the bars above it.
  const below = shown || notice || asking || demo;
  const sides = useSideRoom();
  return (
    <View style={[styles.screens, sides]}>
      {ON_COMPUTER ? <ConnectionBanner wholeWindow /> : null}
      <BottomInsetTaken taken={shown || notice || asking || telling || status || demo}>
        <View style={styles.screens}>{children}</View>
      </BottomInsetTaken>
      <BottomInsetTaken taken={status}>
        {telling ? <VoiceBar text={voice} atBottom={!below} /> : null}
        {asking ? <ConfirmationBar count={count} atBottom={!shown && !notice && !demo} /> : null}
        {notice ? <ThemeNotice atBottom={!shown && !demo} /> : null}
        {shown ? <DownloadBar /> : null}
        {demo ? <DemoBar /> : null}
      </BottomInsetTaken>
      {status ? <ComputerStatusBar /> : null}
    </View>
  );
}

const styles = StyleSheet.create({
  screens: { flex: 1, backgroundColor: colors.background },
});
