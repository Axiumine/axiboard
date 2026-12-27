// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// One notification of the center: its icon, with how many times it was raised
// in it, what it says and when; a click opens its session, or what another
// device sent, and the buttons at its right are what its box offers
// (notifications-model.ts).
import type { ReactElement } from 'react';
import { aboutText, actionsFor, countText, kindLabel } from '../../../../shared/src/notifications-model';
import type { NotificationAction, UserNotification } from '../../../../shared/src/notifications-model';
import { filesText } from '../../../../shared/src/send-model';
import { FIGURE_SIDE, Figure, figureSide } from '../../ui/Figure';
import { Icon } from '../../ui/Icon';
import { ICONS, PICONS } from '../../ui/icons';
import { formatDate } from '../../ui/utils';
import { kindIcon } from './icons';

const ICON_SIZE = 22;

const ACTION_ICONS: Readonly<Record<NotificationAction['to'], (size: number) => string>> = {
  read: ICONS.markRead,
  unread: ICONS.markUnread,
  archived: ICONS.archive,
  deleted: PICONS.trash,
};

function KindIcon({ kind, count }: Readonly<Pick<UserNotification, 'kind' | 'count'>>): ReactElement {
  const text = countText(count);
  const name = text ? `${kindLabel(kind)}, ${count} times` : kindLabel(kind);
  return (
    <span className={`notif-icon notif-icon--${kind}`} role="img" aria-label={name} title={name} style={{ [FIGURE_SIDE]: figureSide(text) }}>
      <Icon svg={kindIcon(kind, ICON_SIZE)} />
      {text ? <Figure text={text} /> : null}
    </span>
  );
}

export interface NotificationRowProps {
  item: UserNotification;
  onOpen: (item: UserNotification) => void;
  onAction: (action: NotificationAction, id: number) => void;
}

/** The first line of a row: what it is about and when it came. */
export function NotifLine({ title, at }: Readonly<{ title: string; at: Date }>): ReactElement {
  return (
    <span className="notif-line">
      <span className="notif-title">{title}</span>
      <time className="notif-time" dateTime={at.toISOString()} title={at.toLocaleString()}>
        {formatDate(at)}
      </time>
    </span>
  );
}

export function NotificationRow({ item, onOpen, onAction }: Readonly<NotificationRowProps>): ReactElement {
  const about = aboutText(item) || filesText(item.files ?? []);
  const raised = new Date(item.lastAt);
  return (
    <li className={`notif-row notif-row--${item.box}`}>
      <button
        type="button"
        className="notif-open"
        title={item.kind === 'sent' ? 'Open it' : 'Open its session'}
        onClick={() => {
          onOpen(item);
        }}
      >
        <KindIcon kind={item.kind} count={item.count} />
        <span className="notif-words">
          <NotifLine title={item.title} at={raised} />
          {item.body ? <span className="notif-body">{item.body}</span> : null}
          {about ? <span className="notif-about">{about}</span> : null}
        </span>
      </button>
      <span className="notif-actions">
        {actionsFor(item.box).one.map((action) => (
          <button
            key={action.to}
            type="button"
            className="notif-action"
            title={action.label}
            aria-label={`${action.label}: ${item.title}`}
            onClick={() => {
              onAction(action, item.id);
            }}
          >
            <Icon svg={ACTION_ICONS[action.to](15)} />
          </button>
        ))}
      </span>
    </li>
  );
}
