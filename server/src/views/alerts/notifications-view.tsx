// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The notification centre: the questions still open, then what is unread, read and archived, each box with what can be
// done with one notification and with all of them.
import { actionsFor, BOXES, type NotificationBox, type UserNotification } from '@axiboard/shared/notifications-model';
import type { OpenQuestionDto } from '@axiboard/shared/remote/dto-session-extras';
import { useState, type ReactNode } from 'react';
import type { ViewProps } from '../../ui/contract';
import { useKeys, useShell } from '../../ui/hooks';
import { List, Message, State, Tabs } from '../../ui/kit';
import { useNow } from '../attempt';
import { notificationPlace, notificationRow, notificationText } from './notifications-model';
import { useBox, useBoxKeys } from './use-notifications';
import { useDownload } from './use-download';
import { questionRow, questionText, useOpenQuestions, useQuestionKeys } from './use-open-questions';

function Legend({ box }: Readonly<{ box: NotificationBox }>): ReactNode {
  const { one, all } = actionsFor(box);
  const words = [...one.map((action) => action.label), ...all.map((action) => `${action.label} (shift)`)];
  return <Message text={words.join(' · ')} />;
}

/** A row of the centre: a question still open, or a notification of the box. */
type Line = { readonly key: string; readonly question: OpenQuestionDto; readonly note?: undefined } | { readonly key: string; readonly question?: undefined; readonly note: UserNotification };

const linesOf = (questions: readonly OpenQuestionDto[], notes: readonly UserNotification[]): Line[] => [...questions.map((question) => ({ key: `q:${question.sessionId}:${question.callId}`, question })), ...notes.map((note) => ({ key: String(note.id), note }))];

const textOf = ({ question, note }: Line): string => (note ? notificationText(note) : questionText(question));

export function NotificationsView({ focused }: ViewProps): ReactNode {
  const { navigation, dialogs } = useShell();
  const [box, setBox] = useState<NotificationBox>('unread');
  const [selected, setSelected] = useState<string | null>(null);
  const state = useBox(box);
  const open = useOpenQuestions();
  const now = useNow();
  const lines = linesOf(open.questions, state.items);
  const line = lines.find(({ key }) => key === selected) ?? lines[0];
  const item = line?.note;
  const download = useDownload(item);
  useKeys(focused, [...useBoxKeys(box, state, item), ...download, ...useQuestionKeys(line?.question, open.reload)]);
  const go = (to: Line): void => {
    const place = to.note ? notificationPlace(to.note) : { view: 'terminal.live', target: { sessionId: to.question.sessionId } };
    if (place) navigation.open(place.view, place.target);
    else dialogs.notice(textOf(to));
  };
  const rowOf = ({ question, note }: Line) => (note ? notificationRow(note, now) : questionRow(question, now));
  const counts = state.newest.data?.counts;
  return (
    <box flexDirection="column" flexGrow={1} flexShrink={1} flexBasis={0} minHeight={1}>
      <Tabs tabs={BOXES.map(({ key, label }) => ({ id: key, title: counts ? `${label} ${counts[key]}` : label }))} active={box} onChange={(id) => BOXES.filter(({ key }) => key === id).forEach(({ key }) => setBox(key))} focused={focused} />
      <Legend box={box} />
      <State of={state.newest}>{() => <List items={lines} keyOf={(one) => one.key} row={rowOf} focused={focused} selected={line?.key ?? null} onSelect={(one) => setSelected(one.key)} onOpen={go} empty={BOXES.find(({ key }) => key === box)?.empty} />}</State>
      {line ? <Message text={textOf(line)} /> : null}
    </box>
  );
}
