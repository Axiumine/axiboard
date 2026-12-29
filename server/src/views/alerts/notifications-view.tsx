// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The notification centre: what is unread, read and archived, each box with what can be done with one notification and
// with all of them.
import { actionsFor, BOXES, type NotificationBox } from '@axiboard/shared/notifications-model';
import { useState, type ReactNode } from 'react';
import type { ViewProps } from '../../ui/contract';
import { useKeys, useShell } from '../../ui/hooks';
import { List, Message, State, Tabs } from '../../ui/kit';
import { useNow } from '../attempt';
import { notificationPlace, notificationRow, notificationText } from './notifications-model';
import { useBox, useBoxKeys } from './use-notifications';
import { useDownload } from './use-download';

function Legend({ box }: Readonly<{ box: NotificationBox }>): ReactNode {
  const { one, all } = actionsFor(box);
  const words = [...one.map((action) => action.label), ...all.map((action) => `${action.label} (shift)`)];
  return <Message text={words.join(' · ')} />;
}

export function NotificationsView({ focused }: ViewProps): ReactNode {
  const { navigation, dialogs } = useShell();
  const [box, setBox] = useState<NotificationBox>('unread');
  const [selected, setSelected] = useState<number | null>(null);
  const state = useBox(box);
  const now = useNow();
  const item = state.items.find(({ id }) => id === selected) ?? state.items[0];
  const download = useDownload(item);
  useKeys(focused, [...useBoxKeys(box, state, item), ...download]);
  const open = (): void => {
    const place = item && notificationPlace(item);
    if (place) navigation.open(place.view, place.target);
    else if (item) dialogs.notice(notificationText(item));
  };
  const counts = state.newest.data?.counts;
  return (
    <box flexDirection="column" flexGrow={1} flexShrink={1} flexBasis={0} minHeight={1}>
      <Tabs tabs={BOXES.map(({ key, label }) => ({ id: key, title: counts ? `${label} ${counts[key]}` : label }))} active={box} onChange={(id) => BOXES.filter(({ key }) => key === id).forEach(({ key }) => setBox(key))} focused={focused} />
      <Legend box={box} />
      <State of={state.newest}>{() => <List items={state.items} keyOf={(one) => String(one.id)} row={(one) => notificationRow(one, now)} focused={focused} selected={item ? String(item.id) : null} onSelect={(one) => setSelected(one.id)} onOpen={open} empty={BOXES.find(({ key }) => key === box)?.empty} />}</State>
      {item ? <Message text={notificationText(item)} /> : null}
    </box>
  );
}
