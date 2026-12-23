// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// "Download the history": which parts and which period, as on the computer; the computer writes the file, this device
// saves or shares it.
import Ionicons from '@expo/vector-icons/Ionicons';
import { useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import { PERIODS, sinceOf, type ActivityPeriod } from '@/activity/model';
import { Chips, PrimaryButton, SwitchRow } from '@/components/form';
import { Sheet } from '@/components/Sheet';
import { downloadPrepared, PREPARE_TIMEOUT_MS } from '@/downloads/prepared';
import { request, useCapability } from '@/store/connection';
import { colors, spacing } from '@/theme';
import { HISTORY_SECTIONS, historyUnavailable } from '@axiboard/shared/activity-text';
import type { ActivitySettings, HistorySection } from '@axiboard/shared/activity-types';

export function ActivityDownload({ projectId, settings }: { projectId: string; settings: ActivitySettings }) {
  const supported = useCapability('prepare-history-download');
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [off, setOff] = useState<ReadonlySet<HistorySection>>(() => new Set());
  const [period, setPeriod] = useState<ActivityPeriod>('all');
  if (!supported) return null;
  const sections = HISTORY_SECTIONS.filter((one) => !off.has(one.id) && historyUnavailable(one.id, settings) === null).map((one) => one.id);
  const toggle = (id: HistorySection) => {
    const next = new Set(off);
    if (!next.delete(id)) next.add(id);
    setOff(next);
  };
  const download = async () => {
    setBusy(true);
    setOpen(false);
    const since = sinceOf(period, Date.now());
    await downloadPrepared(() => request('prepare-history-download', [projectId, { sections, ...(since ? { since } : {}) }], { timeoutMs: PREPARE_TIMEOUT_MS }));
    setBusy(false);
  };
  return (
    <View style={styles.row}>
      <Pressable onPress={() => setOpen(true)} disabled={busy} accessibilityRole="button" accessibilityState={{ busy }} style={styles.button}>
        <Ionicons name="download-outline" size={15} color={colors.accent} />
        <Text style={styles.text}>{busy ? 'Writing the history…' : 'Download the history'}</Text>
      </Pressable>
      <Sheet visible={open} title="Download the history" onClose={() => setOpen(false)}>
        <View style={styles.sheet}>
          {HISTORY_SECTIONS.map(({ id, label, hint }) => {
            const reason = historyUnavailable(id, settings);
            return <SwitchRow key={id} label={label} help={reason ?? hint} value={reason === null && !off.has(id)} disabled={reason !== null} onChange={() => toggle(id)} />;
          })}
          <Chips items={PERIODS} selected={period} onSelect={setPeriod} />
          <PrimaryButton label="Download" disabled={!sections.length} onPress={download} />
        </View>
      </Sheet>
    </View>
  );
}

const styles = StyleSheet.create({
  row: { paddingHorizontal: spacing.lg, paddingTop: spacing.md },
  button: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm, paddingVertical: spacing.xs },
  text: { color: colors.accent, fontSize: 14 },
  sheet: { paddingHorizontal: spacing.lg, paddingBottom: spacing.md, gap: spacing.sm },
});
