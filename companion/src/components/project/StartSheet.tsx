// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { useQuery } from '@tanstack/react-query';
import { Alert, StyleSheet, Text, View } from 'react-native';

import type { RemoteAgent } from '@axiboard/shared/remote/dto-agents';
import { agentOptions } from '@/agents/model';
import { useMayStartAgent, useStartAgent } from '@/agents/useStartAgent';
import { AgentChips } from '@/components/agents/AgentField';
import { BUILD_LABEL, buildRequest } from '@/factory/mark-model';
import { useFactoryMarks } from '@/factory/mark-queries';
import { useFactorySend } from '@/factory/queries';
import { launchTarget, type Project } from '@/projects/model';
import { useOpenSession } from '@/projects/open-session';
import { request, useConnection } from '@/store/connection';
import { colors, spacing } from '@/theme';
import { Sheet, type SheetOption } from '../Sheet';

/** What to start and why: a phase, an item or a todo of the project's plan. */
export type StartRequest = {
  title: string;
  prompt: string;
  planItem: { file: 'plan' | 'todos'; itemText: string };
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

  const launch = async (trackId: string | null, with_: { runtime: string } | { agent: RemoteAgent }) => {
    if (!start) return;
    const track = project.tracks.find((t) => t.id === trackId) || null;
    const target = launchTarget(project, track);
    try {
      let how: { runtime: string } | { options: { agentProfileId: string } };
      if ('agent' in with_) {
        if (!(await mayStart(with_.agent, project.id, target.projectPath))) return;
        // No runtime: the computer starts the agent's own CLI.
        how = { options: agentOptions(with_.agent.id, false) };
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
  for (const place of places) {
    const hint = place.id ? 'track' : 'project';
    const agent = starting.agentOf(place.id);
    if (agent) options.push({ label: `${agent.name} in ${place.name}`, hint, disabled: starting.waiting, onPress: () => launch(place.id, { agent }) });
    else for (const cli of clis.length ? clis : [{ id: 'claude', label: 'Claude' }]) options.push({ label: `${cli.label} in ${place.name}`, hint, disabled: starting.waiting, onPress: () => launch(place.id, { runtime: cli.id }) });
  }
  return (
    <Sheet visible={!!start} title={start ? `Start a session on “${start.title}”` : ''} options={options} onClose={onClose}>
      {starting.agents.length || starting.failed ? (
        <View style={styles.agent}>
          <Text style={styles.label}>Agent</Text>
          <AgentChips agents={starting.agents} selected={starting.shown?.id ?? null} onPick={starting.choose} />
          {starting.failed ? <Text style={styles.failed}>{`The default agent could not be read: ${starting.failed}. Choose an agent or None.`}</Text> : null}
        </View>
      ) : null}
    </Sheet>
  );
}

const styles = StyleSheet.create({
  agent: { paddingHorizontal: spacing.xl, paddingBottom: spacing.md, gap: spacing.sm },
  label: { color: colors.textDim, fontSize: 12, fontWeight: '700', letterSpacing: 0.4 },
  failed: { color: colors.danger, fontSize: 13 },
});
