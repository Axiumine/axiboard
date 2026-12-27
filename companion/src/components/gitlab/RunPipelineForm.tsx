// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { router } from 'expo-router';
import { useState } from 'react';
import { ActivityIndicator, Pressable, ScrollView, Text, View } from 'react-native';

import { Chips, ErrorText, Field, formStyles, Hint, Label, PrimaryButton, SelectRow } from '@/components/form';
import type { GitlabRef, RunVariable } from '@/gitlab/model';
import { editPipelines, setGitlabNotice, useRunForm } from '@/gitlab/queries';
import { colors } from '@/theme';
import { openPipeline, s } from './parts';

type Row = { id: number; key: string; value: string; type: 'env_var' | 'file'; options: string[]; description: string };

const TYPES = [
  { key: 'env_var', label: 'Variable' },
  { key: 'file', label: 'File' },
] as const;

let rowIds = 0;
const rowOf = (key = '', value = '', options: string[] = [], description = ''): Row => ({ id: ++rowIds, key, value, type: 'env_var', options, description });

/** The variables the CI file declares, as rows: what was already typed for a name is kept. */
function offered(declared: RunVariable[], typed: Row[]): Row[] {
  const known = new Map(typed.map((row) => [row.key, row]));
  const declaredRows = declared.map((d) => ({ ...rowOf(d.key, known.get(d.key)?.value ?? d.value, d.options, d.description), type: known.get(d.key)?.type ?? ('env_var' as const) }));
  return [...declaredRows, ...typed.filter((row) => row.key && !declared.some((d) => d.key === row.key))];
}

function VariableRow({ row, onChange, onRemove }: { row: Row; onChange: (next: Row) => void; onRemove: () => void }) {
  return (
    <View>
      <Field value={row.key} onChangeText={(key) => onChange({ ...row, key })} placeholder="Name" autoCapitalize="none" autoCorrect={false} mono />
      {row.options.length ? (
        <SelectRow title={row.key} choices={row.options.map((o) => ({ key: o, label: o }))} selected={row.value} onSelect={(value) => onChange({ ...row, value })} />
      ) : (
        <Field value={row.value} onChangeText={(value) => onChange({ ...row, value })} placeholder="Value" autoCapitalize="none" autoCorrect={false} mono />
      )}
      {row.description ? <Hint>{row.description}</Hint> : null}
      <Chips items={TYPES} selected={row.type} onSelect={(type) => onChange({ ...row, type })} />
      <Pressable onPress={onRemove} accessibilityRole="button" accessibilityLabel="Remove the variable">
        <Text style={s.link}>Remove</Text>
      </Pressable>
    </View>
  );
}

/** "Run pipeline": the branch or tag to run on, and the variables to run it with, as the desktop's dialog. */
export function RunPipelineForm({ gitlabRef }: { gitlabRef: GitlabRef }) {
  const [typed, setTyped] = useState('');
  const [picked, setPicked] = useState<string | undefined>(undefined);
  const form = useRunForm(gitlabRef, picked, typed === picked ? '' : typed.trim());
  const ok = form.data?.ok ? form.data : null;
  const [rows, setRows] = useState<Row[]>([]);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  // The variables of the file at the chosen ref, offered once per ref read (state derived while rendering).
  const [seen, setSeen] = useState('');
  if (ok && ok.ref !== seen) {
    setSeen(ok.ref);
    setRows(offered(ok.variables, rows));
    if (!typed) {
      setTyped(ok.ref);
      setPicked(ok.ref);
    }
  }

  const pick = (name: string) => {
    setTyped(name);
    setPicked(name);
  };
  const submit = async () => {
    const at = typed.trim();
    if (!at) {
      setError('Pick the branch or the tag to run on.');
      return;
    }
    setBusy(true);
    setError('');
    const variables = rows.filter((row) => row.key.trim()).map((row) => ({ key: row.key.trim(), value: row.value, variableType: row.type }));
    const answer = await editPipelines(gitlabRef, { kind: 'run', ref: at, variables });
    setBusy(false);
    if (!answer.ok) {
      setError(answer.error || 'GitLab did not run the pipeline.');
      return;
    }
    setGitlabNotice(gitlabRef.projectId, { kind: 'ok', text: answer.message || 'Done.' });
    router.back();
    if (answer.pipelineId) openPipeline(gitlabRef, answer.pipelineId);
  };

  const names = ok ? [...new Set([...ok.branches, ...ok.tags])].slice(0, 12) : [];
  return (
    <ScrollView style={formStyles.screen} contentContainerStyle={formStyles.content} keyboardShouldPersistTaps="handled">
      <Label>Branch or tag</Label>
      <Field value={typed} onChangeText={setTyped} onEndEditing={() => typed.trim() && setPicked(typed.trim())} autoCapitalize="none" autoCorrect={false} mono />
      <View style={s.buttons}>
        {names.map((name) => (
          <Pressable key={name} onPress={() => pick(name)} style={({ pressed }) => [s.button, typed === name && s.primary, pressed && s.pressed]} accessibilityRole="button">
            <Text style={[s.buttonText, typed === name && s.primaryText]} numberOfLines={1}>
              {name}
            </Text>
          </Pressable>
        ))}
      </View>
      {form.isFetching ? <ActivityIndicator color={colors.accent} /> : null}
      {form.data && !form.data.ok ? <ErrorText>{form.data.error || 'GitLab could not be read.'}</ErrorText> : null}
      {form.error ? <ErrorText>{form.error.message}</ErrorText> : null}
      <Label>Variables</Label>
      <Hint>Used for this pipeline only.</Hint>
      {rows.map((row) => (
        <VariableRow key={row.id} row={row} onChange={(next) => setRows(rows.map((r) => (r.id === row.id ? next : r)))} onRemove={() => setRows(rows.filter((r) => r.id !== row.id))} />
      ))}
      <Pressable onPress={() => setRows([...rows, rowOf()])} accessibilityRole="button">
        <Text style={s.link}>Add a variable</Text>
      </Pressable>
      {error ? <ErrorText>{error}</ErrorText> : null}
      <PrimaryButton label="Run pipeline" busy={busy} busyLabel="Starting…" onPress={submit} />
    </ScrollView>
  );
}
