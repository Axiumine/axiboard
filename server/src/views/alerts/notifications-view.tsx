// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The notification centre: the questions still open, then what is unread, read and archived, each box with what can be
// done with one notification and with all of them; "s" sends to the devices. What a device sent opens in its place.
import { actionsFor, BOXES, type NotificationBox, type UserNotification } from '@axiboard/shared/notifications-model';
import type { OpenQuestionDto } from '@axiboard/shared/remote/dto-session-extras';
import { useState, type ReactNode } from 'react';
import type { KeyBinding, ViewProps } from '../../ui/contract';
import { useKeys, useShell } from '../../ui/hooks';
import { List, Message, State, Tabs } from '../../ui/kit';
import { attempt, useNow } from '../attempt';
import { keyOfAction, notificationRow, notificationText } from './notifications-model';
import { SentNote } from './sent-note';
import { useBox, useBoxKeys } from './use-notifications';
import { useDownload } from './use-download';
import { useOpenNotification } from './use-open-notification';
import { questionRow, questionText, useOpenQuestions, useQuestionKeys } from './use-open-questions';

function Legend({ box }: Readonly<{ box: NotificationBox }>): ReactNode {
  const { one, all } = actionsFor(box);
  const said = (actions: typeof one, whole: boolean): string[] => actions.map((action) => `${action.label} (${keyOfAction(action, whole)})`);
  const words = [...said(one, false), ...said(all, true)];
  return <Message text={words.join(' · ')} />;
}

/** A row of the centre: a question still open, or a notification of the box. */
type Line = { readonly key: string; readonly question: OpenQuestionDto; readonly note?: undefined } | { readonly key: string; readonly question?: undefined; readonly note: UserNotification };

const linesOf = (questions: readonly OpenQuestionDto[], notes: readonly UserNotification[]): Line[] => [...questions.map((question) => ({ key: `q:${question.sessionId}:${question.callId}`, question })), ...notes.map((note) => ({ key: String(note.id), note }))];

const textOf = ({ question, note }: Line): string => (note ? notificationText(note) : questionText(question));

interface Seen {
  readonly box: NotificationBox;
  readonly setBox: (box: NotificationBox) => void;
  /** The row under the cursor. */
  readonly selected: string | null;
  readonly select: (key: string) => void;
  readonly read: (item: UserNotification) => void;
}

/** What Enter does: a question leads to its session, a notification to what it is about. */
function useGo(read: Seen['read']): (line: Line) => void {
  const { link, dialogs, navigation } = useShell();
  const open = useOpenNotification();
  const readSent = async (item: UserNotification): Promise<void> => {
    if (item.box === 'unread') await attempt(dialogs, () => link.request('move-notifications', [item.id], 'read'));
    read(item);
  };
  return ({ note, question }) => {
    if (!note) {
      navigation.open('terminal.live', { sessionId: question.sessionId });
      return;
    }
    const enter = note.kind === 'sent' ? readSent : open;
    void enter(note);
  };
}

/** "s": Send, as the button of the desktop's centre. */
function useSendKey(): KeyBinding[] {
  const { link, navigation } = useShell();
  return link.has('get-send-targets') ? [{ key: 's', label: 'send', run: () => navigation.open('alerts.send', {}) }] : [];
}

function Centre({ focused, box, setBox, selected, select, read }: Readonly<Seen & { focused: boolean }>): ReactNode {
  const state = useBox(box);
  const open = useOpenQuestions();
  const now = useNow();
  const lines = linesOf(open.questions, state.items);
  const line = lines.find(({ key }) => key === selected) ?? lines[0];
  const note = line?.note;
  const download = useDownload(note);
  useKeys(focused, [...useBoxKeys(box, state, note), ...download, ...useQuestionKeys(line?.question, open.reload), ...useSendKey()]);
  const go = useGo(read);
  const rowOf = ({ question, note }: Line) => (note ? notificationRow(note, now) : questionRow(question, now));
  const counts = state.newest.data?.counts;
  return (
    <box flexDirection="column" flexGrow={1} flexShrink={1} flexBasis={0} minHeight={1}>
      <Tabs tabs={BOXES.map(({ key, label }) => ({ id: key, title: counts ? `${label} ${counts[key]}` : label }))} active={box} onChange={(id) => BOXES.filter(({ key }) => key === id).forEach(({ key }) => setBox(key))} focused={focused} />
      <Legend box={box} />
      <State of={state.newest}>{() => <List items={lines} keyOf={(one) => one.key} row={rowOf} focused={focused} selected={line?.key ?? null} onSelect={(one) => select(one.key)} onOpen={go} empty={BOXES.find(({ key }) => key === box)?.empty} />}</State>
      {line ? <Message text={textOf(line)} /> : null}
    </box>
  );
}

export function NotificationsView({ focused }: ViewProps): ReactNode {
  const [box, setBox] = useState<NotificationBox>('unread');
  const [selected, setSelected] = useState<string | null>(null);
  // What a device sent, read in place of the list.
  const [sent, setSent] = useState<UserNotification | null>(null);
  if (sent) return <SentNote item={sent} focused={focused} back={() => setSent(null)} />;
  return <Centre focused={focused} box={box} setBox={setBox} selected={selected} select={setSelected} read={setSent} />;
}
