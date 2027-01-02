// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Every question that waits for a yes or no, one at a time in full (question-details.tsx), with the others listed.
import type { Confirmation } from '@axiboard/shared/remote/dto';
import { useEffect, useState, type ReactNode } from 'react';
import { present } from '../../../../src/common/present';
import type { KeyBinding, ViewProps } from '../../ui/contract';
import { useOneAnswer } from '../../ui/guards';
import { useKeys, useLoaded } from '../../ui/hooks';
import { List, State, type ListRow } from '../../ui/kit';
import { useWaiting } from '../../ui/waiting';
import { QuestionDetails, useAllowing, useAnswer } from './question-details';

const questionRow = (question: Confirmation): ListRow => ({ title: question.title, detail: `${question.from} asks`, mark: '?', tone: 'warning' });

/** While the questions are the view on screen, no card of them is drawn over it. */
function useOnScreen(): void {
  const { questionsShown } = useWaiting();
  useEffect(() => {
    questionsShown.set(() => true);
    return () => questionsShown.set(() => false);
  }, [questionsShown]);
}

interface QuestionsProps {
  readonly list: readonly Confirmation[];
  readonly asked: string | undefined;
  readonly focused: boolean;
  readonly reload: () => void;
}

function Questions({ list, asked, focused, reload }: QuestionsProps): ReactNode {
  const answer = useAnswer(reload);
  const [selected, setSelected] = useState(asked);
  // The view draws this only while there is a question.
  const question = present(list.find(({ id }) => id === selected) ?? list[0], 'question');
  const { id } = question;
  const allowing = useAllowing(id, focused);
  const once = useOneAnswer(id);
  // The details have the arrows, as they can be longer than the screen; tab gives them to the list.
  const [pane, setPane] = useState<'list' | 'details'>('details');
  const many = list.length > 1;
  const keys: KeyBinding[] = [];
  if (many) keys.push({ key: 'tab', label: 'questions or details', run: () => setPane(pane === 'details' ? 'list' : 'details') });
  keys.push({ key: 'n', label: "don't allow", run: once(() => void answer(id, false)) });
  if (allowing.may)
    keys.push({
      key: 'y',
      label: 'allow',
      run: () =>
        allowing.whenRead(() =>
          allowing.prepared.prepare(
            'Allow it?',
            once(() => void answer(id, true)),
          ),
        ),
    });
  useKeys(focused, keys);
  return (
    <box flexDirection="column" flexGrow={1} flexShrink={1} flexBasis={0} minHeight={1}>
      <box flexDirection="column" height={Math.min(list.length, 6)} flexShrink={0}>
        <List items={list} keyOf={(one) => one.id} row={questionRow} focused={focused && many && pane === 'list'} selected={id} onSelect={(one) => setSelected(one.id)} />
      </box>
      <QuestionDetails question={question} allowing={allowing} focused={focused && (!many || pane === 'details')} />
    </box>
  );
}

export function QuestionsView({ target, focused }: ViewProps): ReactNode {
  const loaded = useLoaded('confirmations', (link) => link.request('get-confirmations'), ['confirmations-changed']);
  useOnScreen();
  return (
    <State of={loaded} empty="No question waits for your answer.">
      {(list) => <Questions list={list} asked={target.focusOn?.['id']} focused={focused} reload={loaded.reload} />}
    </State>
  );
}
