// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { router, Stack } from 'expo-router';
import { useState } from 'react';
import { ScrollView } from 'react-native';

import { ErrorText, Field, formStyles, Hint, Label, PrimaryButton, SwitchRow } from '@/components/form';
import type { GitlabRef, PipelineSchedule } from '@/gitlab/model';
import { editPipelines, setGitlabNotice, useSchedules } from '@/gitlab/queries';
import { Loading } from './parts';
import { shortRef } from './Schedules';

const formOf = (schedule: PipelineSchedule | null) => (schedule ? { description: schedule.description, ref: shortRef(schedule.ref), cron: schedule.cron, timezone: schedule.timezone, active: schedule.active } : { description: '', ref: '', cron: '0 3 * * *', timezone: 'UTC', active: true });

function Fields({ gitlabRef, schedule }: { gitlabRef: GitlabRef; schedule: PipelineSchedule | null }) {
  const [form, setForm] = useState(() => formOf(schedule));
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const set = (change: Partial<typeof form>) => setForm({ ...form, ...change });
  const submit = async () => {
    setBusy(true);
    setError('');
    const fields = { description: form.description.trim(), ref: form.ref.trim(), cron: form.cron.trim(), timezone: form.timezone.trim(), active: form.active };
    const answer = await editPipelines(gitlabRef, schedule ? { kind: 'schedule-edit', scheduleId: schedule.id, ...fields } : { kind: 'schedule-create', ...fields });
    setBusy(false);
    if (!answer.ok) {
      setError(answer.error || 'GitLab did not save the schedule.');
      return;
    }
    setGitlabNotice(gitlabRef.projectId, { kind: 'ok', text: answer.message || 'Done.' });
    router.back();
  };
  const text = (label: string, name: 'description' | 'ref' | 'cron' | 'timezone', mono = false) => (
    <>
      <Label>{label}</Label>
      <Field value={form[name]} onChangeText={(value) => set({ [name]: value })} autoCapitalize={name === 'description' ? 'sentences' : 'none'} autoCorrect={name === 'description'} mono={mono} />
    </>
  );
  return (
    <ScrollView style={formStyles.screen} contentContainerStyle={formStyles.content} keyboardShouldPersistTaps="handled">
      {text('Description', 'description')}
      {text('Branch or tag', 'ref', true)}
      {text('Interval pattern (cron)', 'cron', true)}
      <Hint>Minute, hour, day of the month, month, day of the week: 0 3 * * * is every day at 03:00.</Hint>
      {text('Time zone', 'timezone')}
      <SwitchRow label="Active" value={form.active} onChange={(active) => set({ active })} />
      {error ? <ErrorText>{error}</ErrorText> : null}
      <PrimaryButton label={schedule ? 'Save schedule' : 'Create schedule'} busy={busy} busyLabel="Saving…" onPress={submit} />
    </ScrollView>
  );
}

/** The form that makes a pipeline schedule, or changes the one with `id`. */
export function ScheduleForm({ gitlabRef, id }: { gitlabRef: GitlabRef; id: number | null }) {
  const query = useSchedules(gitlabRef);
  const found = (query.data?.pages ?? []).flatMap((page) => ('items' in page ? page.items : [])).find((item) => item.id === id) ?? null;
  return (
    <>
      <Stack.Screen options={{ title: id ? 'Edit schedule' : 'New schedule' }} />
      {id && !found ? <Loading text="Reading the schedule…" /> : <Fields gitlabRef={gitlabRef} schedule={found} />}
    </>
  );
}
