// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// A question of Axiboard's own comes up by itself, over any page, as the desktop's cards do. The card takes no key: its
// command (or a click) opens the box where all of it is read and answered.
import type { Confirmation } from '@axiboard/shared/remote/dto';
import type { ReactNode } from 'react';
import { useCommands } from '../../ui/command-registry';
import { useLoaded } from '../../ui/hooks';
import { useKeysOf } from '../../ui/prefix';
import { useStore } from '../../ui/store';
import { useTheme } from '../../ui/theme';
import { useWaiting } from '../../ui/waiting';
import { useNow } from '../attempt';
import { AnswerBox } from './answer-box';
import { Card } from './card';
import { untilText } from './question-details';

const COMMAND = 'answer-question';

function Shown({ first, count, onPress }: Readonly<{ first: Confirmation; count: number; onPress: () => void }>): ReactNode {
  const theme = useTheme();
  const now = useNow(1000);
  const keys = useKeysOf(COMMAND);
  const more = count > 1 ? ` · ${count - 1} more` : '';
  return (
    <Card title={`${first.from} asks`} onPress={onPress}>
      <text fg={theme.text}>{first.title}</text>
      <text fg={theme.muted}>{untilText(first.expiresAt, now)}</text>
      <text fg={theme.accent}>{`${keys} to read and answer${more}`}</text>
    </Card>
  );
}

export function QuestionCard(): ReactNode {
  const { box, questionsShown } = useWaiting();
  const loaded = useLoaded('question-card', (link) => (link.has('get-confirmations') ? link.request('get-confirmations') : Promise.resolve([])), ['confirmations-changed']);
  const onScreen = useStore(questionsShown);
  const open = useStore(box) !== null;
  const list = loaded.data ?? [];
  const [first] = list;
  const show = (): void => box.set(() => (close) => <AnswerBox close={close} />);
  useCommands(first ? [{ id: COMMAND, label: "Answer Axiboard's question", group: 'Axiboard', run: show }] : []);
  if (!first || onScreen || open) return null;
  return <Shown first={first} count={list.length} onPress={show} />;
}
