// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The fields of the Ask screen (the desktop's ask-fields.tsx): the agent, the ready questions, the question, the quoted
// text or what it is about, and how the session starts.

import { useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import { AGENT_CLI_LABELS } from '@/agents/model';
import { useAccounts } from '@/agents/ask/reads';
import type { AskForm } from '@/agents/ask/useAskForm';
import { AgentBadge } from '@/components/agents/AgentBadge';
import { Chips, ErrorText, Field, Hint, Label, SelectRow, SwitchRow, formStyles } from '@/components/form';
import { Sheet } from '@/components/Sheet';
import { ON_COMPUTER } from '@/shell/words';
import { colors, spacing } from '@/theme';
import type { AgentProfileRow } from '@axiboard/shared/agent-profile';
import { ASK_QUESTION_MAX, ASK_SELECTION_MAX, QUICK_QUESTIONS, maskedNote } from '@axiboard/shared/agents-ask-model';
import { experienceNote, type Experience } from '@axiboard/shared/agents-quality-checks';

function useAccountWords(): (agent: AgentProfileRow) => string {
  const accounts = useAccounts();
  return ({ cli, claudeConfigDir }) => {
    if (cli !== 'claude') return `${AGENT_CLI_LABELS[cli]} login`;
    return claudeConfigDir ? (accounts.find((account) => account.id === claudeConfigDir)?.label ?? claudeConfigDir) : 'Automatic account';
  };
}

export function AgentHead({ agents, agent, experience, onPick }: { agents: readonly AgentProfileRow[]; agent: AgentProfileRow; experience: Experience; onPick: (id: string) => void }) {
  const account = useAccountWords();
  const [open, setOpen] = useState(false);
  const meta = [AGENT_CLI_LABELS[agent.cli], agent.model || 'default model', account(agent), experienceNote(experience, agent.id)].filter(Boolean).join(' · ');
  const others = agents.some((one) => one.id !== agent.id);
  return (
    <View style={styles.head}>
      <AgentBadge icon={agent.icon} color={agent.color} size={36} />
      <View style={styles.who}>
        <Text style={styles.name}>{agent.name}</Text>
        <Text style={styles.meta}>{meta}</Text>
      </View>
      {others ? (
        <Pressable onPress={() => setOpen(true)} style={styles.button} accessibilityRole="button" accessibilityLabel="Change agent">
          <Text style={formStyles.link}>Change</Text>
        </Pressable>
      ) : null}
      <Sheet visible={open} title="Ask an agent" options={agents.map((one) => ({ label: one.name, hint: experienceNote(experience, one.id) || undefined, onPress: () => onPick(one.id) }))} onClose={() => setOpen(false)} />
    </View>
  );
}

export function QuestionField({ form }: { form: AskForm }) {
  const items = [...form.actions.map((action) => ({ key: `a:${action.id}`, label: action.name })), ...QUICK_QUESTIONS.map(({ name }) => ({ key: `q:${name}`, label: name }))];
  const selected = form.actionId ? `a:${form.actionId}` : `q:${form.quick}`;
  const pick = (key: string) => {
    const action = form.actions.find((one) => `a:${one.id}` === key);
    if (action) form.pickAction(action);
    const quick = QUICK_QUESTIONS.find((one) => `q:${one.name}` === key);
    if (quick) form.pickQuick(quick.name, quick.question);
  };
  return (
    <>
      <Chips items={items} selected={selected} onSelect={pick} />
      <Label>Your question</Label>
      <Field
        multiline
        value={form.question}
        maxLength={ASK_QUESTION_MAX}
        onChangeText={form.setQuestion}
        autoCapitalize="sentences"
        autoCorrect
        spellCheck
        autoFocus={ON_COMPUTER}
        accessibilityLabel="Your question"
        onKeyPress={(event) => {
          // Axiboard Remote: Cmd or Ctrl with Enter asks, as on the desktop.
          const key = event.nativeEvent as { key: string; metaKey?: boolean; ctrlKey?: boolean };
          if (ON_COMPUTER && key.key === 'Enter' && (key.metaKey || key.ctrlKey)) form.submit();
        }}
      />
    </>
  );
}

function QuotedField({ form }: { form: AskForm }) {
  const { quoted, edit, remask } = form;
  return (
    <>
      <Label>Selected text, you can edit it</Label>
      <Field multiline value={quoted.text} maxLength={ASK_SELECTION_MAX} onChangeText={edit} onBlur={remask} editable={quoted.isReady} placeholder={quoted.isReady ? '' : 'Masking the secrets…'} style={styles.quoted} accessibilityLabel="Selected text, you can edit it" />
      {quoted.isReady ? <Hint>{maskedNote(quoted.masked)}</Hint> : null}
    </>
  );
}

function ProjectField({ form }: { form: AskForm }) {
  const { projects, projectId, read, error } = form.where;
  if (!projects.length) return read ? <Text style={formStyles.warn}>Add a project first: a session starts in a project.</Text> : <ErrorText>{error}</ErrorText>;
  return (
    <>
      <Label>Project</Label>
      <SelectRow title="Project" choices={projects.map((project) => ({ key: project.id, label: project.name }))} selected={projectId ?? ''} onSelect={form.setProjectId} />
    </>
  );
}

/** The selected text; without one, what the question is about. */
export function AboutFields({ form }: { form: AskForm }) {
  if (form.hasSelectionAsked) return <QuotedField form={form} />;
  if (!form.hasSession) return <ProjectField form={form} />;
  const isUnread = !!form.preview && !(form.canRead && form.mayRead);
  return (
    <>
      <Label>About</Label>
      <Text style={styles.about}>This session: {form.preview?.fromTitle ?? ''}</Text>
      {isUnread ? <Hint>The agent will not read it: it gets only your question.</Hint> : null}
    </>
  );
}

export function Choices({ form }: { form: AskForm }) {
  return (
    <>
      {form.hasSelectionAsked && !form.hasSession ? <ProjectField form={form} /> : null}
      {form.canRead ? <SwitchRow label="It can read this session" value={form.mayRead} onChange={form.setMayRead} /> : null}
      <SwitchRow label="Start it read-only" help="With the CLI’s own mode: it helps, it is not a barrier" value={form.readOnly} onChange={form.setReadOnly} />
    </>
  );
}

const styles = StyleSheet.create({
  head: { flexDirection: 'row', alignItems: 'center', gap: spacing.md },
  who: { flex: 1, minWidth: 0 },
  name: { color: colors.text, fontSize: 16, fontWeight: '600' },
  meta: { color: colors.textFaint, fontSize: 12 },
  button: { minHeight: 44, minWidth: 44, justifyContent: 'center', alignItems: 'flex-end' },
  quoted: { maxHeight: 200 },
  about: { color: colors.text, fontSize: 15 },
});
