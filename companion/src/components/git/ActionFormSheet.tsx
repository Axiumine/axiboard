// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What a Git Graph action asks before it runs: the desktop's dialog of it (@axiboard/shared/git-graph-form), as a sheet.
import { useState } from 'react';
import { StyleSheet, View } from 'react-native';

import { Chips, ErrorText, Field, Hint, Label, PrimaryButton, SwitchRow } from '@/components/form';
import { Sheet } from '@/components/Sheet';
import { spacing } from '@/theme';
import { isOn, listIn, startValues, textIn, type ActionForm, type FormAnswer, type FormField, type FormValues } from '@axiboard/shared/git-graph-form';

type Write = (id: string, value: FormValues[string]) => void;

/** A remote ticked or not among those chosen, in the order they are listed. */
const toggled = (names: readonly string[], chosen: readonly string[], name: string): string[] => names.filter((one) => (one === name ? !chosen.includes(one) : chosen.includes(one)));

function FieldRow({ field, values, write, onDone }: { field: FormField; values: FormValues; write: Write; onDone: () => void }) {
  if (field.kind === 'check') return <SwitchRow label={field.label} value={isOn(values, field.id)} onChange={(on) => write(field.id, on)} />;
  if (field.kind === 'remotes') {
    const chosen = listIn(values, field.id);
    return field.names.map((name) => <SwitchRow key={name} label={name} value={chosen.includes(name)} onChange={() => write(field.id, toggled(field.names, chosen, name))} />);
  }
  if (field.kind === 'choice') {
    return (
      <View style={styles.field}>
        <Label>{field.label}</Label>
        <Chips items={field.options.map(({ value, label }) => ({ key: value, label }))} selected={textIn(values, field.id)} onSelect={(value) => write(field.id, value)} />
      </View>
    );
  }
  const off = !!field.enabled && !field.enabled(values);
  return (
    <View style={[styles.field, off && styles.off]}>
      <Label>{field.label}</Label>
      <Field value={textIn(values, field.id)} onChangeText={(text) => write(field.id, text)} placeholder={field.placeholder} editable={!off} multiline={field.lines} autoFocus={field.name} selectTextOnFocus={field.name} accessibilityLabel={field.label} onSubmitEditing={field.lines ? undefined : onDone} />
    </View>
  );
}

type Props = {
  form: ActionForm;
  /** The commit or the stash it is about, under the title. */
  about: string;
  /** What the computer says while it runs. */
  progress: string;
  /** Runs it: an error keeps the sheet open, to correct it or try again. */
  onSend: (values: FormValues) => Promise<FormAnswer | null>;
  /** Left before it is sent, or while it runs: it then goes on, over the history. */
  onClose: () => void;
};

export function ActionFormSheet({ form, about, progress, onSend, onClose }: Props) {
  const [values, setValues] = useState<FormValues>(() => startValues(form));
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const write: Write = (id, value) => setValues((all) => ({ ...all, [id]: value }));
  const send = async () => {
    if (busy) return;
    const wrong = form.check?.(values) ?? '';
    setError(wrong);
    if (wrong) return;
    setBusy(true);
    const answer = await onSend(values);
    setBusy(false);
    setError(answer?.error ?? '');
  };
  return (
    <Sheet visible title={form.title} onClose={onClose} closeLabel={busy ? 'Hide' : 'Cancel'}>
      <View style={styles.content}>
        <Hint>{about}</Hint>
        {form.warning ? <Hint>{form.warning}</Hint> : null}
        {form.fields
          .filter((field) => !field.shown || field.shown(values))
          .map((field) => (
            <FieldRow key={field.id} field={field} values={values} write={write} onDone={() => void send()} />
          ))}
        <ErrorText>{error}</ErrorText>
        <PrimaryButton label={form.submit} busyLabel={progress || `${form.submit}…`} busy={busy} danger={form.danger} onPress={() => void send()} />
      </View>
    </Sheet>
  );
}

const styles = StyleSheet.create({
  content: { paddingHorizontal: spacing.xl, paddingBottom: spacing.lg },
  field: { gap: spacing.xs },
  off: { opacity: 0.5 },
});
