// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The editor of a squad of agents, as the desktop's dialog: its words, its members with the part of each, and how they
// work together.
import { router } from 'expo-router';
import { useEffect, useState } from 'react';
import { ActivityIndicator } from 'react-native';

import { useAgentRead, useAgentRequest } from '@/agents/api';
import { ErrorText, Field, Hint, Label, PrimaryButton } from '@/components/form';
import { LearnPage, useLeaveGuard } from '@/components/agents/learn/LearnPage';
import { colors } from '@/theme';
import { SQUAD_HOW_MAX, SQUAD_NAME_MAX, SQUAD_PURPOSE_MAX, type SquadRow } from '@axiboard/shared/agent-squads';
import { SQUADS_WORDS, draftOfSquad, fieldsOfDraft, memberGroups } from '@axiboard/shared/agents-squads-text';
import { SquadMembers } from './SquadMembers';

/** `id`: the squad that is changed; none makes a new one. */
export function SquadScreen({ id }: { id: string | undefined }) {
  const squads = useAgentRead('get-agent-squads', []);
  const squad = squads.data?.squads.find((one) => one.id === id) ?? null;
  const isGone = !!id && !!squads.data && !squad;
  return (
    <LearnPage title={squad?.name ?? SQUADS_WORDS.create} needs="save-agent-squad">
      {squads.error ? <ErrorText>{squads.error.message}</ErrorText> : null}
      {isGone ? <Hint>This squad is not there any more.</Hint> : squads.data ? <Editor key={id ?? ''} squad={squad} squads={squads.data.squads} /> : squads.loading ? <ActivityIndicator color={colors.accent} /> : null}
    </LearnPage>
  );
}

function Editor({ squad, squads }: { squad: SquadRow | null; squads: readonly SquadRow[] }) {
  // What it was when it was opened: a change made elsewhere meanwhile does not take what is being written.
  const [first] = useState(() => draftOfSquad(squad));
  const [draft, setDraft] = useState(first);
  const [isSaved, setSaved] = useState(false);
  const catalog = useAgentRead('get-agent-catalog', []).data;
  const rows = useAgentRead('get-agent-profiles', []).data;
  const { run, busy, error } = useAgentRequest();
  useLeaveGuard(draft !== first && !isSaved, 'Discard what you wrote of this squad?');
  // The guard is off by the time the screen goes.
  useEffect(() => {
    if (isSaved) router.back();
  }, [isSaved]);
  const save = async () => {
    if (await run('save-agent-squad', [squad?.id ?? null, fieldsOfDraft(draft)])) setSaved(true);
  };
  const groups = catalog && rows ? memberGroups({ catalog, rows, squads }, squad, draft) : [];
  return (
    <>
      <Label>{SQUADS_WORDS.name}</Label>
      <Field value={draft.name} onChangeText={(name) => setDraft({ ...draft, name })} maxLength={SQUAD_NAME_MAX} accessibilityLabel={SQUADS_WORDS.name} />
      <Label>{SQUADS_WORDS.purpose}</Label>
      <Hint>{SQUADS_WORDS.purposeHint}</Hint>
      <Field value={draft.purpose} onChangeText={(purpose) => setDraft({ ...draft, purpose })} maxLength={SQUAD_PURPOSE_MAX} multiline accessibilityLabel={SQUADS_WORDS.purpose} />
      <Label>{SQUADS_WORDS.members}</Label>
      <SquadMembers members={draft.members} groups={groups} onChange={(members) => setDraft({ ...draft, members })} />
      <Label>{SQUADS_WORDS.how}</Label>
      <Hint>{SQUADS_WORDS.howHint}</Hint>
      <Field value={draft.how} onChangeText={(how) => setDraft({ ...draft, how })} maxLength={SQUAD_HOW_MAX} multiline accessibilityLabel={SQUADS_WORDS.how} />
      <ErrorText>{error}</ErrorText>
      <PrimaryButton label="Save" busy={busy} disabled={isSaved} onPress={() => void save()} />
    </>
  );
}
