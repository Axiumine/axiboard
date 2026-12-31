// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Try with two agents: the same prompt to two of them, each in a worktree of its own. Only from this button, and only
// with what both may do on screen.
import { useQuery } from '@tanstack/react-query';
import { router, useNavigation } from 'expo-router';
import { useRef, useState } from 'react';
import { Text } from 'react-native';

import { useAgentRead, useAgentRequest } from '@/agents/api';
import { useHandoff, type Handoffs } from '@/agents/handoff';
import { useReadOnArrival } from '@/agents/quality/useReadOnArrival';
import { useStartableAgents } from '@/agents/quality/useStartableAgents';
import { ErrorText, Label, PrimaryButton, SelectRow } from '@/components/form';
import { request, useCapability, useConnection } from '@/store/connection';
import type { AgentProfileRow } from '@axiboard/shared/agent-profile';
import { DUEL_COST_NOTE, DUEL_NEEDS_REPOSITORY, secondOfDuel, TWO_AGENTS_NEEDED } from '@axiboard/shared/agents-quality-words';
import { DuelAgent } from './DuelAgent';
import { Message, Page, styles, Waiting } from './parts';

/** Two worktrees are made and set up before the answer. */
const START_TIMEOUT_MS = 600_000;

export function DuelScreen({ projectId }: { projectId: string }) {
  const work = useHandoff('duel');
  const can = useCapability('start-agent-duel');
  const agents = useStartableAgents();
  const repositories = useAgentRead('get-agent-duel-repositories', [projectId]);
  useReadOnArrival(repositories, projectId);
  if (!work) return <Message text="Open this again from a phase, an item or a todo." />;
  if (!agents.data || !repositories.data) {
    return (
      <Page>
        <Waiting read={agents.data ? repositories : agents} />
      </Page>
    );
  }
  if (!can && agents.online) return <Message text="Update Axiboard on the computer to use this." />;
  const [first] = agents.startable;
  const second = secondOfDuel(agents.startable);
  if (!first || !second) return <Message text={TWO_AGENTS_NEEDED} />;
  const [folder] = repositories.data;
  if (!folder) return <Message text={DUEL_NEEDS_REPOSITORY} />;
  return <Form projectId={projectId} work={work} agents={agents.startable} repositories={repositories.data} initial={{ first: first.id, second: second.id, folder }} />;
}

type FormProps = { projectId: string; work: Handoffs['duel']; agents: AgentProfileRow[]; repositories: string[]; initial: { first: string; second: string; folder: string } };

function useFolderSettings(folder: string) {
  const online = useConnection((s) => s.status.state === 'online');
  // Read as the page comes up: what both may do is that of now, not of the last time the folder's settings were read.
  const read = useQuery({ queryKey: ['effective-settings', folder], queryFn: () => request('get-effective-settings', [folder]), enabled: online, staleTime: 0 });
  return { settings: read.isFetching || read.error ? undefined : (read.data as Record<string, unknown> | undefined), error: read.error, online };
}

function useStart(projectId: string, work: Handoffs['duel']) {
  const write = useAgentRequest();
  const refreshLive = useConnection((s) => s.refreshLive);
  const navigation = useNavigation();
  const sending = useRef(false);
  const [started, setStarted] = useState(false);
  const start = async (profileIds: [string, string], folder: string) => {
    if (sending.current) return;
    sending.current = true;
    const answer = await write.run('start-agent-duel', [{ projectId, title: work.title, prompt: work.prompt, profileIds, folder }], { timeoutMs: START_TIMEOUT_MS });
    if (!answer) {
      sending.current = false;
      return;
    }
    // Started once: the button stays off.
    setStarted(true);
    await refreshLive().catch(() => {});
    // Who went elsewhere while the worktrees were made is not taken away from there.
    if (navigation.isFocused()) router.replace({ pathname: '/session/[id]', params: { id: answer.sessionId } });
  };
  return { busy: write.busy, error: write.error, started, start };
}

function Form({ projectId, work, agents, repositories, initial }: FormProps) {
  const [ids, setIds] = useState(initial);
  const { settings, error, online } = useFolderSettings(ids.folder);
  const starting = useStart(projectId, work);
  // One that can no longer start leaves its place to the first that can, on screen before anything starts.
  const first = agents.find((agent) => agent.id === ids.first) ?? agents[0];
  const second = agents.find((agent) => agent.id === ids.second) ?? agents[0];
  const shared = { agents, projectId, folder: ids.folder, settings };
  return (
    <Page>
      <Text style={styles.title}>{work.title}</Text>
      {repositories.length > 1 ? (
        <>
          <Label>Repository</Label>
          <SelectRow title="Repository" choices={repositories.map((one) => ({ key: one, label: one }))} selected={ids.folder} onSelect={(folder) => setIds({ ...ids, folder })} />
        </>
      ) : null}
      {first ? <DuelAgent label="First" agent={first} onPick={(id) => setIds({ ...ids, first: id })} {...shared} /> : null}
      {second ? <DuelAgent label="Second" agent={second} onPick={(id) => setIds({ ...ids, second: id })} {...shared} /> : null}
      <Text style={styles.note}>{DUEL_COST_NOTE}</Text>
      <ErrorText>{starting.error ?? error?.message}</ErrorText>
      <PrimaryButton label="Start both" busyLabel="Starting…" busy={starting.busy} disabled={!first || !second || first.id === second.id || !settings || !online || starting.started} onPress={() => (first && second ? void starting.start([first.id, second.id], ids.folder) : undefined)} />
    </Page>
  );
}
