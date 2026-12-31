// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { router, Stack, useLocalSearchParams } from 'expo-router';
import { useCallback, useMemo, useState, type ReactNode } from 'react';
import Ionicons from '@expo/vector-icons/Ionicons';
import { ActivityIndicator, Alert, Pressable, StyleSheet, Text, View } from 'react-native';

import { HeaderButton } from '@/components/HeaderButton';
import { FolderChips } from '@/components/project/FolderChips';
import type { Rename } from '@/components/project/actions';
import { ProjectActions } from '@/components/project/ProjectActions';
import { ProjectBar } from '@/components/project/ProjectBar';
import { ProjectTabBar } from '@/components/project/ProjectTabBar';
import { SwipeTabs } from '@/components/project/SwipeTabs';
import { FilesTab } from '@/components/project/tabs/FilesTab';
import { GitTab, HgTab } from '@/components/project/tabs/GitTab';
import { ActivityTab } from '@/components/project/tabs/ActivityTab';
import { FactoryTab } from '@/components/project/tabs/FactoryTab';
import { KnowledgeTab } from '@/components/project/tabs/KnowledgeTab';
import { EnvTab } from '@/components/project/tabs/EnvTab';
import { folderChips } from '@/files/model';
import { useGitInfo } from '@/git/info-query';
import { useProjectVcs } from '@/git/vcs';
import { waitingMeta } from '@/factory/jobs-model';
import { activityShown } from '@/activity/model';
import { useActivitySettings, useActivitySupported } from '@/activity/queries';
import { useFactoryState, useFactorySupported } from '@/factory/queries';
import { useKnowledgeSupported } from '@/knowledge/queries';
import { useEnvSupported } from '@/env/queries';
import { queueMeta } from '@/merge-queue/model';
import { useMergeQueue, useMergeQueueSupported } from '@/merge-queue/queries';
import { OverviewTab } from '@/components/project/tabs/OverviewTab';
import { PlanTab } from '@/components/project/tabs/PlanTab';
import { QueueTab } from '@/components/project/tabs/QueueTab';
import { SessionTab } from '@/components/project/tabs/SessionTab';
import { SettingsTab } from '@/components/project/tabs/SettingsTab';
import { STATE_COLORS } from '@/components/SessionRow';
import { OverviewPage } from '@/components/sessions/OverviewPage';
import { SessionsSwitchBar } from '@/components/sessions/SessionsSwitchBar';
import { SessionList } from '@/components/sessions/SessionList';
import { useCardsPage } from '@/components/sessions/useCardsPage';
import { useProjectTab } from '@/components/project/useProjectTab';
import { RenamePrompt } from '@/components/project/RenamePrompt';
import { Sheet } from '@/components/Sheet';
import { openNote } from '@/notes/panel';
import { dropEdit } from '@/overview/edit/open-edits';
import { useEditHold } from '@/overview/edit/useEditHold';
import { useProjectVisit } from '@/overview/visit';
import { projectSessions } from '@/projects/model';
import { PROJECT_TABS, planTabMeta, shownTab, vcsTabShown, type ProjectTab } from '@/projects/tabs';
import { ProjectSessionContext } from '@/projects/open-session';
import { act, useMinute, useProject, useProjectPlan } from '@/projects/queries';
import { rowState } from '@/sessions/model';
import { isLive } from '@/sessions/search-stop';
import { ProjectHeader } from '@/computer/ProjectHeader';
import { ON_COMPUTER } from '@/shell/words';
import { useHinge } from '@/layout/hinge';
import { usePaletteTabs } from '@/palette/store';
import { useConnection } from '@/store/connection';
import { useOpeningView } from '@/sessions/session-view';
import { colors } from '@/theme';
import { openWindow, useCanOpenWindows } from '@/windows/open';
import { WINDOW_TABS } from '@/windows/window-spec';
import type { RemoteMethod } from '@axiboard/shared/remote/contract';

