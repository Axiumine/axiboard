// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Every question that waits for a yes or no, with what the computer says of it: who asks, what would happen, each
// command and path in full, and until when.
import type { Confirmation } from '@axiboard/shared/remote/dto';
import { useEffect, useState, type ReactNode } from 'react';
import type { KeyBinding, ViewProps } from '../../ui/contract';
import { useKeys, useLoaded, useShell } from '../../ui/hooks';
import { List, Scroll, State, useTheme, type ListRow } from '../../ui/kit';
import { attempt } from '../attempt';

/** A yes waits this long after the questions moved, so that a second key does not answer the one that slid up. */
const SETTLE_MS = 1000;

function useSettled(layout: string): boolean {
  const [settled, setSettled] = useState<string | null>(null);
  useEffect(() => {
    const timer = setTimeout(() => setSettled(layout), SETTLE_MS);
    return () => clearTimeout(timer);
  }, [layout]);
  return settled === layout;
}

const questionRow = (question: Confirmation): ListRow => ({ title: question.title, detail: `${question.from} asks`, mark: '?', tone: 'warning' });

function Question({ question, held, focused }: Readonly<{ question: Confirmation; held: boolean; focused: boolean }>): ReactNode {
  const theme = useTheme();
  return (
    <Scroll focused={focused}>
      <box flexDirection="column" flexShrink={0} paddingLeft={1}>
        <text fg={theme.text}>
          <b>{question.title}</b>
        </text>
        {question.details.map((detail, at) => (
          // The details of a question never change, and their labels may repeat.
          <box key={at} flexDirection="column" flexShrink={0}>
            <text fg={theme.muted}>{detail.label}</text>
            <text fg={theme.text}>{detail.value}</text>
          </box>
        ))}
        <text fg={theme.muted}>{`No answer by ${new Date(question.expiresAt).toLocaleTimeString()} counts as a no.`}</text>
        <text fg={held ? theme.muted : theme.ok}>{held ? 'y allow (wait a moment) · n do not allow' : 'y allow · n do not allow'}</text>
      </box>
    </Scroll>
  );
}

/** Answers a question and reads the list again. */
function useAnswer(reload: () => void) {
  const { link, dialogs } = useShell();
  return async (id: string, yes: boolean): Promise<void> => {
    await attempt(dialogs, async () => {
      const answer = await link.request('answer-confirmation', id, yes);
      if (!answer.ok) dialogs.notice('This question was answered or closed already.');
    });
    reload();
  };
}

export function QuestionsView({ target, focused }: ViewProps): ReactNode {
  const loaded = useLoaded('confirmations', (link) => link.request('get-confirmations'), ['confirmations-changed']);
  const answer = useAnswer(loaded.reload);
  const [selected, setSelected] = useState<string | null>(target.focusOn?.['id'] ?? null);
  const questions = loaded.data ?? [];
  const question = questions.find(({ id }) => id === selected) ?? questions[0];
  const settled = useSettled(questions.map(({ id }) => id).join());
  // The details have the arrows, as they can be longer than the screen; tab gives them to the list.
  const [pane, setPane] = useState<'list' | 'details'>('details');
  const many = questions.length > 1;
  const keys: KeyBinding[] = [];
  if (many) keys.push({ key: 'tab', label: 'questions or details', run: () => setPane(pane === 'details' ? 'list' : 'details') });
  if (question) {
    keys.push({ key: 'n', label: "don't allow", run: () => void answer(question.id, false) });
    if (settled) keys.push({ key: 'y', label: 'allow', run: () => void answer(question.id, true) });
  }
  useKeys(focused, keys);
  return (
    <State of={loaded} empty="No question waits for your answer.">
      {(list) => (
        <box flexDirection="column" flexGrow={1} flexShrink={1} flexBasis={0} minHeight={1}>
          <box flexDirection="column" height={Math.min(list.length, 6)} flexShrink={0}>
            <List items={list} keyOf={(one) => one.id} row={questionRow} focused={focused && many && pane === 'list'} selected={question?.id} onSelect={(one) => setSelected(one.id)} />
          </box>
          {list
            .filter((one) => one.id === question?.id)
            .map((one) => (
              <Question key={one.id} question={one} held={!settled} focused={focused && (!many || pane === 'details')} />
            ))}
        </box>
      )}
    </State>
  );
}
