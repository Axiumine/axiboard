// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The form of a case, new, changed or filled in from work that was turned down. Saving it approves its commands.

import { useRef, useState } from 'react';
import { Alert, View } from 'react-native';

import { useAgentRequest } from '@/agents/api';
import { changeCase, closeCase, isCaseUnsaved, useOpenCase, type OpenCase } from '@/agents/away/case-store';
import { FactoryButton } from '@/components/factory/FactoryButton';
import { ErrorText, Field, Hint, Label, PrimaryButton } from '@/components/form';
import { Section } from '@/components/project/Section';
import { readTrialCase, TRIAL_NAME_MAX, TRIAL_REQUEST_MAX, type TrialCaseDraft } from '@axiboard/shared/agent-trials';
import { TRIAL_WORDS } from '@axiboard/shared/agents-away-trials';
import { styles } from './parts';
import { TrialExpectations } from './TrialExpectations';
import { TrialPlace } from './TrialPlace';

/** One save at a time: a new case sent twice is kept twice. */
function useSave(agentId: string) {
  const { run, error, busy } = useAgentRequest();
  const [bad, setBad] = useState<string | null>(null);
  const saving = useRef(false);
  const save = async ({ draft, opening }: OpenCase) => {
    if (saving.current) return;
    let read: TrialCaseDraft;
    try {
      // Only the fields of a draft, refused in the computer's own words.
      read = readTrialCase(draft);
    } catch (err) {
      return setBad(err instanceof Error ? err.message : String(err));
    }
    setBad(null);
    saving.current = true;
    const done = await run('save-agent-trial', [agentId, read]);
    saving.current = false;
    // Cancelled while it was saved, and another case opened: that one stays.
    if (done && useOpenCase.getState().open?.opening === opening) closeCase();
  };
  return { save, busy, error: bad ?? error };
}

function cancel(): void {
  if (!isCaseUnsaved()) return closeCase();
  Alert.alert(TRIAL_WORDS.discardWritten, undefined, [
    { text: 'Cancel', style: 'cancel' },
    { text: 'Discard', style: 'destructive', onPress: closeCase },
  ]);
}

export function TrialCaseEditor({ open, online }: { open: OpenCase; online: boolean }) {
  const { draft } = open;
  const { save, busy, error } = useSave(open.agentId);
  return (
    <Section title={draft.id ? draft.name || TRIAL_WORDS.cases : 'New case'}>
      <Label>{TRIAL_WORDS.name}</Label>
      <Field value={draft.name} onChangeText={(name) => changeCase({ name })} maxLength={TRIAL_NAME_MAX} accessibilityLabel={TRIAL_WORDS.name} autoCapitalize="sentences" />
      <Label>{TRIAL_WORDS.request}</Label>
      <Field value={draft.request} onChangeText={(request) => changeCase({ request })} maxLength={TRIAL_REQUEST_MAX} placeholder={TRIAL_WORDS.requestPlaceholder} accessibilityLabel={TRIAL_WORDS.request} multiline autoCapitalize="sentences" />
      <TrialPlace projectId={draft.projectId} folder={draft.folder} onPick={changeCase} />
      <Label>{TRIAL_WORDS.commit}</Label>
      <Field value={draft.commit} onChangeText={(commit) => changeCase({ commit })} mono accessibilityLabel={TRIAL_WORDS.commit} />
      <TrialExpectations list={draft.expectations} onChange={(expectations) => changeCase({ expectations })} />
      <Hint>{TRIAL_WORDS.commandsNote}</Hint>
      <ErrorText>{error}</ErrorText>
      <PrimaryButton label={TRIAL_WORDS.saveCase} busy={busy} disabled={!online} onPress={() => void save(open)} />
      <View style={styles.buttons}>
        <FactoryButton label="Cancel" onPress={cancel} />
      </View>
    </Section>
  );
}
