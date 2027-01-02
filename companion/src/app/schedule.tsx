// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { router, Stack, useLocalSearchParams } from 'expo-router';
import { useState, type ReactNode } from 'react';
import { Alert, KeyboardAvoidingView, Platform, Pressable, ScrollView, StyleSheet, Switch, Text, View } from 'react-native';

import { useScheduleAgentField } from '@/agents/actions/useScheduleAgentField';
import { useAgents } from '@/agents/queries';
import { ScreenKeyboardSpacer } from '@/components/composer/ScreenKeyboardSpacer';
import { ConditionFields, useCondition } from '@/components/schedules/ConditionFields';
import { SessionSettings, type Configs } from '@/components/schedules/SessionSettings';
import { Sheet } from '@/components/Sheet';
import { VoiceInput } from '@/components/voice-field/VoiceInput';
import { dateText, scheduleFields, scheduleSummary, type Schedule } from '@/projects/model';
import { act, useProject } from '@/projects/queries';
import { refreshSchedules } from '@/projects/refresh-schedules';
import { request, useCapability, useConnection } from '@/store/connection';
import { colors, spacing } from '@/theme';
import { TEMPLATES, withoutCondition, type TemplateFill } from '@axiboard/shared/schedule-templates';

type Every = Exclude<Schedule['every'], 'cron'>;
const EVERY: { key: Every; label: string }[] = [
  { key: '15m', label: '15 min' },
  { key: '30m', label: '30 min' },
  { key: 'hour', label: 'Hourly' },
  { key: 'day', label: 'Daily' },
  { key: 'weekdays', label: 'Weekdays' },
  { key: 'week', label: 'Weekly' },
  { key: 'once', label: 'Once' },
];
const DAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

/**
 * A new schedule for a project (projectId) or a folder (cwd), or one to change
 * (id), with what the desktop's dialog has.
 */
export default function ScheduleScreen() {
  const { projectId, id, cwd } = useLocalSearchParams<{ projectId?: string; id?: string; cwd?: string }>();
  const { project } = useProject(projectId);
  // A task outside a project is only in the list of all of them.
  const listed = useQuery({ queryKey: ['schedules'], queryFn: () => request<Schedule[]>('list-schedules'), enabled: !!id && !projectId });
  const existing = projectId ? project?.schedules.find((s) => s.id === id) : listed.data?.find((s) => s.id === id);
  // The form starts from the task: it is built once that is read.
  if (id && !existing) return <View style={styles.screen} />;
  return <ScheduleForm projectId={projectId} cwd={existing?.cwd || cwd} existing={existing} />;
}

