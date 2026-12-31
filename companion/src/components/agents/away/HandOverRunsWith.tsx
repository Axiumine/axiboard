// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What the sessions of a hand over run with and are allowed to do, shown before the work is handed over.

import { useQuery } from '@tanstack/react-query';
import { useEffect } from 'react';
import { Text } from 'react-native';

import { AGENT_CLI_LABELS, BILLING_LABELS } from '@/agents/model';
import { permissionLines } from '@/agents/quality/permissions';
import { useAgentCheck } from '@/agents/queries';
import { Label } from '@/components/form';
import { request, useConnection } from '@/store/connection';
import type { AgentProfileRow } from '@axiboard/shared/agent-profile';
import { styles } from './parts';

/** `folder` is where the sessions work (its worktree); `settingsFolder` is whose settings the computer starts them with. */
type Props = { agent: AgentProfileRow; projectId: string; folder: string; settingsFolder: string; onShown: (shown: boolean) => void };

function Checked({ agent, projectId, folder, account }: Pick<Props, 'agent' | 'projectId' | 'folder'> & { account?: string }) {
  const { check, loading, error } = useAgentCheck({ profileId: agent.id, projectId, projectPath: folder, cli: null, readOnly: false, ...(account ? { claudeConfigDir: account } : {}) });
  if (loading) return <Text style={styles.note}>Checking before the start…</Text>;
  if (error) return <Text style={styles.warn}>{error.message}</Text>;
  if (!check) return null;
  if ('error' in check) return <Text style={styles.warn}>{check.error}</Text>;
  const billing = BILLING_LABELS[check.billing];
  return (
    <>
      {check.account ? <Text style={styles.note}>Account: {check.account}</Text> : null}
      {check.problems.map((problem) => (
        <Text key={problem.code} style={styles.warn}>
          {problem.text}
        </Text>
      ))}
      {[...(billing ? [billing] : []), ...check.notes].map((note) => (
        <Text key={note} style={styles.note}>
          {note}
        </Text>
      ))}
    </>
  );
}

export function HandOverRunsWith({ agent, projectId, folder, settingsFolder, onShown }: Props) {
  const online = useConnection((s) => s.status.state === 'online');
  const read = useQuery({ queryKey: ['effective-settings', settingsFolder], queryFn: () => request('get-effective-settings', [settingsFolder]), enabled: online, staleTime: 0 });
  const settings = read.data as Record<string, unknown> | null | undefined;
  const shown = settings !== undefined;
  const account = typeof settings?.claudeConfigDir === 'string' && settings.claudeConfigDir ? settings.claudeConfigDir : undefined;
  // What was kept from before is not what the folder says now: the button waits for the new read.
  const fresh = shown && !read.isFetching;
  useEffect(() => onShown(fresh), [fresh, onShown]);
  return (
    <>
      <Label>Runs with</Label>
      <Text style={styles.note}>
        {AGENT_CLI_LABELS[agent.cli]}, {agent.model || 'default model'}, {agent.effort || 'default'} effort
      </Text>
      {shown ? (
        permissionLines(agent, settings ?? {}).map((line) => (
          <Text key={line.key} style={line.loose ? styles.warn : styles.text}>
            {line.label}: {line.value} ({line.fromAgent ? 'of the agent' : 'of the project'})
          </Text>
        ))
      ) : (
        <Text style={styles.note}>{read.error?.message ?? 'Reading the permissions…'}</Text>
      )}
      {shown ? <Checked agent={agent} projectId={projectId} folder={folder} account={account} /> : null}
    </>
  );
}
