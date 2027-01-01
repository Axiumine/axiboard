// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { squadStartNote } from '@axiboard/shared/agent-squads';
import { useQuery } from '@tanstack/react-query';
import { router, Stack, useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { ActivityIndicator, Alert, KeyboardAvoidingView, Platform, ScrollView } from 'react-native';

import { ErrorText, Field, formStyles, Hint, Label, PrimaryButton, SelectRow } from '@/components/form';
import { useProject } from '@/projects/queries';
import { queryClient } from '@/remote/query';
import { request, useConnection } from '@/store/connection';
import { colors } from '@/theme';

/** Each session of the squad is waited for in turn. */
const START_TIMEOUT_MS = 120_000;

/** "New squad…" of a project, as the desktop's dialog: a ready-made squad of sessions for a goal. */
export default function NewSquadScreen() {
  // `squad`: the one it was opened on.
  const { projectId, squad: asked } = useLocalSearchParams<{ projectId: string; squad?: string }>();
  const { project } = useProject(projectId);
  const online = useConnection((s) => s.status.state === 'online');
  const squads = useQuery({ queryKey: ['squad-presets'], queryFn: () => request('get-squad-presets', []), enabled: online });
  const harnesses = useQuery({ queryKey: ['harnesses'], queryFn: () => request('get-harnesses'), enabled: online });
  const [presetId, setPresetId] = useState(asked ?? 'pair');
  const [goal, setGoal] = useState('');
  const [trackId, setTrackId] = useState('');
  const [chosen, setChosen] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const presets = squads.data?.presets ?? {};
  const members = presets[presetId] ?? [];
  // The squads of agents are presets too, whose only session is the lead: here is what each one is.
  const ofAgents = squads.data?.squads ?? [];
  const squad = ofAgents.find(({ id }) => id === presetId);
  const labelOf = (id: string, names: string[]) => ofAgents.find((one) => one.id === id)?.name ?? `${id}: ${names.join(', ')}`;
  const clis = (squads.data?.clis ?? []).map((id) => ({ key: id, label: harnesses.data?.find((h) => h.id === id)?.label ?? id }));
  const tracks = (project?.tracks ?? []).filter((track) => track.status !== 'done');

  const start = async () => {
    if (!goal.trim()) {
      setError('Write the goal of the squad.');
      return;
    }
    setBusy(true);
    setError('');
    try {
      const result = await request(
        'start-squad',
        [
          {
            projectId,
            trackId: trackId || null,
            presetId,
            goal,
            clis: Object.fromEntries(members.map((member) => [member.name, chosen[member.name] ?? member.cli])),
          },
        ],
        { timeoutMs: START_TIMEOUT_MS },
      ).catch((err: Error) => ({ error: err.message, sessions: undefined }));
      // Sessions that started keep running: the screen closes, and says what did not start.
      if (result.sessions?.length || !result.error) {
        queryClient.invalidateQueries({ queryKey: ['project-tree'] });
        queryClient.invalidateQueries({ queryKey: ['projects'] });
        router.back();
        if (result.error) Alert.alert('Not all of the squad started', result.error);
        return;
      }
      setError(result.error);
    } finally {
      setBusy(false);
    }
  };

  return (
    <KeyboardAvoidingView style={formStyles.screen} behavior={Platform.OS === 'ios' ? 'padding' : undefined} keyboardVerticalOffset={Platform.OS === 'ios' ? 100 : 0}>
      <Stack.Screen options={{ title: project ? `New squad — ${project.name}` : 'New squad' }} />
      {squads.isLoading ? (
        <ActivityIndicator color={colors.accent} />
      ) : (
        <ScrollView contentContainerStyle={formStyles.content} keyboardShouldPersistTaps="handled">
          {squads.error ? <ErrorText>{squads.error.message}</ErrorText> : null}
          <Label>Preset</Label>
          <Hint>{squad ? squadStartNote(squad) : 'The lead splits the goal and gives the others their tasks; the reviewer reviews them.'}</Hint>
          <SelectRow
            title="Preset"
            choices={Object.entries(presets).map(([id, list]) => ({
              key: id,
              label: labelOf(
                id,
                list.map((one) => one.name),
              ),
            }))}
            selected={presetId}
            onSelect={setPresetId}
          />
          <Label>Goal</Label>
          <Hint>What the squad must do. Every session gets it in its first prompt.</Hint>
          <Field value={goal} onChangeText={setGoal} placeholder="What should the squad do?" multiline />
          <Label>Track</Label>
          <Hint>Its sessions land here and start where the track&apos;s sessions start</Hint>
          <SelectRow title="Track" choices={[{ key: '', label: 'General' }, ...tracks.map((track) => ({ key: track.id, label: track.name }))]} selected={trackId} onSelect={setTrackId} />
          <Label>CLI</Label>
          <Hint>For each session of the squad</Hint>
          {members.map((member) => (
            // A member of another preset with the same name keeps the CLI chosen for it.
            <SelectRow key={member.name} title={member.name} choices={clis.map((cli) => ({ key: cli.key, label: `${member.name}: ${cli.label}` }))} selected={chosen[member.name] ?? member.cli} onSelect={(cli) => setChosen({ ...chosen, [member.name]: cli })} />
          ))}
          <ErrorText>{error}</ErrorText>
          <PrimaryButton label="Start squad" busyLabel="Starting…" busy={busy} disabled={!online || !members.length} onPress={start} />
        </ScrollView>
      )}
    </KeyboardAvoidingView>
  );
}
