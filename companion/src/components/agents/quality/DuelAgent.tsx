// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// One of the two agents of a try: which one, and what its session would run with and be allowed to do.
import { Text } from 'react-native';

import { BILLING_LABELS } from '@/agents/model';
import { permissionLines } from '@/agents/quality/permissions';
import { useAgentCheck } from '@/agents/queries';
import { Label, SelectRow } from '@/components/form';
import type { AgentProfileRow } from '@axiboard/shared/agent-profile';
import { Card, styles } from './parts';

type Props = {
  label: string;
  agents: readonly AgentProfileRow[];
  agent: AgentProfileRow;
  onPick: (id: string) => void;
  projectId: string;
  folder: string;
  /** The folder's settings; undefined until they are read. */
  settings: Record<string, unknown> | undefined;
};

function Check({ agent, projectId, folder }: { agent: AgentProfileRow; projectId: string; folder: string }) {
  const { check, loading, error } = useAgentCheck({ profileId: agent.id, projectId, projectPath: folder, cli: null, readOnly: false });
  if (loading) return <Text style={styles.note}>Checking before the start…</Text>;
  if (error) return <Text style={styles.danger}>{error.message}</Text>;
  if (!check) return null;
  if ('error' in check) return <Text style={styles.danger}>{check.error}</Text>;
  const billing = BILLING_LABELS[check.billing];
  return (
    <>
      {check.account ? <Text style={styles.note}>Account: {check.account}</Text> : null}
      {check.problems.map((problem) => (
        <Text key={problem.code} style={problem.level === 'stop' ? styles.danger : styles.warn}>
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

export function DuelAgent({ label, agents, agent, onPick, projectId, folder, settings }: Props) {
  return (
    <>
      <Label>{label}</Label>
      <SelectRow title={label} choices={agents.map((one) => ({ key: one.id, label: `${one.name} (${one.cli})` }))} selected={agent.id} onSelect={onPick} />
      <Card>
        <Text style={styles.title}>Runs with</Text>
        <Text style={styles.note}>
          {agent.cli}, {agent.model || 'default model'}, {agent.effort || 'default'} effort
        </Text>
        {settings ? (
          permissionLines(agent, settings).map((line) => (
            <Text key={line.key} style={line.loose ? styles.warn : styles.text}>
              {line.label}: {line.value} ({line.fromAgent ? 'of the agent' : 'of the folder'})
            </Text>
          ))
        ) : (
          <Text style={styles.note}>Reading the permissions…</Text>
        )}
        <Check agent={agent} projectId={projectId} folder={folder} />
      </Card>
    </>
  );
}
