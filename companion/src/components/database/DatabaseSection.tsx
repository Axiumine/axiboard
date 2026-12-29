// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { useState } from 'react';
import { StyleSheet, View } from 'react-native';

import { ErrorText, Hint, PrimaryButton } from '@/components/form';
import { Section } from '@/components/project/Section';
import { compactDatabase, useDatabaseSpace, useDatabaseSupported } from '@/database/queries';
import { spacing } from '@/theme';
import { COMPACT_HELP, compactedText, notCompactedText, spaceText } from '@axiboard/shared/maintenance-text';

/** The button that gives the empty part of the computer's database back to its disk, and what came of it. */
export function CompactButton({ compacting = false }: { compacting?: boolean }) {
  const [busy, setBusy] = useState(false);
  const [said, setSaid] = useState('');
  const [error, setError] = useState('');
  const compact = async () => {
    setBusy(true);
    setSaid('');
    setError('');
    try {
      setSaid(compactedText(await compactDatabase()));
    } catch (err) {
      setError(notCompactedText((err as Error).message));
    } finally {
      setBusy(false);
    }
  };
  return (
    <>
      {said ? <Hint>{said}</Hint> : null}
      <ErrorText>{error}</ErrorText>
      <View style={styles.action}>
        <PrimaryButton
          compact
          label="Compact now"
          busyLabel="Compacting…"
          busy={busy || compacting}
          onPress={() => {
            void compact();
          }}
        />
      </View>
    </>
  );
}

/** The room the computer's database takes, at the end of the Application tab, as in the desktop's settings. Nothing on a computer that cannot say it. */
export function DatabaseSection() {
  const supported = useDatabaseSupported();
  const { data, error } = useDatabaseSpace();
  if (!supported) return null;
  return (
    <Section title="Database">
      {data ? <Hint>{spaceText(data)}</Hint> : null}
      <Hint>{COMPACT_HELP}</Hint>
      <ErrorText>{error?.message}</ErrorText>
      {data ? <CompactButton compacting={data.compacting} /> : null}
    </Section>
  );
}

const styles = StyleSheet.create({ action: { marginTop: spacing.md } });
