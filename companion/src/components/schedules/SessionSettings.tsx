// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { useQuery } from '@tanstack/react-query';
import { StyleSheet, Switch, Text, View } from 'react-native';

import { OptionsForm, type Options } from '@/components/OptionsForm';
import { request, useConnection } from '@/store/connection';
import { colors, spacing } from '@/theme';

/** A schedule's own session settings, by CLI: only what differs from the folder's defaults. */
export type Configs = Record<string, Record<string, unknown>>;

interface Context {
  error?: string;
  target?: { projectPath: string };
  runtime?: string;
}

/** "Session Settings": the folder's defaults, or the task's own, for the CLI and folder it would run with. */
export function SessionSettings({ place, configs, onChange }: { place: Record<string, unknown>; configs: Configs; onChange: (configs: Configs) => void }) {
  const online = useConnection((s) => s.status.state === 'online');
  const context = useQuery({
    queryKey: ['schedule-context', place],
    queryFn: () => request<Context>('get-schedule-context', [place]),
    enabled: online,
  });
  const projectPath = context.data?.target?.projectPath;
  const runtime = context.data?.runtime || 'claude';
  const defaults = useQuery({
    queryKey: ['effective-settings', projectPath],
    queryFn: () => request<Options>('get-effective-settings', [projectPath]),
    enabled: online && !!projectPath,
  });
  if (!projectPath) return context.data?.error ? <Text style={styles.hint}>{context.data.error}</Text> : null;
  const own = configs[runtime];
  const custom = !!own;
  const toggle = (on: boolean) => {
    const next = { ...configs };
    if (on) next[runtime] = {};
    else delete next[runtime];
    onChange(next);
  };
  const values = { ...(defaults.data || {}), ...own };
  // Only what was changed here is kept, over what the folder says.
  const changed = (next: Options) =>
    onChange({
      ...configs,
      [runtime]: { ...own, ...Object.fromEntries(Object.entries(next).filter(([key, value]) => value !== values[key])) },
    });
  return (
    <View style={styles.block}>
      <View style={styles.row}>
        <View style={styles.flex}>
          <Text style={styles.label}>Customize session settings</Text>
          <Text style={styles.hint}>Off: the defaults of {projectPath}</Text>
        </View>
        <Switch value={custom} onValueChange={toggle} trackColor={{ true: colors.accent }} />
      </View>
      {custom ? <OptionsForm runtime={runtime} values={values} onChange={changed} /> : null}
    </View>
  );
}

const styles = StyleSheet.create({
  block: { gap: spacing.sm, marginTop: spacing.md },
  row: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
  flex: { flex: 1, minWidth: 0 },
  label: { color: colors.text, fontSize: 15 },
  hint: { color: colors.textFaint, fontSize: 12 },
});
