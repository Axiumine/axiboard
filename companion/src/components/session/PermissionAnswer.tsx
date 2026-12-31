// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Claude's permission, above the composer within reach of the thumb: what it wants to run, whole, and Deny or Allow.
import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { Alert, StyleSheet, View } from 'react-native';

import { useSettled } from '@/components/confirmations/use-settled';
import { NeedCard } from '@/components/needs/NeedCard';
import { request, useCapability, useConnection } from '@/store/connection';
import { spacing } from '@/theme';

/** A computer says that a session waits, not that what it waits for changed: read again while it does. */
const AGAIN_MS = 3000;

function useAskedPermission(sessionId: string) {
  const supported = useCapability('get-asked-permission');
  const waits = useConnection((s) => !!s.live[sessionId]?.attention || s.notices.attention.has(sessionId));
  const enabled = supported && waits;
  const query = useQuery({ queryKey: ['asked-permission', sessionId], queryFn: () => request('get-asked-permission', [sessionId]), enabled, refetchInterval: AGAIN_MS, meta: { quiet: true } });
  return { call: enabled ? (query.data ?? null) : null, reload: query.refetch };
}

export function PermissionAnswer({ sessionId }: { sessionId: string }) {
  const { call, reload } = useAskedPermission(sessionId);
  const online = useConnection((s) => s.status.state === 'online');
  const [busy, setBusy] = useState('');
  // An answer given to what has just appeared under the finger may be meant for what was there.
  const settled = useSettled(call?.callId ?? '');
  if (!call) return null;
  const answer = async (yes: boolean) => {
    setBusy(call.callId);
    try {
      const result = await request('answer-permission', [sessionId, call.callId, yes]);
      if ('error' in result) Alert.alert('Could not answer', result.error);
    } catch (error) {
      Alert.alert('Could not answer', (error as Error).message);
    }
    await reload();
    setBusy('');
  };
  const disabled = !online || !settled || busy === call.callId;
  return (
    <View style={styles.box}>
      <NeedCard
        title={call.tool === 'Bash' ? 'Claude wants to run' : `Claude wants to use ${call.tool}`}
        code={call.text}
        buttons={[
          { label: 'Deny', disabled, onPress: () => void answer(false) },
          { label: 'Allow', primary: true, disabled, onPress: () => void answer(true) },
        ]}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  box: { paddingHorizontal: spacing.md, paddingBottom: spacing.sm },
});