function ScheduleForm({ projectId, cwd, existing }: { projectId?: string; cwd?: string; existing?: Schedule }) {
  const { project } = useProject(projectId);
  const online = useConnection((s) => s.status.state === 'online');
  const client = useQueryClient();
  const harnesses = useQuery({ queryKey: ['harnesses'], queryFn: () => request('get-harnesses'), enabled: online });

  // A new task asked from an agent's page is named after it, until a name is typed.
  const { agent: asked } = useLocalSearchParams<{ agent?: string }>();
  const { agents } = useAgents();
  const [typed, setName] = useState<string | null>(null);
  const name = typed ?? existing?.name ?? agents.find((one) => one.id === asked)?.name ?? '';
  const [prompt, setPrompt] = useState(existing?.prompt || '');
  const [every, setEvery] = useState<Every>(existing && existing.every !== 'cron' ? existing.every : 'day');
  const [date, setDate] = useState(dateText(existing?.runAt));
  const [catchUp, setCatchUp] = useState(!!existing?.catchUp);
  const [configs, setConfigs] = useState<Configs>(existing?.sessionConfig || {});
  const condition = useCondition(existing?.condition);
  const agent = useScheduleAgentField({ task: existing, projectId, setPrompt });
  const canTest = useCapability('test-schedule-check');
  const [templates, setTemplates] = useState(false);
  const [time, setTime] = useState(`${existing?.atHour ?? 9}:${String(existing?.atMinute ?? 0).padStart(2, '0')}`);
  const [minute, setMinute] = useState(String(existing?.atMinute ?? 0));
  const [weekday, setWeekday] = useState(existing?.weekday ?? 1);
  const [trackId, setTrackId] = useState<string | null>(existing?.trackId || null);
  const [cli, setCli] = useState<string | null>(existing?.cli || null);
  const [enabled, setEnabled] = useState(existing?.enabled ?? true);
  const [timingChanged, setTimingChanged] = useState(false);
  const [saving, setSaving] = useState(false);
  const timing =
    <T,>(set: (value: T) => void) =>
    (value: T) => {
      setTimingChanged(true);
      set(value);
    };
  // A cron set on the computer stays until another timing is picked.
  const keepsCron = existing?.every === 'cron' && !timingChanged;
  const place = projectId ? { projectId, trackId } : { cwd };

  const fill = (template: TemplateFill) => {
    // Where conditions cannot be set, a template that waits for news runs once a day.
    const made = canTest ? template : withoutCondition(template);
    setName(made.name);
    setPrompt(made.prompt);
    setEvery(made.every as Every);
    setTime(made.time);
    setMinute(made.minute);
    setTimingChanged(true);
    condition.put(made.changed, made.condition);
  };

  const save = () => {
    const { fields, error } = scheduleFields(existing, { name, prompt, every, date, catchUp, time, minute, weekday, trackId, cli, enabled, timingChanged });
    if (!fields) return Alert.alert(error);
    // A task that starts once waits for its time alone; an older computer takes no condition.
    const waits = canTest && every !== 'once' ? condition.forSave() : null;
    if (waits && !waits.patch) return Alert.alert(waits.error);
    const whole = { ...fields, ...waits?.patch, sessionConfig: configs, ...agent.fields, ...(projectId ? {} : { trackId: undefined }) };
    const command = waits?.patch?.condition?.command;
    // The command runs on the computer by itself: it is read in full before it is saved.
    if (command && command !== existing?.condition?.command)
      condition.confirm(command, 'Save', () => {
        send(whole);
      });
    else send(whole);
  };

  const send = async (fields: Record<string, unknown>) => {
    setSaving(true);
    try {
      if (existing) await act('update-schedule', [existing.id, fields]);
      else await act('create-schedule', [{ ...fields, ...(projectId ? { projectId } : { cwd }) }]);
      // The list under the form reads again, and so does its calendar.
      void refreshSchedules(client);
      router.back();
    } catch (err: any) {
      Alert.alert('Could not save the schedule', err.message);
    } finally {
      setSaving(false);
    }
  };

  const tracks = (project?.tracks || []).filter((t) => t.status !== 'done' || t.id === trackId);
  return (
    <KeyboardAvoidingView style={styles.screen} behavior={Platform.OS === 'ios' ? 'padding' : undefined} keyboardVerticalOffset={Platform.OS === 'ios' ? 100 : 0}>
      <Stack.Screen
        options={{
          title: existing ? 'Edit schedule' : 'New schedule',
          headerRight: () => (
            <Pressable onPress={save} disabled={saving} hitSlop={10}>
              <Text style={styles.headerButton}>{saving ? 'Saving…' : 'Save'}</Text>
            </Pressable>
          ),
        }}
      />
      <ScrollView contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
        {!existing ? (
          <Pressable onPress={() => setTemplates(true)} accessibilityRole="button">
            <Text style={styles.link}>Start from a template…</Text>
          </Pressable>
        ) : null}
        {!projectId ? <Text style={styles.hint}>In {cwd}</Text> : null}
        {agent.element}
        <Label>Name</Label>
        <VoiceInput value={name} onChangeText={setName} placeholder="Nightly check" placeholderTextColor={colors.textFaint} style={styles.input} />
        <Label>Prompt</Label>
        <VoiceInput value={prompt} onChangeText={setPrompt} placeholder="What the session should do" placeholderTextColor={colors.textFaint} style={[styles.input, styles.prompt]} multiline textAlignVertical="top" />
        <Label>Runs</Label>
        {keepsCron ? <Text style={styles.hint}>{scheduleSummary(existing)}, set on the computer. Pick another timing to replace it.</Text> : null}
        <Chips
          items={EVERY}
          selected={keepsCron ? null : every}
          onSelect={timing((next: Every) => {
            setEvery(next);
            // A task that is due once should not be lost with the computer's app closed.
            if (next === 'once' && !existing) setCatchUp(true);
          })}
        />
        {keepsCron ? null : every === 'once' ? (
          <VoiceInput value={date} onChangeText={timing(setDate)} keyboardType="numbers-and-punctuation" placeholder="2026-12-24 09:30" placeholderTextColor={colors.textFaint} style={styles.input} />
        ) : every === 'hour' ? (
          <VoiceInput value={minute} onChangeText={timing(setMinute)} keyboardType="number-pad" placeholder="Minute" placeholderTextColor={colors.textFaint} style={[styles.input, styles.short]} />
        ) : every === 'day' || every === 'weekdays' || every === 'week' ? (
          <VoiceInput value={time} onChangeText={timing(setTime)} keyboardType="numbers-and-punctuation" placeholder="9:30" placeholderTextColor={colors.textFaint} style={[styles.input, styles.short]} />
        ) : null}
        {!keepsCron && every === 'week' ? <Chips items={DAYS.map((label, key) => ({ key, label }))} selected={weekday} onSelect={timing(setWeekday)} /> : null}
        {canTest && every !== 'once' ? <ConditionFields state={condition} place={{ ...place, cli, scheduleId: existing?.id }} off={existing?.conditionsOff} /> : null}
        {tracks.length ? (
          <>
            <Label>Where</Label>
            <Chips items={[{ key: null as string | null, label: project?.name || 'Project' }, ...tracks.map((t) => ({ key: t.id as string | null, label: t.name }))]} selected={trackId} onSelect={setTrackId} />
          </>
        ) : null}
        <Label>CLI</Label>
        <Chips items={[{ key: null as string | null, label: agent.agentProfileId ? 'From the agent' : 'Default' }, ...(harnesses.data || []).filter((h) => h.enabled).map((h) => ({ key: h.id as string | null, label: h.label }))]} selected={cli} onSelect={setCli} />
        <SessionSettings place={{ ...place, cli, ...(agent.agentProfileId ? { agentProfileId: agent.agentProfileId } : {}) }} configs={configs} onChange={setConfigs} />
        <View style={styles.switchRow}>
          <Text style={styles.switchLabel}>Catch up on missed runs</Text>
          <Switch value={catchUp} onValueChange={setCatchUp} trackColor={{ true: colors.accent }} />
        </View>
        <View style={styles.switchRow}>
          <Text style={styles.switchLabel}>On</Text>
          <Switch value={enabled} onValueChange={setEnabled} trackColor={{ true: colors.accent }} />
        </View>
        <Text style={styles.hint}>Runs on the computer while Axiboard is open. If it was due while it was closed and catches up, it runs once at the next launch.</Text>
      </ScrollView>
      <ScreenKeyboardSpacer />
      <Sheet visible={templates} title="Start from a template" options={TEMPLATES.map((t) => ({ label: t.name, onPress: () => fill(t) }))} onClose={() => setTemplates(false)} />
    </KeyboardAvoidingView>
  );
}