/**
 * One project, on the desktop's tabs: Overview, Sessions, Plan, Todos, Files, Git
 * (Changes, History, Worktrees), Mercurial and Settings, Git and Mercurial each when the project has one. A session opened in the project
 * shows on the Sessions tab, under the project's header and tabs; the same tab
 * has the cards of all its sessions. A sideways
 * swipe goes to the tab next to the open one (SwipeTabs).
 */
export default function ProjectScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const { project, isLoading, refetch } = useProject(id);
  const plan = useProjectPlan(id);
  const now = useMinute();
  const running = useConnection((s) => !!project && projectSessions(project).some((x) => isLive(s.live[x.sessionId])));
  const nav = useProjectTab(id, running);
  const canPopOut = useCanOpenWindows();
  // Beside a sidebar, or a Duo's other screen, the bar is there already.
  const alone = !useHinge() && !ON_COMPUTER;
  const { selectTab, sessionId, hasSessions, mode, showMode } = nav;
  const cards = mode === 'cards';
  const cardsPage = useCardsPage();
  const sessionState = useConnection((s) => (sessionId ? rowState(sessionId, s.live[sessionId], s.notices) : 'idle'));
  // Node Knowledge only when the computer offers it (a desktop older than it does not).
  const knowledge = useKnowledgeSupported();
  // Env too (useEnvSupported), and the software factory (useFactorySupported).
  const env = useEnvSupported();
  const factory = useFactorySupported();
  // The Factory tab's count: the jobs that wait for the user, from the state the tab reads (nothing asked twice).
  const factoryCount = waitingMeta(useFactoryState(id).data);
  // The merge queue when the computer offers it to phones; its tab's count is what waits for the user.
  const queue = useMergeQueueSupported();
  const queueCount = queueMeta(useMergeQueue(id).data);
  // The Activity tab too, unless the project turned off its index or the tab (Settings): not known to be off while the settings are read.
  const activitySupported = useActivitySupported();
  const activitySettings = useActivitySettings(id).data;
  const activity = activitySupported && activityShown(activitySettings);
  // Git and Mercurial each when the project has a repository of theirs.
  const { git, hg } = useProjectVcs(id);
  const tabs = useMemo(
    () => PROJECT_TABS.filter(({ key }) => (key !== 'session' || hasSessions) && (key !== 'factory' || factory) && (key !== 'activity' || activity) && (key !== 'knowledge' || knowledge) && (key !== 'env' || env) && (key !== 'queue' || queue) && vcsTabShown(key, { git, hg })),
    [hasSessions, factory, activity, knowledge, env, queue, git, hg],
  );
  // The tab the bar has: one the computer no longer offers (it went away) shows Overview until it is back.
  const tab = shownTab(tabs, nav.tab);
  const tabKeys = useMemo(() => tabs.map(({ key }) => key), [tabs]);
  useProjectVisit(project ? id : null);
  usePaletteTabs(tabs, selectTab, project ? id : undefined);
  useEditHold(id, tab === 'overview');
  // A tab is built when first visited and kept, so its scroll, sheets and queries survive switching.
  const [visited, setVisited] = useState<ProjectTab[]>([tab]);
  if (!visited.includes(tab)) setVisited([...visited, tab]);

  const [actions, setActions] = useState(false);
  const [folderSheet, setFolderSheet] = useState(false);
  // The header's ⋯ on a session of the Sessions tab: the session's actions (Split screen among them).
  const [sessionActions, setSessionActions] = useState(false);
  // A track's name, from the Overview tab's track sheet.
  const [rename, setRename] = useState<Rename | null>(null);

  const refresh = useCallback(() => Promise.all([refetch(), plan.refetch()]), [refetch, plan]);
  const { remember } = useOpeningView(sessionId ?? '', nav.view, id);
  const plainSession = !!project && projectSessions(project).find((x) => x.sessionId === sessionId)?.type === 'terminal';
  // The folders button's chips: the branch git reports, else the one the project stored (what is cached is enough here).
  const gitInfo = useGitInfo(id, false);
  const chips = useMemo(() => (project ? folderChips(project, gitInfo.data?.repositories) : []), [project, gitInfo.data?.repositories]);
  const run = async (method: RemoteMethod, params: unknown[], after?: () => void) => {
    try {
      await act(method, params);
      after?.();
    } catch (err: any) {
      Alert.alert('That did not work', err.message);
    }
    refresh();
  };

  if (!project) {
    return <View style={styles.center}>{isLoading ? <ActivityIndicator color={colors.accent} /> : <Text style={styles.empty}>This project is gone.</Text>}</View>;
  }

  const meta = { ...planTabMeta(plan.data), ...(factoryCount ? { factory: factoryCount } : {}), ...(queueCount ? { queue: queueCount } : {}) };

  const attachFolder = () => router.push({ pathname: '/folders', params: { projectId: project.id } });

  const bodies: Record<ProjectTab, ReactNode> = {
    overview: <OverviewTab project={project} active={tab === 'overview'} tabs={tabKeys} now={now} run={run} onRename={setRename} onRefresh={refresh} onSelectTab={selectTab} />,
    plan: <PlanTab project={project} part="plan" plan={plan.data} loading={plan.isLoading} onChanged={() => plan.refetch()} onRefresh={refresh} />,
    todos: <PlanTab project={project} part="todos" plan={plan.data} loading={plan.isLoading} onChanged={() => plan.refetch()} onRefresh={refresh} />,
    files: <FilesTab project={project} />,
    git: <GitTab project={project} active={tab === 'git'} />,
    hg: <HgTab project={project} active={tab === 'hg'} />,
    factory: <FactoryTab project={project} active={tab === 'factory'} />,
    activity: <ActivityTab project={project} active={tab === 'activity'} />,
    knowledge: <KnowledgeTab project={project} active={tab === 'knowledge'} />,
    env: <EnvTab project={project} active={tab === 'env'} />,
    queue: <QueueTab project={project} active={tab === 'queue'} />,
    settings: <SettingsTab project={project} now={now} run={run} onSelectTab={selectTab} />,
    session:
      cards || !sessionId ? (
        <View style={styles.pane}>
          <SessionsSwitchBar
            projectId={project.id}
            value="cards"
            only={!sessionId}
            plain={plainSession}
            waiting={sessionState === 'attention'}
            onChange={(next) => {
              if (next === 'cards') return;
              if (!plainSession) remember(next);
              nav.chooseView();
              showMode('session');
            }}
          />
          {cardsPage ? <OverviewPage projectId={project.id} /> : <SessionList projectId={project.id} />}
        </View>
      ) : (
        <SessionTab
          projectId={project.id}
          sessionId={sessionId}
          view={nav.view}
          active={tab === 'session'}
          actionsOpen={sessionActions}
          onCloseActions={() => setSessionActions(false)}
          onProjectActions={() => setActions(true)}
          onSessionChange={nav.openSession}
          onShowCards={() => showMode('cards')}
          onChooseView={nav.chooseView}
          onOpenActions={ON_COMPUTER ? () => setSessionActions(true) : undefined}
        />
      ),
  };

  return (
    <View style={styles.screen}>
      <Stack.Screen
        options={{
          title: project.name,
          // On a computer the page has a header of its own, under here.
          headerShown: !ON_COMPUTER,
          // The name, then the folders button: how many folders are attached, and a sheet with each and its branch.
          headerTitle: ({ children }) => (
            <View style={styles.titleRow}>
              <Text style={styles.title} numberOfLines={1}>
                {children}
              </Text>
              <Pressable onPress={() => setFolderSheet(true)} hitSlop={8} style={({ pressed }) => [styles.foldersButton, pressed && styles.foldersPressed]} accessibilityRole="button" accessibilityLabel={`Folders, ${project.folders.length} attached`}>
                <Ionicons name="folder-outline" size={15} color={colors.textDim} />
                <Text style={styles.foldersCount}>{project.folders.length}</Text>
              </Pressable>
            </View>
          ),
          // The note button is on every tab, beside the ⋯ (the desktop has it beside Tasks).
          headerRight: () => (
            <View style={styles.headerButtons}>
              <HeaderButton
                icon="reader-outline"
                accessibilityLabel="Note"
                onPress={() => {
                  openNote(project.id);
                }}
              />
              {tab === 'session' ? <HeaderButton icon="add" accessibilityLabel="New session" onPress={() => router.push({ pathname: '/new', params: { target: `p:${project.id}` } })} /> : null}
              {tab === 'session' && !cards ? <HeaderButton icon="ellipsis-horizontal" accessibilityLabel="Session actions" onPress={() => setSessionActions(true)} /> : <HeaderButton icon="ellipsis-horizontal" accessibilityLabel="Project actions" onPress={() => setActions(true)} />}
            </View>
          ),
        }}
      />
      {ON_COMPUTER ? <ProjectHeader project={project} now={now} chips={chips} dot={running ? colors.running : undefined} onAttach={attachFolder} onActions={() => setActions(true)} /> : null}
      <ProjectTabBar
        tabs={tabs}
        active={tab}
        onChange={selectTab}
        meta={meta}
        dots={sessionState === 'idle' ? undefined : { session: STATE_COLORS[sessionState] }}
        // As on the desktop, every tab but Session opens in a window of its own (DeX, a tablet).
        popOut={WINDOW_TABS}
        onPopOut={
          canPopOut
            ? (key) => {
                if (key !== 'session') openWindow({ kind: 'project', projectId: project.id, tab: key }, project.name);
              }
            : undefined
        }
      />
      <ProjectSessionContext.Provider value={nav.openSession}>
        <SwipeTabs tabs={tabs} active={tab} onChange={selectTab}>
          {tabs
            .filter(({ key }) => key === tab || visited.includes(key))
            .map(({ key }) => (
              <View key={key} style={[styles.pane, key !== tab && styles.hidden]}>
                {bodies[key]}
              </View>
            ))}
        </SwipeTabs>
      </ProjectSessionContext.Provider>
      {/* A session has the whole height, as its own screen. */}
      {alone && !(tab === 'session' && sessionId && !cards) ? <ProjectBar /> : null}

      <ProjectActions
        project={actions ? project : null}
        now={now}
        onClose={() => setActions(false)}
        onSettings={() => selectTab('settings')}
        onOverview={() => selectTab('overview')}
        onRemoved={() => {
          dropEdit(project.id);
          setTimeout(() => router.back(), 0);
        }}
      />
      <Sheet visible={folderSheet} title="Folders" onClose={() => setFolderSheet(false)}>
        <FolderChips
          chips={chips}
          onAttach={() => {
            setFolderSheet(false);
            attachFolder();
          }}
        />
      </Sheet>
      <RenamePrompt rename={rename} run={run} onClose={() => setRename(null)} />
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.background },
  center: { flex: 1, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.background },
  headerButtons: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  titleRow: { flexDirection: 'row', alignItems: 'center', gap: 10, maxWidth: '100%' },
  title: { flexShrink: 1, color: colors.text, fontSize: 17, fontWeight: '600' },
  foldersButton: { flexDirection: 'row', alignItems: 'center', gap: 4, height: 28, paddingHorizontal: 8, borderRadius: 6, backgroundColor: 'rgba(255,255,255,0.06)' },
  foldersPressed: { opacity: 0.6 },
  foldersCount: { color: colors.textDim, fontSize: 13, fontWeight: '600' },
  pane: { flex: 1 },
  hidden: { display: 'none' },
  empty: { color: colors.textFaint, fontSize: 13, paddingVertical: 8 },
});
