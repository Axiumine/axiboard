// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The drafts of a new agent: from a description, to correct before it is created; from a project, with the commands and
// first memories to tick, each with the part of the repository it comes from. Also the answers to the questions.

import { useState } from 'react';
import { View } from 'react-native';

import { useAgentRequest } from '@/agents/api';
import { ErrorText, Field, Hint, Label, PrimaryButton, SwitchRow } from '@/components/form';
import { useConnection } from '@/store/connection';
import { AGENT_INSTRUCTIONS_MAX, AGENT_NAME_MAX, AGENT_ROLE_MAX } from '@axiboard/shared/agent-profile';
import { LEARN_WORDS } from '@axiboard/shared/agents-learn-words';
import type { AgentLearnRequest, AgentLearnResult } from '@axiboard/shared/remote/dto-agents-learn';
import { TextBlock } from './PackageParts';

type Result<Kind> = Extract<AgentLearnResult, { kind: Kind }>;
type Identity = { name: string; role: string };

export function AnswerFields({ questions, description, answers, onAnswer, onAsk }: { questions: readonly string[]; description: string; answers: Record<string, string>; onAnswer: (question: string, answer: string) => void; onAsk: (request: AgentLearnRequest) => void }) {
  const online = useConnection((s) => s.status.state === 'online');
  const ask = () => onAsk({ kind: 'draft', description, answers: questions.map((question) => ({ question, answer: answers[question] ?? '' })) });
  return (
    <>
      {questions.map((question) => (
        <View key={question}>
          <Label>{question}</Label>
          <Field value={answers[question] ?? ''} onChangeText={(answer) => onAnswer(question, answer)} multiline maxLength={1000} autoCapitalize="sentences" autoCorrect spellCheck accessibilityLabel={question} />
        </View>
      ))}
      <Hint>{LEARN_WORDS.seeFirst}</Hint>
      <PrimaryButton label="Continue" disabled={!online} onPress={ask} />
    </>
  );
}

function IdentityFields({ value, onChange }: { value: Identity; onChange: (value: Identity) => void }) {
  return (
    <>
      <Label>Name</Label>
      <Field value={value.name} onChangeText={(name) => onChange({ ...value, name })} maxLength={AGENT_NAME_MAX} autoCapitalize="words" accessibilityLabel="Name" />
      <Label>Role</Label>
      <Field value={value.role} onChangeText={(role) => onChange({ ...value, role })} maxLength={AGENT_ROLE_MAX} autoCapitalize="sentences" accessibilityLabel="Role" />
    </>
  );
}

export function DraftResult({ result, onEdit, onCreated }: { result: Result<'draft'>; onEdit: () => void; onCreated: (profileId: string) => void }) {
  const [draft, setDraft] = useState({ name: result.name, role: result.role, instructions: result.instructions });
  const online = useConnection((s) => s.status.state === 'online');
  const { busy, error, run } = useAgentRequest();
  const change = (next: Partial<typeof draft>) => {
    setDraft({ ...draft, ...next });
    onEdit();
  };
  const create = async () => {
    const made = await run('create-agent-profile', [draft]);
    if (made) onCreated(made.id);
  };
  return (
    <>
      <IdentityFields value={draft} onChange={({ name, role }) => change({ name, role })} />
      <Label>Instructions</Label>
      <Field value={draft.instructions} onChangeText={(instructions) => change({ instructions })} multiline mono scrollEnabled maxLength={AGENT_INSTRUCTIONS_MAX} style={{ maxHeight: 360 }} accessibilityLabel="Instructions" />
      <ErrorText>{error}</ErrorText>
      <PrimaryButton label={LEARN_WORDS.create} busy={busy} disabled={!draft.name.trim() || !online} onPress={() => void create()} />
    </>
  );
}

function useTicks(onEdit: () => void) {
  const [picked, setPicked] = useState<ReadonlySet<number>>(new Set());
  const toggle = (place: number) => {
    onEdit();
    setPicked((now) => {
      const next = new Set(now);
      if (!next.delete(place)) next.add(place);
      return next;
    });
  };
  return { picked, toggle };
}

function TickList({ title, rows, ticks }: { title: string; rows: readonly { text: string; source: string }[]; ticks: ReturnType<typeof useTicks> }) {
  if (!rows.length) return null;
  return (
    <>
      <Label>{title}</Label>
      {rows.map((row, place) => (
        <SwitchRow key={`${row.source}\n${row.text}`} label={row.text} help={`from ${row.source}`} value={ticks.picked.has(place)} onChange={() => ticks.toggle(place)} />
      ))}
    </>
  );
}

export function ProjectResult({ result, busy, onEdit, onCreate }: { result: Result<'project'>; busy: boolean; onEdit: () => void; onCreate: (choice: Identity & { commands: number[]; memories: number[] }) => void }) {
  const [identity, setIdentity] = useState({ name: result.name, role: result.role });
  const online = useConnection((s) => s.status.state === 'online');
  const commands = useTicks(onEdit);
  const memories = useTicks(onEdit);
  const change = (next: Identity) => {
    setIdentity(next);
    onEdit();
  };
  return (
    <>
      <IdentityFields value={identity} onChange={change} />
      <TextBlock text={result.instructions} />
      <TickList title={LEARN_WORDS.commands} rows={result.commands.map((one) => ({ text: `${one.command} — ${one.purpose}`, source: one.source }))} ticks={commands} />
      <TickList title={LEARN_WORDS.memories} rows={result.memories} ticks={memories} />
      <PrimaryButton label={LEARN_WORDS.create} busy={busy} disabled={!identity.name.trim() || !online} onPress={() => onCreate({ ...identity, commands: [...commands.picked], memories: [...memories.picked] })} />
    </>
  );
}
