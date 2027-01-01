// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The drafts of a new agent: the answers to its questions, the draft from a description to correct before it is
// created, and the one from a project with the commands and first memories to tick, each with where it comes from.
import { AGENT_NAME_MAX } from '@axiboard/shared/agent-profile';
import { LEARN_WORDS } from '@axiboard/shared/agents-learn-words';
import type { AgentLearnChoice, AgentLearnRequest, AgentLearnResult } from '@axiboard/shared/remote/dto-agents-learn';
import { useState, type ReactNode } from 'react';
import { useKeys, useShell, useUnsaved } from '../../ui/hooks';
import { Form, Message, plainText, type Field, type FormValues } from '../../ui/kit';
import { editableText } from '../../ui/plain-text';
import { attempt } from '../../ui/attempt';
import { useEdits } from '../sessions/options-form';
import { ask } from './data';
import { PlainDetail } from './read-page';

type Result<Kind> = Extract<AgentLearnResult, { kind: Kind }>;

/** What leaving an answer would lose, in words. */
export const unsavedAnswer = (values: FormValues): string => (Object.keys(values).length ? 'what you changed in this answer' : 'the answer on screen');

interface DraftProps {
  readonly focused: boolean;
  /** Opens the page of the agent made. */
  readonly open: (profileId: string, tab: string) => void;
}

/** What the desktop's field takes of an answer. */
const MOST_ANSWER = 1000;

/** The values as they are written. The answer on screen is lost by leaving: the desktop closes it with Close alone. */
function useAnswerEdits() {
  const { values, keep } = useEdits();
  const saved = useUnsaved(unsavedAnswer(values));
  return { values, keep, saved };
}

const textOf = (values: FormValues, id: string, was: string): string => String(values[id] ?? was);

function identity(values: FormValues, { name, role }: { name: string; role: string }): Field[] {
  return [
    { kind: 'text', id: 'name', label: 'Name', value: textOf(values, 'name', editableText(name)), help: `At most ${AGENT_NAME_MAX} characters` },
    { kind: 'text', id: 'role', label: 'Role', value: textOf(values, 'role', editableText(role)) },
  ];
}

export function AnswersForm({ questions, description, focused, onAsk }: Readonly<{ questions: readonly string[]; description: string; focused: boolean; onAsk: (request: AgentLearnRequest) => void }>): ReactNode {
  const { dialogs, navigation } = useShell();
  const { values, keep } = useAnswerEdits();
  const fields = questions.map((question, at): Field => ({ kind: 'text', id: `a${at}`, label: plainText(question), value: textOf(values, `a${at}`, ''), multiline: true }));
  const submit = (filled: FormValues): void => {
    const answers = questions.map((question, at) => ({ question, answer: String(filled[`a${at}`]) }));
    if (answers.some(({ answer }) => answer.length > MOST_ANSWER)) dialogs.notice(`An answer has at most ${MOST_ANSWER} characters.`, 'error');
    else onAsk({ kind: 'draft', description, answers });
  };
  return <Form fields={fields} focused={focused} onChange={keep} onSubmit={submit} onCancel={() => navigation.close()} submitLabel="Continue" />;
}

export function DraftForm({ result, focused, open }: Readonly<DraftProps & { result: Result<'draft'> }>): ReactNode {
  const { link, dialogs, navigation } = useShell();
  const { values, keep, saved } = useAnswerEdits();
  const fields: Field[] = [...identity(values, result), { kind: 'text', id: 'instructions', label: 'Instructions', value: textOf(values, 'instructions', editableText(result.instructions)), multiline: true }];
  const create = async (filled: FormValues): Promise<void> => {
    const name = String(filled['name']).trim();
    if (!name) {
      dialogs.notice('Give it a name.', 'error');
      return;
    }
    await attempt(dialogs, async () => {
      const made = await ask(link, 'create-agent-profile', { name, role: String(filled['role']), instructions: String(filled['instructions']) });
      saved();
      open(made.id, 'settings');
    });
  };
  return <Form fields={fields} focused={focused} onChange={keep} onSubmit={(filled) => void create(filled)} onCancel={() => navigation.close()} submitLabel={LEARN_WORDS.create} />;
}

/** The commands and memories of the project, each a switch with where it comes from. */
function ticks(values: FormValues, { commands, memories }: Result<'project'>): Field[] {
  const tick = (id: string, label: string, source: string): Field => ({ kind: 'switch', id, label: plainText(label), value: values[id] === true, help: plainText(`from ${source}`) });
  return [...commands.map((one, at) => tick(`c${at}`, `Command: ${one.command} — ${one.purpose}`, one.source)), ...memories.map((one, at) => tick(`m${at}`, `Memory: ${one.text}`, one.source))];
}

const picked = (filled: FormValues, prefix: string, count: number): number[] => Array.from({ length: count }, (_, at) => at).filter((at) => filled[`${prefix}${at}`] === true);

type Create = Extract<AgentLearnChoice, { kind: 'create' }>;

function choiceOf(filled: FormValues, { commands, memories }: Result<'project'>): Create {
  return { kind: 'create', name: String(filled['name']).trim(), role: String(filled['role']), commands: picked(filled, 'c', commands.length), memories: picked(filled, 'm', memories.length) };
}

export function ProjectForm({ result, focused, open, apply }: Readonly<DraftProps & { result: Result<'project'>; apply: (choice: AgentLearnChoice) => Promise<string | null> }>): ReactNode {
  const { dialogs, navigation } = useShell();
  const { values, keep, saved } = useAnswerEdits();
  const [reading, setReading] = useState(false);
  useKeys(focused && !reading, [{ key: 'ctrl+o', label: 'instructions', run: () => setReading(true) }]);
  const create = async (filled: FormValues): Promise<void> => {
    const choice = choiceOf(filled, result);
    if (!choice.name) {
      dialogs.notice('Give it a name.', 'error');
      return;
    }
    const made = await apply(choice);
    if (made === null) return;
    saved();
    open(made, 'overview');
  };
  if (reading) return <PlainDetail title="Instructions" text={result.instructions} focused={focused} close={() => setReading(false)} />;
  return (
    <box flexDirection="column" flexGrow={1} flexShrink={1} flexBasis={0} minHeight={1}>
      <Message text={`${LEARN_WORDS.commands} · ${LEARN_WORDS.memories}: tick them. ctrl+o reads the instructions.`} />
      <Form fields={[...identity(values, result), ...ticks(values, result)]} focused={focused} onChange={keep} onSubmit={(filled) => void create(filled)} onCancel={() => navigation.close()} submitLabel={LEARN_WORDS.create} />
    </box>
  );
}
