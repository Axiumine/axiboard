// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What came of a question about an agent: the proposals that now wait, a skill to correct, or the changes of a tidier
// memory, one at a time. There is no way to accept them all at once.
import { changeText, proposalsText, skippedText, tidyEndText } from '@axiboard/shared/agents-learn-words';
import { skillProblem } from '@axiboard/shared/agents-knowledge-skills';
import type { AgentLearnChange, AgentLearnChoice, AgentLearnProposal, AgentLearnResult } from '@axiboard/shared/remote/dto-agents-learn';
import { useState, type ReactNode } from 'react';
import { useKeys, useShell, useUnsaved } from '../../ui/hooks';
import { Form, List, Message, plainText, Scroll, useTheme, type Field, type FormValues } from '../../ui/kit';
import { editableText } from '../../ui/plain-text';
import { attempt, useBusy } from '../attempt';
import { useEdits } from '../sessions/options-form';
import { ask } from './data';
import { unsavedAnswer } from './learn-drafts';

type Result<Kind> = Extract<AgentLearnResult, { kind: Kind }>;

const tabOf = ({ type }: AgentLearnProposal): string => (type === 'skill' ? 'skills' : 'memory');

const proposalRow = (item: AgentLearnProposal) => ({ title: plainText(item.type === 'skill' ? `Skill: ${item.title}` : item.title), detail: plainText(`“${item.quote}”`) });

export function Proposals({ result, focused, open }: Readonly<{ result: Result<'proposals'>; focused: boolean; open: (profileId: string, tab: string) => void }>): ReactNode {
  const { items, skipped, profileId } = result;
  return (
    <box flexDirection="column" flexGrow={1} flexShrink={1} flexBasis={0} minHeight={1}>
      <Message text={proposalsText(items.length)} tone="text" />
      {skipped ? <Message text={skippedText(skipped)} /> : null}
      <List items={items} keyOf={(item) => `${item.type}\n${item.title}`} row={proposalRow} focused={focused} onOpen={(item) => open(profileId, tabOf(item))} />
    </box>
  );
}

function skillFields(values: FormValues, { name, description, body }: Result<'skill'>['draft']): Field[] {
  const text = (id: string, was: string): string => String(values[id] ?? editableText(was));
  return [
    { kind: 'text', id: 'name', label: 'Name', value: text('name', name) },
    { kind: 'text', id: 'description', label: 'When to use it', value: text('description', description) },
    { kind: 'text', id: 'body', label: 'The steps', value: text('body', body), multiline: true },
  ];
}

export function SkillForm({ result, focused, close }: Readonly<{ result: Result<'skill'>; focused: boolean; close: () => void }>): ReactNode {
  const { link, dialogs } = useShell();
  const { values, keep } = useEdits();
  const saved = useUnsaved(unsavedAnswer(values));
  const save = async (filled: FormValues): Promise<void> => {
    const draft = { ...result.draft, name: String(filled['name']).trim(), description: String(filled['description']), body: String(filled['body']) };
    const problem = skillProblem(draft, []);
    if (problem) {
      dialogs.notice(problem, 'error');
      return;
    }
    await attempt(dialogs, async () => {
      await ask(link, 'save-agent-skill', result.profileId, draft);
      dialogs.notice('Skill saved');
      saved();
      close();
    });
  };
  return (
    <box flexDirection="column" flexGrow={1} flexShrink={1} flexBasis={0} minHeight={1}>
      {result.warnings.length ? <Message text={plainText(`Look at these before approving: ${result.warnings.join('; ')}`)} tone="warning" /> : null}
      <Form fields={skillFields(values, result.draft)} focused={focused} onChange={keep} onSubmit={(filled) => void save(filled)} onCancel={close} />
    </box>
  );
}

function Change({ change, place, total, focused }: Readonly<{ change: AgentLearnChange; place: number; total: number; focused: boolean }>): ReactNode {
  const theme = useTheme();
  return (
    <>
      <Message text={plainText(changeText(place, total, change))} tone="accent" />
      <Scroll focused={focused} wrap>
        {change.before.map((entry) => (
          <text key={entry.id} flexShrink={0} wrapMode="word" fg={theme.danger}>
            {plainText(`- ${entry.text}`)}
          </text>
        ))}
        {change.text ? (
          <text flexShrink={0} wrapMode="word" fg={theme.ok}>
            {plainText(`+ ${change.text}`)}
          </text>
        ) : null}
      </Scroll>
    </>
  );
}

/** A change rewrites or removes what the agent remembers: it takes a yes of its own. */
const question = ({ type, before }: AgentLearnChange) => ({
  title: type === 'merge' ? 'Merge these entries?' : 'Remove these entries?',
  text: plainText(before.map((entry) => entry.text).join(' · ')),
  yes: 'Accept',
  allows: true,
  danger: true,
});

export function Tidy({ result, focused, apply }: Readonly<{ result: Result<'tidy'>; focused: boolean; apply: (choice: AgentLearnChoice) => Promise<string | null> }>): ReactNode {
  const { dialogs } = useShell();
  const [index, setIndex] = useState(0);
  const busy = useBusy();
  const change = result.changes[index];
  const accept = async (asked: AgentLearnChange): Promise<void> => {
    if (!(await dialogs.confirm(question(asked)))) return;
    if ((await apply({ kind: 'change', index })) !== null) setIndex(index + 1);
  };
  const keys = change
    ? [
        { key: 'a', label: 'accept', run: () => void busy.run(() => accept(change)) },
        { key: 's', label: 'skip', run: () => setIndex(index + 1) },
      ]
    : [];
  useKeys(focused && !busy.busy, keys);
  useUnsaved(change ? 'the changes still to look at' : null);
  if (!change) return <Message text={tidyEndText(result.changes.length)} tone="text" />;
  return <Change change={change} place={index} total={result.changes.length} focused={focused} />;
}