function Label({ children }: { children: ReactNode }) {
  return <Text style={styles.label}>{children}</Text>;
}

function Chips<K>({ items, selected, onSelect }: { items: { key: K; label: string }[]; selected: K | null; onSelect: (key: K) => void }) {
  return (
    <View style={styles.chips}>
      {items.map((item) => (
        <Pressable key={String(item.key)} onPress={() => onSelect(item.key)} style={[styles.chip, selected === item.key && styles.chipOn]} accessibilityRole="button" accessibilityState={{ selected: selected === item.key }}>
          <Text style={[styles.chipText, selected === item.key && styles.chipTextOn]}>{item.label}</Text>
        </Pressable>
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.background },
  content: { padding: spacing.lg, gap: spacing.sm },
  headerButton: { color: colors.accent, fontSize: 17, fontWeight: '600', paddingHorizontal: spacing.sm },
  label: { color: colors.textDim, fontSize: 13, fontWeight: '600', marginTop: spacing.md },
  input: { color: colors.text, backgroundColor: colors.surface, borderRadius: 6, paddingHorizontal: spacing.md, paddingVertical: spacing.sm, fontSize: 15 },
  prompt: { minHeight: 110 },
  short: { width: 110 },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm },
  chip: { paddingHorizontal: spacing.md, paddingVertical: 6, borderRadius: 10, borderWidth: 1, borderColor: colors.border },
  chipOn: { borderColor: colors.accent, backgroundColor: 'rgba(128,136,255,0.15)' },
  chipText: { color: colors.textDim, fontSize: 13 },
  chipTextOn: { color: colors.text },
  switchRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginTop: spacing.md },
  switchLabel: { color: colors.text, fontSize: 15 },
  hint: { color: colors.textFaint, fontSize: 12, marginTop: spacing.md },
  link: { color: colors.accent, fontSize: 15 },
});
