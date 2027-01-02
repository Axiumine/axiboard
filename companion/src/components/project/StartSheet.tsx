// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { useQuery } from '@tanstack/react-query';
import { Alert, StyleSheet, Text, View } from 'react-native';

import type { RemoteAgent } from '@axiboard/shared/remote/dto-agents';
import { useHandOverOptions } from '@/agents/away/useHandOverOptions';
import { useDuelOptions } from '@/agents/quality/useDuelOptions';
import { useCanEditAgents } from '@/agents/queries';
import { useMayStartAgent, useStartAgent } from '@/agents/useStartAgent';
import { StartRunsWith } from '@/components/agents/actions/StartRunsWith';
import { AgentChips } from '@/components/agents/AgentField';
import { BUILD_LABEL, buildRequest } from '@/factory/mark-model';
import { useFactoryMarks } from '@/factory/mark-queries';
import { useFactorySend } from '@/factory/queries';
import { launchTarget, type Project } from '@/projects/model';
import { useOpenSession } from '@/projects/open-session';
import { request, useConnection } from '@/store/connection';
import { colors, spacing } from '@/theme';
import { Sheet, type SheetOption } from '../Sheet';

/** What to start and why: a phase, an item or a todo of the project's plan, or an issue, a pull request or a merge request. */
export type StartRequest = {
  title: string;
  prompt: string;
  planItem: { file: 'plan' | 'todos' | 'issues' | 'gitlab-issues' | 'gitlab-mrs' | 'github-pulls'; itemText: string };
  /** The factory's key of the item, when the factory could build it (it is on and no job works on it): the sheet then offers "Build with the factory". */
  factoryKey?: string | null;
};

/**
 * Start a session on part of the plan, in the project or one of its tracks,
 * with any CLI the computer has, the way the desktop's "Start a session on
 * this" menu does. With an agent (its "Start with…") the session is that
 * agent's, on the agent's own CLI.
 */
export function StartSheet({ project, start, onClose }: { project: Project; start: StartRequest | null; onClose: () => void }) {
  const openInTab = useOpenSession();
  const online = useConnection((s) => s.status.state === 'online');
  const refreshLive = useConnection((s) => s.refreshLive);
  const harnesses = useQuery({ queryKey: ['harnesses'], queryFn: () => request('get-harnesses'), enabled: online });
  const clis = (harnesses.data || []).filter((h) => h.enabled);
  const factory = useFactoryMarks(project.id);
  const { send } = useFactorySend(project.id);

  const starting = useStartAgent(project.id, start);
  const mayStart = useMayStartAgent();
  const canEdit = useCanEditAgents();
  const handOver = useHandOverOptions(project.id);
  const duel = useDuelOptions(project.id);

  const launch = async (trackId: string | null, with_: { runtime: string } | { agent: RemoteAgent }) => {
    if (!start) return;
    const track = project.tracks.find((t) => t.id === trackId) || null;
    const target = launchTarget(project, track);
    try {
      let how: { runtime: string } | { options: Record<string, unknown> };
      if ('agent' in with_) {
        const options = starting.optionsOf(with_.agent);
        if (!(await mayStart(with_.agent, project.id, target.projectPath, options))) return;
        // No runtime: the computer starts the agent's own CLI.
        how = { options };
      } else how = { runtime: with_.runtime };
      const result = await request<{ sessionId?: string; error?: string }>('launch-session', [{ mode: 'new', ...target, ...how, initialPrompt: start.prompt, planItem: start.planItem }]);
      if (result.error || !result.sessionId) throw new Error(result.error || 'Could not start the session');
      await refreshLive();
      openInTab(result.sessionId, 'terminal');
    } catch (err: any) {
      Alert.alert('Could not start the session', err.message);
    }
  };

  const places = [{ id: null as string | null, name: project.name }, ...project.tracks.filter((t) => t.status !== 'done').map((t) => ({ id: t.id as string | null, name: t.name, cli: t.cli }))];
  const options: SheetOption[] = [];
  // First, as the desktop's menu has it: the factory builds the item, in its own worktree, to a pull request.
  if (start?.factoryKey && factory) {
    const key = start.factoryKey;
    options.push({
      label: BUILD_LABEL,
      hint: 'factory',
      onPress: () => {
        void send(buildRequest(key, factory));
      },
    });
  }
  // What the agent brings is seen before a session of it starts.
  const unseen = (agent: RemoteAgent) => starting.runs.on && agent.id === starting.runs.agentId && !starting.runs.values;
  for (const place of places) {
    const hint = place.id ? 'track' : 'project';
    const agent = starting.agentOf(place.id);
    const label = `${agent?.name} in ${place.name}`;
    // A track's own default agent is picked first, so that "Runs with" shows what it brings.
    if (agent && canEdit && agent.id !== starting.runs.agentId) options.push({ label, hint: 'see what it runs with first', stay: true, disabled: starting.waiting, onPress: () => starting.choose(agent.id) });
    else if (agent) options.push({ label, hint, disabled: starting.waiting || unseen(agent), onPress: () => launch(place.id, { agent }) });
    else for (const cli of clis.length ? clis : [{ id: 'claude', label: 'Claude' }]) options.push({ label: `${cli.label} in ${place.name}`, hint, disabled: starting.waiting, onPress: () => launch(place.id, { runtime: cli.id }) });
  }
  // "Runs with" reads the project's folder; a track may have another one.
  const ownFolders = project.tracks.some((t) => t.status !== 'done' && launchTarget(project, t).projectPath !== launchTarget(project, null).projectPath);
  // Last, as in the desktop's menu: hand it over for the night, or give it to two agents.
  // Only what is of the plan is handed over for the night.
  const ofThePlan = start?.planItem.file === 'plan' || start?.planItem.file === 'todos';
  if (start) options.push(...(ofThePlan ? handOver(start.planItem.itemText) : []), ...duel(start.planItem.itemText, start.prompt));
  return (
    <Sheet visible={!!start} title={start ? `Start a session on “${start.title}”` : ''} options={options} onClose={onClose}>
      {starting.agents.length || starting.failed ? (
        <View style={styles.agent}>
          <Text style={styles.label}>Agent</Text>
          <AgentChips agents={starting.agents} selected={starting.shown?.id ?? null} onPick={starting.choose} />
          {starting.failed ? <Text style={styles.failed}>{`The default agent could not be read: ${starting.failed}. Choose an agent or None.`}</Text> : null}
        </View>
      ) : null}
      {start ? <StartRunsWith state={starting.runs} /> : null}
      {start && starting.runs.on && ownFolders ? <Text style={styles.note}>A track with its own folder keeps that folder’s settings where the agent sets none.</Text> : null}
    </Sheet>
  );
}

const styles = StyleSheet.create({
  agent: { paddingHorizontal: spacing.xl, paddingBottom: spacing.md, gap: spacing.sm },
  label: { color: colors.textDim, fontSize: 12, fontWeight: '700', letterSpacing: 0.4 },
  failed: { color: colors.danger, fontSize: 13 },
  note: { color: colors.textFaint, fontSize: 12, paddingHorizontal: spacing.xl, paddingBottom: spacing.md },
});
