// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What a session changed in Axiboard with its tools: when, what, the values before and after, and Undo for what can still
// be undone. The computer writes the words and says why an undo is refused.
import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { ActivityIndicator, Alert, StyleSheet, Text, View } from 'react-native';

import { ErrorText, Hint, MONO, PrimaryButton } from '@/components/form';
import { Sheet } from '@/components/Sheet';
import { request } from '@/store/connection';
import { colors, spacing } from '@/theme';
import type { SessionChangeDto } from '@axiboard/shared/remote/dto-session-extras';

function Lines({ sign, lines, added }: { sign: string; lines: string[]; added?: boolean }) {
  return (
    <>
      {lines.map((line, i) => (
        // The same value can be there twice.
        <Text key={`${i}:${line}`} style={[styles.line, added ? styles.added : styles.removed]}>{`${sign} ${line}`}</Text>
      ))}
    </>
  );
}

export function ChangesDialog({ sessionId, title, onClose }: { sessionId: string; title: string; onClose: () => void }) {
  const rows = useQuery({ queryKey: ['session-changes', sessionId], queryFn: () => request('get-session-changes', [sessionId]) });
  const [refusal, setRefusal] = useState<{ id: number; why: string } | null>(null);
  const [busy, setBusy] = useState<number | null>(null);

  const undo = async (id: number) => {
    setBusy(id);
    const answer = await request('undo-session-change', [sessionId, id]).catch((err: Error) => ({ ok: false as const, error: err.message }));
    setRefusal(answer.ok ? null : { id, why: answer.error });
    await rows.refetch();
    setBusy(null);
  };
  const ask = ({ id, what }: SessionChangeDto) =>
    Alert.alert('Undo this change?', what, [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Undo',
        style: 'destructive',
        onPress: () => {
          void undo(id);
        },
      },
    ]);

  return (
    <Sheet visible title={`Changes it made: ${title}`} closeLabel="Close" onClose={onClose}>
      <View style={styles.body}>
        {rows.isLoading ? <ActivityIndicator color={colors.accent} /> : null}
        {rows.isError ? <ErrorText>{(rows.error as Error).message}</ErrorText> : null}
        {rows.data && !rows.data.length ? <Hint>Nothing to show.</Hint> : null}
        {rows.data?.map((row) => (
          <View key={row.id} style={styles.change}>
            <Text style={styles.what}>{row.what}</Text>
            <Hint>
              {new Date(row.at).toLocaleString()}
              {row.undoneAt === null ? '' : ' · Undone'}
            </Hint>
            <Lines sign="-" lines={row.before} />
            <Lines sign="+" lines={row.after} added />
            {refusal?.id === row.id ? <ErrorText>{refusal.why}</ErrorText> : null}
            {row.canUndo ? <PrimaryButton compact label="Undo" busy={busy === row.id} disabled={busy !== null} onPress={() => ask(row)} /> : null}
          </View>
        ))}
      </View>
    </Sheet>
  );
}

const styles = StyleSheet.create({
  body: { paddingHorizontal: spacing.xl, paddingBottom: spacing.md, gap: spacing.md },
  change: { gap: 2, borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: colors.border, paddingTop: spacing.sm },
  what: { color: colors.text, fontSize: 14, fontWeight: '600' },
  line: { fontFamily: MONO, fontSize: 12, lineHeight: 17 },
  removed: { color: colors.danger },
  added: { color: colors.running },
});
