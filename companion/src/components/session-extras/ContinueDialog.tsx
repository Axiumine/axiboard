// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The desktop's "Continue in…" window: a new session, of the same CLI or another, that carries on the work of this one and
// may read it. The computer chooses the folder and writes the start of the first prompt.
import { useQuery } from '@tanstack/react-query';
import { router } from 'expo-router';
import { useState } from 'react';
import { ActivityIndicator, Alert, StyleSheet, View } from 'react-native';

import { useContinueAgent } from '@/agents/actions/useContinueAgent';
import { useMounted } from '@/agents/knowledge/hooks';
import { Chips, ErrorText, Field, Hint, Label, PrimaryButton, SwitchRow } from '@/components/form';
import { OptionsForm, type Options } from '@/components/OptionsForm';
import { Sheet } from '@/components/Sheet';
import { refreshSessionLists } from '@/sessions/refresh';
import { request, useConnection } from '@/store/connection';
import { colors, spacing } from '@/theme';
import type { ContinuationPlanDto } from '@axiboard/shared/remote/dto-session-extras';
import { fieldsFor } from '@axiboard/shared/session-config';

/** The new session works in the old one's folder: a new worktree would not have its uncommitted changes. */
const WITHOUT = ['worktree', 'worktreeName'];
/** Who gets what the new session reads. */
const PROVIDERS: Record<string, string> = { claude: 'Anthropic', codex: 'OpenAI', opencode: 'the provider of the OpenCode model' };

type Props = { sessionId: string; cli?: string; onClose: () => void };

/** Mounted only while it is open. `cli` is picked first; the old session's when left out. */
export function ContinueDialog({ sessionId, cli, onClose }: Props) {
  const plan = useQuery({ queryKey: ['continuation', sessionId], queryFn: () => request('plan-continuation', [sessionId]), gcTime: 0 });
  const data = plan.data && !('error' in plan.data) ? plan.data : null;
  const problem = plan.data && 'error' in plan.data ? plan.data.error : plan.error?.message;
  return (
    <Sheet visible title={data ? `Continue session — ${data.title}` : 'Continue session'} onClose={onClose}>
      <View style={styles.body}>
        {plan.isLoading ? <ActivityIndicator color={colors.accent} /> : null}
        <ErrorText>{problem}</ErrorText>
        {data ? <Form sessionId={sessionId} plan={data} first={cli ?? data.cli} onClose={onClose} /> : null}
      </View>
    </Sheet>
  );
}

function Form({ sessionId, plan, first, onClose }: { sessionId: string; plan: ContinuationPlanDto; first: string; onClose: () => void }) {
  const harnesses = useQuery({ queryKey: ['harnesses'], queryFn: () => request('get-harnesses') });
  const defaults = useQuery({ queryKey: ['effective-settings', plan.projectPath], queryFn: () => request<Options>('get-effective-settings', [plan.projectPath]) });
  const clis = (harnesses.data ?? []).filter((h) => h.enabled).map((h) => ({ key: h.id, label: h.label }));
  const [picked, setPicked] = useState(first);
  const runtime = clis.some((c) => c.key === picked) ? picked : (clis[0]?.key ?? plan.cli);
  const [instructions, setInstructions] = useState(plan.instructions);
  const [edits, setEdits] = useState<Options>({});
  const [shown, setShown] = useState(false);
  const [busy, setBusy] = useState(false);
  const mounted = useMounted();
  const agent = useContinueAgent({
    runtime,
    setRuntime: (cli) => {
      setPicked(cli);
      setEdits({});
    },
    projectPath: plan.projectPath,
    agentId: plan.agentProfileId ?? null,
    projectId: plan.projectId ?? undefined,
  });
  const keys = new Set(
    fieldsFor(runtime)
      .map((f) => f.key)
      .filter((key) => !WITHOUT.includes(key)),
  );
  const options = Object.fromEntries(Object.entries({ ...(defaults.data ?? {}), ...edits }).filter(([key]) => keys.has(key)));

  const start = async () => {
    setBusy(true);
    try {
      const may = await agent.mayStart();
      // Closed while the agent was checked: nothing starts.
      if (!mounted.current) return;
      if (!may) return setBusy(false);
      // With "Runs with" on screen the dialog's own settings are not, and are not sent.
      const sent = agent.replaces ? agent.options : { ...options, ...agent.options };
      const result = await request('continue-session', [sessionId, { runtime, options: sent, instructions }]);
      if (result.error || !result.sessionId) throw new Error(result.error || 'Could not start the session');
      await useConnection.getState().refreshLive();
      refreshSessionLists();
      onClose();
      router.push({ pathname: '/session/[id]', params: { id: result.sessionId, tab: 'terminal' } });
    } catch (err: any) {
      setBusy(false);
      Alert.alert('Could not start', err.message);
    }
  };

  return (
    <>
      {agent.element}
      <Label>CLI</Label>
      <Chips
        items={clis}
        selected={runtime}
        onSelect={(key) => {
          setPicked(key);
          setEdits({});
        }}
      />
      <Label>Instructions</Label>
      <Field value={instructions} onChangeText={setInstructions} multiline maxLength={4000} accessibilityLabel="Instructions" autoCapitalize="sentences" />
      {plan.running ? <ErrorText>The old session is still running in this folder. Stop it first so two agents do not edit the same files.</ErrorText> : null}
      <Hint>The new session can read this conversation, including what its tools read and answered. A copy of the messages is saved on the computer for up to 30 days.</Hint>
      {runtime !== plan.cli || runtime === 'opencode' ? <Hint>{`What it reads is sent to ${PROVIDERS[runtime] ?? runtime}.`}</Hint> : null}
      {agent.replaces ? null : <OptionsForm runtime={runtime} values={options} onChange={setEdits} without={WITHOUT} />}
      <SwitchRow label="Added before your instructions" value={shown} onChange={setShown} />
      {shown ? <Hint>{plan.head}</Hint> : null}
      <PrimaryButton label="Start" busy={busy} disabled={defaults.isLoading || !clis.length || !agent.ready} onPress={start} />
    </>
  );
}

const styles = StyleSheet.create({
  body: { paddingHorizontal: spacing.xl, paddingBottom: spacing.md, gap: spacing.sm },
});
