// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { useCallback, useState, type ReactNode } from 'react';
import { ActivityIndicator, Alert, StyleSheet, Text, View } from 'react-native';

import type { Rename } from '@/components/project/actions';
import { FilesTab } from '@/components/project/tabs/FilesTab';
import { GitTab, HgTab } from '@/components/project/tabs/GitTab';
import { EnvTab } from '@/components/project/tabs/EnvTab';
import { ActivityTab } from '@/components/project/tabs/ActivityTab';
import { FactoryTab } from '@/components/project/tabs/FactoryTab';
import { KnowledgeTab } from '@/components/project/tabs/KnowledgeTab';
import { OverviewTab } from '@/components/project/tabs/OverviewTab';
import { PlanTab } from '@/components/project/tabs/PlanTab';
import { QueueTab } from '@/components/project/tabs/QueueTab';
import { SettingsTab } from '@/components/project/tabs/SettingsTab';
import { ProjectActions } from '@/components/project/ProjectActions';
import { SessionsPane } from '@/components/project/SessionsPane';
import type { ProjectNav } from '@/components/project/useProjectTab';
import { InSight } from '@/components/voice-field/in-sight';
import { TextPrompt } from '@/components/TextPrompt';
import type { OpenTab } from '@/files/editors/model';
import { useFileAtStart } from '@/files/editors/useFileAtStart';
import { useProjectVisit } from '@/overview/visit';
import { ProjectSessionContext } from '@/projects/open-session';
import { act, useMinute, useProject, useProjectPlan } from '@/projects/queries';
import { colors } from '@/theme';
import { WINDOW_TABS, type WindowTab } from '@/windows/window-spec';
import { useWindowTabs } from '@/windows/WindowTabs';
import type { RemoteMethod } from '@axiboard/shared/remote/contract';

/**
 * A tab of a project in a window of its own, as the project page shows it
 * (src/app/project/[id]/index.tsx), with no tab bar: the window's header has
 * the strip that changes `tab` (WindowTabs). A tab is built when first shown
 * and kept, as the project page keeps its tabs. What it opens (a session, a
 * file's screen) opens in the main window, as on the desktop; only its
 * Sessions tab shows a session here. `file`: the one its Files tab starts on.
 */
export function ProjectWindow({ projectId, nav, file }: { projectId: string; nav: ProjectNav; file?: OpenTab }) {
  const { tab, selectTab: onTab } = nav;
  const { project, isLoading, refetch } = useProject(projectId);
  const plan = useProjectPlan(projectId);
  const now = useMinute();
  const [rename, setRename] = useState<Rename | null>(null);
  const [visited, setVisited] = useState<WindowTab[]>([tab]);
  if (!visited.includes(tab)) setVisited([...visited, tab]);
  const tabs = useWindowTabs(projectId, nav.hasSessions);
  useFileAtStart(project, file);
  // The session's menu, and the project's that it leads to.
  const [menu, setMenu] = useState<'session' | 'project' | null>(null);
  useProjectVisit(project ? projectId : null);
  const refresh = useCallback(() => Promise.all([refetch(), plan.refetch()]), [refetch, plan]);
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

  const bodies: Record<WindowTab, ReactNode> = {
    overview: <OverviewTab project={project} active={tab === 'overview'} tabs={tabs} now={now} run={run} onRename={setRename} onRefresh={refresh} onSelectTab={onTab} />,
    session: (
      <ProjectSessionContext.Provider value={nav.openSession}>
        <SessionsPane project={project} nav={nav} active={tab === 'session'} actionsOpen={menu === 'session'} onCloseActions={() => setMenu((open) => (open === 'session' ? null : open))} onProjectActions={() => setMenu('project')} onOpenActions={() => setMenu('session')} />
      </ProjectSessionContext.Provider>
    ),
    workboard: null,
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
    settings: <SettingsTab project={project} now={now} run={run} onSelectTab={onTab} />,
  };

  return (
    <View style={styles.fill}>
      {WINDOW_TABS.filter((key) => key === tab || visited.includes(key)).map((key) => (
        <View key={key} style={[styles.fill, key !== tab && styles.hidden]}>
          {/* A hidden tab stays mounted: a microphone open in one of its fields closes. */}
          <InSight.Provider value={key === tab}>{bodies[key]}</InSight.Provider>
        </View>
      ))}
      <ProjectActions project={menu === 'project' ? project : null} now={now} onClose={() => setMenu(null)} onSettings={() => onTab('settings')} onOverview={() => onTab('overview')} />
      <TextPrompt
        visible={!!rename}
        title={rename?.kind === 'new-track' ? 'New track' : 'Rename'}
        initialValue={rename?.name || ''}
        confirm={rename?.kind === 'new-track' ? 'Create' : 'Rename'}
        onClose={() => setRename(null)}
        onSubmit={(name) => {
          if (!rename || !name || name === rename.name) return;
          if (rename.kind === 'project') run('update-project', [rename.id, { name }]);
          else if (rename.kind === 'track') run('update-track', [rename.id, { name }]);
          else run('create-track', [rename.id, { name }]);
        }}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
  hidden: { display: 'none' },
  center: { flex: 1, alignItems: 'center', justifyContent: 'center' },
  empty: { color: colors.textFaint },
});
