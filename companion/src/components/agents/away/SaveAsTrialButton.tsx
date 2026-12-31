// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// "Save as a trial for…": work that was turned down becomes a case of an agent, filled in and not saved until the user
// saves it.

import { useState } from 'react';
import { Alert } from 'react-native';

import { askAgents } from '@/agents/api';
import { openCase } from '@/agents/away/case-store';
import { putHandoff } from '@/agents/handoff';
import { openAgentPage } from '@/agents/routes';
import { FactoryButton } from '@/components/factory/FactoryButton';
import { Sheet } from '@/components/Sheet';
import { OWN_WINDOW } from '@/shell/own-window';
import { useCapability, useConnection } from '@/store/connection';
import { TRIAL_WORDS } from '@axiboard/shared/agents-away-trials';
import type { TrialDraftRequest } from '@axiboard/shared/remote/dto-agents-trials';

type Agent = { id: string; name: string };

/** The fields the computer takes, and no empty one. */
function asked({ projectId, folder, head, base, title }: TrialDraftRequest): TrialDraftRequest {
  return { projectId, folder, head, ...(base ? { base } : {}), title: title.slice(0, 4096) };
}

function useSaveAsTrial(request: TrialDraftRequest) {
  const [busy, setBusy] = useState(false);
  const [agents, setAgents] = useState<Agent[] | null>(null);
  const run = async (work: () => Promise<void>) => {
    if (busy) return;
    setBusy(true);
    try {
      await work();
    } catch (err) {
      Alert.alert('That did not work', err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  };
  const list = () =>
    run(async () => {
      const active = (await askAgents('get-agent-profiles', [])).filter((row) => row.status === 'active');
      if (active.length) setAgents(active);
      else Alert.alert(TRIAL_WORDS.noAgentForTrial);
    });
  const fill = (agentId: string) =>
    run(async () => {
      const draft = await askAgents('draft-agent-trial', [asked(request)], { timeoutMs: 120_000 });
      if (OWN_WINDOW === null) return openCase(agentId, draft, undefined, () => openAgentPage(agentId, 'trials'));
      // A window of its own has no Trials tab: the main one takes the case, and asks there what it would discard.
      putHandoff('trialDraft', { profileId: agentId, draft });
      openAgentPage(agentId, 'trials');
    });
  return { busy, agents, list, fill, close: () => setAgents(null) };
}

export function SaveAsTrialButton({ request }: { request: TrialDraftRequest }) {
  const supported = useCapability('draft-agent-trial');
  const online = useConnection((s) => s.status.state === 'online');
  const { busy, agents, list, fill, close } = useSaveAsTrial(request);
  if (!supported) return null;
  return (
    <>
      <FactoryButton label={TRIAL_WORDS.saveAs} disabled={busy || !online} onPress={() => void list()} />
      <Sheet visible={!!agents} title={TRIAL_WORDS.saveAsHead} options={(agents ?? []).map((agent) => ({ label: agent.name, onPress: () => void fill(agent.id) }))} onClose={close} />
    </>
  );
}
