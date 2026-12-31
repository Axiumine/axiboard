// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The message about the weaker tests: into this device's composer of the session, never sent, or copied.
import * as Clipboard from 'expo-clipboard';
import { useState } from 'react';
import { Text, View } from 'react-native';

import { useAgentSend } from '@/agents/api';
import { putInComposer } from '@/agents/composer';
import { useSessionById } from '@/agents/quality/useSession';
import { FactoryButton } from '@/components/factory/FactoryButton';
import { useCapability, useConnection } from '@/store/connection';
import { findingsText } from '@axiboard/shared/agents-quality-checks';
import type { SessionBranchReport } from '@axiboard/shared/remote/dto-agents-checks';
import { Card, styles } from './parts';

export function WeakerChecks({ sessionId, report }: { sessionId: string; report: SessionBranchReport }) {
  const [done, setDone] = useState('');
  const { busy, send } = useAgentSend();
  const online = useConnection((s) => s.status.state === 'online');
  const can = useCapability('draft-branch-findings');
  const opencode = useSessionById(sessionId)?.runtime === 'opencode';
  const text = findingsText(report);
  const copy = () =>
    Clipboard.setStringAsync(text).then(
      () => setDone('Copied.'),
      () => setDone('Could not copy.'),
    );
  const put = async () => {
    if (busy) return;
    const answer = await send('draft-branch-findings', [sessionId, 'copy', report.repository]);
    if (!answer) return;
    putInComposer(sessionId, answer.text);
    setDone('It is in the prompt, not sent.');
  };
  return (
    <Card>
      <Text style={styles.title}>Weaker checks</Text>
      <Text style={styles.mono} selectable>
        {text}
      </Text>
      <View style={styles.actions}>
        {can && !opencode ? <FactoryButton label="Put in the prompt" disabled={busy || !online} onPress={() => void put()} /> : null}
        <FactoryButton label="Copy" onPress={() => void copy()} />
        <Text style={styles.note} accessibilityLiveRegion="polite">
          {done}
        </Text>
      </View>
    </Card>
  );
}
