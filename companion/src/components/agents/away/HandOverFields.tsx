// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The fields of Hand over tonight.

import Ionicons from '@expo/vector-icons/Ionicons';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import { Chips, Field, Label, SelectRow } from '@/components/form';
import { colors, spacing } from '@/theme';
import { AWAY_WORDS } from '@axiboard/shared/agents-away-unattended';
import type { HandOverChoices } from '@axiboard/shared/remote/dto-agents-unattended';
import { styles } from './parts';

export type HandOverForm = {
  projectId: string;
  /** '' for the first of the project. */
  repository: string;
  profileId: string;
  /** Null until typed: the night of the settings. */
  from: string | null;
  to: string | null;
  parallel: number;
  /** Null until one is touched: the entry the screen was opened from. */
  chosen: ReadonlySet<string> | null;
};

type Change = (part: Partial<HandOverForm>) => void;
type Named = { id: string; name: string };

function Pick({ label, value, options, onPick }: { label: string; value: string; options: readonly Named[]; onPick: (id: string) => void }) {
  return (
    <>
      <Label>{label}</Label>
      {/* The one already chosen changes nothing, as in the desktop's select: what was ticked stays. */}
      <SelectRow title={label} choices={options.map((one) => ({ key: one.id, label: one.name }))} selected={value} onSelect={(id) => id !== value && onPick(id)} />
    </>
  );
}

export function HandOverWhere({ form, change, projects, repositories, agents }: { form: { projectId: string; repository: string; profileId: string }; change: Change; projects: readonly Named[]; repositories: HandOverChoices['repositories']; agents: readonly Named[] }) {
  return (
    <>
      <Pick label="Project" value={form.projectId} options={projects} onPick={(projectId) => change({ projectId, repository: '', chosen: new Set() })} />
      {repositories.length > 1 ? <Pick label="Repository" value={form.repository || repositories[0]!.path} options={repositories.map(({ path, name }) => ({ id: path, name }))} onPick={(repository) => change({ repository })} /> : null}
      <Pick label="Agent" value={form.profileId} options={agents} onPick={(profileId) => change({ profileId })} />
    </>
  );
}

export function HandOverEntries({ choices, chosen, change }: { choices: { data: HandOverChoices | undefined; error: Error | null }; chosen: ReadonlySet<string>; change: Change }) {
  if (choices.error) return <Text style={styles.warn}>{choices.error.message}</Text>;
  if (!choices.data) return <Text style={styles.note}>Loading…</Text>;
  if (!choices.data.entries.length) return <Text style={styles.note}>{AWAY_WORDS.noChoice}</Text>;
  const toggle = (id: string) => {
    const next = new Set(chosen);
    if (!next.delete(id)) next.add(id);
    change({ chosen: next });
  };
  return (
    <View>
      {choices.data.entries.map((row) => {
        const on = chosen.has(row.id);
        const off = row.taken !== '';
        return (
          <Pressable key={row.id} onPress={() => toggle(row.id)} disabled={off} style={[styles.row, check.row, off && check.off]} accessibilityRole="checkbox" accessibilityState={{ checked: on, disabled: off }}>
            <Ionicons name={on ? 'checkbox' : 'square-outline'} size={22} color={on ? colors.accent : colors.textFaint} />
            <View style={check.text}>
              <Text style={styles.text}>{row.text}</Text>
              <Text style={styles.note}>{[row.phase ?? 'Todo', row.taken].filter(Boolean).join(' · ')}</Text>
            </View>
          </Pressable>
        );
      })}
    </View>
  );
}

export function HandOverTimes({ form, change }: { form: { from: string; to: string; parallel: number }; change: Change }) {
  const time = (label: string, value: string, set: (text: string) => void) => (
    <View style={check.time}>
      <Label>{label}</Label>
      <Field value={value} onChangeText={set} placeholder="HH:MM" keyboardType="numbers-and-punctuation" maxLength={5} accessibilityLabel={label} />
    </View>
  );
  return (
    <>
      <View style={check.times}>
        {time(AWAY_WORDS.startAt, form.from, (from) => change({ from }))}
        {time(AWAY_WORDS.notAfter, form.to, (to) => change({ to }))}
      </View>
      <Label>{AWAY_WORDS.atOnce}</Label>
      <Chips items={['1', '2', '3', '4', '5', '6'].map((key) => ({ key, label: key }))} selected={String(form.parallel)} onSelect={(key) => change({ parallel: Number(key) })} />
    </>
  );
}

const check = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center', justifyContent: 'flex-start', gap: spacing.sm },
  off: { opacity: 0.5 },
  text: { flex: 1 },
  times: { flexDirection: 'row', gap: spacing.md },
  time: { flex: 1 },
});
