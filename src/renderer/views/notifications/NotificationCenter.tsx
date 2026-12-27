// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The notification center: its three boxes, what can be done with a whole box,
// and its notifications. The bubble out of the bell (NotificationsBubble.tsx) and
// the window (install.tsx) both show it, each with a store of its own.
import { useEffect, useState } from 'react';
import type { ReactElement } from 'react';
import { BOXES, actionsFor, deleteAllQuestion } from '../../../../shared/src/notifications-model';
import type { UserNotification } from '../../../../shared/src/notifications-model';
import { useValue } from '../../state/useStore';
import { ConfirmDestructive } from '../../ui/FormDialog';
import { NotificationRow } from './NotificationRow';
import { OpenQuestions } from './OpenQuestions';
import { openSent } from './dialogs';
import type { CenterState, NotificationsStore } from './store';

const MINUTE_MS = 60_000;

/** Draws again every minute, for "5m ago" to stay true. */
function useMinutes(): void {
  const [, setMinutes] = useState(0);
  useEffect(() => {
    const timer = setInterval(() => {
      setMinutes((minutes) => minutes + 1);
    }, MINUTE_MS);
    return () => {
      clearInterval(timer);
    };
  }, []);
}

interface PartProps {
  store: NotificationsStore;
  state: CenterState;
}

function Boxes({ store, state }: Readonly<PartProps>): ReactElement {
  return (
    <div className="notif-boxes" role="tablist" aria-label="Notifications">
      {BOXES.map(({ key, label }) => (
        <button
          key={key}
          type="button"
          role="tab"
          className={`notif-box${key === state.box ? ' active' : ''}`}
          aria-selected={key === state.box}
          onClick={() => {
            store.show(key);
          }}
        >
          {label}
          <span className="notif-count">{state.counts[key]}</span>
        </button>
      ))}
    </div>
  );
}

function WholeBox({ store, state }: Readonly<PartProps>): ReactElement | null {
  if (!state.items?.length) return null;
  return (
    <div className="notif-all">
      {actionsFor(state.box).all.map((action) => (
        <button
          key={action.to}
          type="button"
          className={`notif-all-btn${action.to === 'deleted' ? ' danger' : ''}`}
          onClick={() => {
            void store.actOnAll(action);
          }}
        >
          {action.label}
        </button>
      ))}
    </div>
  );
}

function List({ store, state, onOpened }: Readonly<PartProps & { onOpened: () => void }>): ReactElement | null {
  useMinutes();
  if (!state.items) return null;
  if (!state.items.length) return <p className="notif-empty">{BOXES.find((box) => box.key === state.box)?.empty}</p>;
  const open = async (item: UserNotification): Promise<void> => {
    if (item.kind === 'sent') {
      openSent(item);
      void store.read(item);
      onOpened();
    } else if (await store.open(item.id)) onOpened();
  };
  return (
    <ul className="notif-list">
      {state.items.map((item) => (
        <NotificationRow
          key={item.id}
          item={item}
          onOpen={(one) => {
            void open(one);
          }}
          onAction={(action, id) => {
            void store.act(action, id);
          }}
        />
      ))}
      {state.more ? (
        <li>
          <button
            type="button"
            className="notif-more"
            onClick={() => {
              void store.showMore();
            }}
          >
            Show older
          </button>
        </li>
      ) : null}
    </ul>
  );
}

/** `onOpened` runs once a click has opened a notification's session, or what another device sent. */
export function NotificationCenter({ store, onOpened }: Readonly<{ store: NotificationsStore; onOpened: () => void }>): ReactElement {
  const state = useValue(store.state);
  const { question } = state;
  useEffect(() => store.start(), [store]);
  return (
    <div className="notif-center">
      <Boxes store={store} state={state} />
      <WholeBox store={store} state={state} />
      {state.problem ? (
        <p className="notif-problem" role="alert">
          {state.problem}
        </p>
      ) : null}
      <div className="notif-scroll">
        <OpenQuestions onOpened={onOpened} />
        <List store={store} state={state} onOpened={onOpened} />
      </div>
      {question ? (
        <ConfirmDestructive
          message={deleteAllQuestion(question.box, question.count)}
          onResult={(yes) => {
            if (yes) void store.deleteAll(question);
            else store.keepAll();
          }}
        />
      ) : null}
    </div>
  );
}
