// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Hand over tonight: which todos and plan items, to which agent, from when to when, and how many at once. Each runs in a
// worktree and a branch of its own; nothing is merged or pushed.

import { router, Stack } from 'expo-router';
import { useEffect, useRef, useState } from 'react';
import { ScrollView, Text, View } from 'react-native';

import { useAgentRead, useAgentRequest } from '@/agents/api';
import { useReadOnArrival } from '@/agents/quality/useReadOnArrival';
import { useWorkProjects } from '@/agents/away/places';
import { useHandoff } from '@/agents/handoff';
import { ScreenKeyboardSpacer } from '@/components/composer/ScreenKeyboardSpacer';
import { ConnectionBanner } from '@/components/ConnectionBanner';
import { ErrorText, formStyles, Hint, PrimaryButton } from '@/components/form';
import { startableAgents } from '@axiboard/shared/agents-actions-start';
import { AWAY_WORDS, nightWindow } from '@axiboard/shared/agents-away-unattended';
import { HandOverEntries, HandOverTimes, HandOverWhere, type HandOverForm } from './HandOverFields';
import { HandOverRunsWith } from './HandOverRunsWith';
import { BAD_TIME, CLOCK, styles } from './parts';

/** The most todos and items one hand over takes on the computer (night-choices.ts). */
const MOST_CHOSEN = 20;

type Props = { projectId?: string; profileId?: string };

function useForm({ projectId, profileId }: Props) {
  const [form, setForm] = useState<HandOverForm>({ projectId: projectId ?? '', repository: '', profileId: profileId ?? '', from: null, to: null, parallel: 2, chosen: null });
  return { form, change: (part: Partial<HandOverForm>) => setForm((before) => ({ ...before, ...part })) };
}

/** What the form shows: the choices made, over the ones the desktop's dialog starts with. */
function useHandOver(props: Props) {
  const asked = useHandoff('handOver');
  const { form, change } = useForm(props);
  const { projects, read: projectsRead, error: projectsError } = useWorkProjects();
  const profiles = useAgentRead('get-agent-profiles', []);
  const settings = useAgentRead('get-unattended-settings', []);
  const agents = startableAgents(profiles.data ?? []);
  const agent = agents.find((one) => one.id === form.profileId) ?? agents[0];
  const project = projects.find((one) => one.id === form.projectId) ?? projects[0];
  const choices = useAgentRead('get-hand-over-choices', project ? [project.id] : null);
  // No event of the agents says that a todo or a plan item was added or ticked: read again as the screen comes up.
  useReadOnArrival(choices, project?.id ?? '');
  const preset = choices.data?.entries.find((row) => row.text === asked?.itemText && !row.taken);
  const shown = {
    projectId: project?.id ?? '',
    repository: form.repository,
    profileId: agent?.id ?? '',
    from: form.from ?? settings.data?.nightFrom ?? '',
    to: form.to ?? settings.data?.nightTo ?? '',
    parallel: form.parallel,
    chosen: form.chosen ?? new Set(preset ? [preset.id] : []),
  };
  const read = profiles.data && settings.data && projectsRead;
  const failed = profiles.error?.message ?? settings.error?.message ?? projectsError?.message;
  return { shown, change, projects, project, agents, agent, choices, online: profiles.online, read, failed };
}

function useSend() {
  const { run, error, busy } = useAgentRequest();
  const [bad, setBad] = useState<string | null>(null);
  const sending = useRef(false);
  const here = useRef(true);
  useEffect(() => {
    here.current = true;
    return () => {
      here.current = false;
    };
  }, []);
  const send = async ({ projectId, repository, profileId, parallel, chosen, from, to }: ReturnType<typeof useHandOver>['shown']) => {
    const why = !chosen.size ? AWAY_WORDS.chooseOne : chosen.size > MOST_CHOSEN ? `Choose at most ${MOST_CHOSEN} todos or items.` : !CLOCK.test(from) || !CLOCK.test(to) ? BAD_TIME : null;
    setBad(why);
    if (why || sending.current) return;
    sending.current = true;
    const answer = await run('hand-over-tonight', [{ projectId, ...(repository ? { repository } : {}), profileId, parallel, entryIds: [...chosen], ...nightWindow(from, to, new Date()) }]);
    sending.current = false;
    // A screen left while it was on its way must not take the one under it along.
    if (answer && here.current) router.back();
  };
  return { send, busy, error: bad ?? error };
}

function Form({ state }: { state: ReturnType<typeof useHandOver> }) {
  const { shown, change, projects, project, agents, agent, choices, online } = state;
  const { send, busy, error } = useSend();
  const [allowedSeen, setAllowedSeen] = useState(false);
  const folder = shown.repository || choices.data?.repositories[0]?.path || project!.root;
  return (
    <>
      <HandOverWhere form={shown} change={change} projects={projects} repositories={choices.data?.repositories ?? []} agents={agents} />
      <HandOverEntries choices={choices} chosen={shown.chosen} change={change} />
      <HandOverTimes form={shown} change={change} />
      <HandOverRunsWith agent={agent!} projectId={shown.projectId} folder={folder} settingsFolder={project!.root} onShown={setAllowedSeen} />
      <Hint>{AWAY_WORDS.handOverNote}</Hint>
      <ErrorText>{error}</ErrorText>
      <PrimaryButton label={AWAY_WORDS.handOverButton} busy={busy} disabled={!online || !allowedSeen || !choices.data} onPress={() => void send(shown)} />
    </>
  );
}

function Body({ state }: { state: ReturnType<typeof useHandOver> }) {
  const { agent, project, read, failed, online } = state;
  if (failed) return <Text style={styles.error}>{failed}</Text>;
  if (!read) return <Text style={styles.note}>{online ? 'Loading…' : 'The computer is not connected.'}</Text>;
  if (!agent) return <Text style={styles.note}>{AWAY_WORDS.noAgent}</Text>;
  if (!project) return <Text style={styles.note}>{AWAY_WORDS.noProject}</Text>;
  return <Form state={state} />;
}

export function HandOverScreen(props: Props) {
  const state = useHandOver(props);
  return (
    <View style={styles.screen}>
      <Stack.Screen options={{ title: AWAY_WORDS.handOver }} />
      <ConnectionBanner />
      <ScrollView contentContainerStyle={formStyles.content} keyboardShouldPersistTaps="handled" automaticallyAdjustKeyboardInsets>
        <Body state={state} />
      </ScrollView>
      <ScreenKeyboardSpacer />
    </View>
  );
}
