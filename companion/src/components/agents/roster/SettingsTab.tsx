// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The Settings tab of an agent: who it is, what it runs on and what it may do. A choice is saved at once, a text when
// its field is left.

import { useRef, useState } from 'react';
import { ScrollView } from 'react-native';

import { agentKey, useAgentSend } from '@/agents/api';
import type { AgentTabProps } from '@/agents/tabs';
import { WeeklyLimit } from '@/components/agents/away/WeeklyLimit';
import { Hint, Label } from '@/components/form';
import { Section } from '@/components/project/Section';
import { queryClient } from '@/remote/query';
import { AGENT_NAME_MAX, AGENT_ROLE_MAX, type AgentDraft } from '@axiboard/shared/agent-profile';
import { SETTINGS_WORDS } from '@axiboard/shared/agents-roster-settings';
import { AllowedSettings } from './AllowedSettings';
import { LookPicker } from './LookPicker';
import { ResetAgent } from './ResetAgent';
import { RunsWithSettings } from './RunsWithSettings';
import { PendingTexts, TextSetting } from './TextSetting';

/**
 * One choice at a time, after the texts still being typed: a second tap does nothing until the profile is read again,
 * since a choice among the permissions or the tools is built on what is on screen.
 */
function useChoiceSave(profileId: string, texts: Set<() => void>) {
  const { send } = useAgentSend();
  const sending = useRef(false);
  // Until the profile is read again, longer than the write alone.
  const [busy, setBusy] = useState(false);
  const save = (change: AgentDraft) => {
    if (sending.current) return;
    sending.current = true;
    setBusy(true);
    texts.forEach((sendText) => sendText());
    void send('update-agent-profile', [profileId, change])
      .then(() => queryClient.invalidateQueries({ queryKey: agentKey('get-agent-profile', [profileId]) }))
      .finally(() => {
        sending.current = false;
        setBusy(false);
      });
  };
  return { busy, save };
}

export function SettingsTab({ profile, row }: AgentTabProps) {
  const [texts] = useState(() => new Set<() => void>());
  const { busy, save } = useChoiceSave(profile.id, texts);
  return (
    <PendingTexts.Provider value={texts}>
      <ScrollView contentContainerStyle={{ paddingBottom: 48 }} keyboardShouldPersistTaps="handled" automaticallyAdjustKeyboardInsets>
        <Section title="Identity">
          <Label>Name</Label>
          <TextSetting profileId={profile.id} label="Name" value={profile.name} maxLength={AGENT_NAME_MAX} autoCapitalize="sentences" draftOf={(name) => ({ name })} />
          <Label>What it is for</Label>
          <Hint>{SETTINGS_WORDS.purpose}</Hint>
          <TextSetting profileId={profile.id} label="What it is for" value={profile.role} maxLength={AGENT_ROLE_MAX} autoCapitalize="sentences" draftOf={(role) => ({ role })} />
          <Label>Icon and color</Label>
          <LookPicker icon={profile.icon} color={profile.color} disabled={busy} onPick={save} />
        </Section>
        <RunsWithSettings agent={profile} busy={busy} save={save} />
        <AllowedSettings agent={profile} busy={busy} save={save} />
        <WeeklyLimit profile={profile} />
        <ResetAgent profile={profile} row={row} />
      </ScrollView>
    </PendingTexts.Provider>
  );
}
