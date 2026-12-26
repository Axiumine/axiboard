// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { useState } from 'react';
import { Alert, StyleSheet, View } from 'react-native';

import { ErrorText, Hint, Label, PrimaryButton, SelectRow, SwitchRow } from '@/components/form';
import { Section, SectionLink } from '@/components/project/Section';
import { deleteOldData, useDatabaseSupported, useProjectData } from '@/database/queries';
import type { Project } from '@/projects/model';
import { spacing } from '@/theme';
import {
  OLD_DATA_AGES, OLD_DATA_HELP, OLD_DATA_PARTS, OLD_DATA_WARNING, USUAL_AGE, deletedText, oldPartText, projectSpaceText,
} from '@axiboard/shared/maintenance-text';
import type { OldDataDeleted, OldDataPart } from '@axiboard/shared/maintenance-types';
import { OLD_PARTS, dayMonthsAgo } from '@axiboard/shared/old-data';
import { CompactButton } from './DatabaseSection';

/** How old, which parts, with how much there is of each, and the button that deletes them after asking. */
function OldData({ project, onDeleted, onCancel }: { project: Project; onDeleted: (answer: OldDataDeleted) => void; onCancel: () => void }) {
  const [months, setMonths] = useState(String(USUAL_AGE));
  const [left, setLeft] = useState<readonly OldDataPart[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const day = dayMonthsAgo(Number(months), new Date());
  const query = useProjectData(project.id, day);
  const old = query.data?.old ?? null;
  const countOf = (part: OldDataPart): string | null => (old ? oldPartText(part, old) : null);
  const parts = OLD_PARTS.filter((part) => !left.includes(part) && countOf(part));

  const run = async () => {
    setBusy(true);
    setError('');
    try {
      onDeleted(await deleteOldData(project.id, day, parts));
    } catch (err) {
      setError((err as Error).message);
      setBusy(false);
    }
  };
  const ask = () => Alert.alert(`Delete what is from before ${day}?`, `${parts.map(countOf).join(', ')}.\n\n${OLD_DATA_WARNING}`, [
    { text: 'Cancel', style: 'cancel' },
    { text: 'Delete', style: 'destructive', onPress: () => { void run(); } },
  ]);

  return (
    <>
      <Label>Older than</Label>
      <SelectRow title="Older than" choices={OLD_DATA_AGES.map(({ months: count, label }) => ({ key: String(count), label }))} selected={months} onSelect={setMonths} />
      <Hint>{`Before ${day}`}</Hint>
      {OLD_DATA_PARTS.map(({ part, label, hint }) => {
        const count = countOf(part);
        return (
          <SwitchRow
            key={part}
            label={`${label}: ${count === null ? 'counting…' : count || 'nothing that old'}`}
            help={hint}
            value={!left.includes(part) && count !== ''}
            disabled={busy || count === ''}
            onChange={(on) => setLeft((before) => (on ? before.filter((one) => one !== part) : [...before, part]))}
          />
        );
      })}
      <ErrorText>{error || query.error?.message}</ErrorText>
      <View style={styles.actions}>
        <PrimaryButton danger compact label="Delete…" busyLabel="Deleting…" busy={busy} disabled={!parts.length} onPress={ask} />
        {busy ? null : <SectionLink label="Cancel" onPress={onCancel} />}
      </View>
    </>
  );
}

/**
 * About how much of the computer's database is of the project, and deleting what is old, in its Settings tab as on the desktop
 * (which offers any day too). Nothing on a computer that cannot say it.
 */
export function ProjectData({ project }: { project: Project }) {
  const supported = useDatabaseSupported();
  const { data, error } = useProjectData(project.id, null);
  const [open, setOpen] = useState(false);
  const [answer, setAnswer] = useState<OldDataDeleted | null>(null);
  if (!supported) return null;
  const choose = () => {
    setAnswer(null);
    setOpen(true);
  };
  const done = (deleted: OldDataDeleted) => {
    setAnswer(deleted);
    setOpen(false);
  };
  return (
    <Section title="Data">
      {data ? <Hint>{projectSpaceText(data.bytes)}</Hint> : null}
      <Hint>{OLD_DATA_HELP}</Hint>
      <ErrorText>{error?.message}</ErrorText>
      {answer ? <Hint>{deletedText(answer.deleted)}</Hint> : null}
      {answer?.canCompact ? <CompactButton /> : null}
      {open ? <OldData project={project} onDeleted={done} onCancel={() => setOpen(false)} /> : <SectionLink label="Delete old data…" onPress={choose} />}
    </Section>
  );
}

const styles = StyleSheet.create({ actions: { marginTop: spacing.md, gap: spacing.sm } });
