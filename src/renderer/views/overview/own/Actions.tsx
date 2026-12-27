// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Quick actions: a button for each of the commands used most. A narrow card shows them as icons (overview.css). A todo is
// written here, in a field that takes the place of the buttons until it is added or left.
import { useEffect, useRef, useState } from 'react';
import type { ReactElement } from 'react';
import type { Action, IconName } from '../../../../../shared/src/overview/types';
import { Icon } from '../../../ui/Icon';
import { ActionButton } from '../bodies/parts';
import { TodoField } from '../bodies/TodoField';
import { WIDGET_ICONS } from '../widget-icons';
import type { OwnProps } from './index';

interface Quick {
  icon: Exclude<IconName, 'dot'>;
  text: string;
  name: string;
  action: Action;
}

const NEW_SESSION: Quick = { icon: 'session', text: 'New session', name: 'New session', action: { op: 'new-session' } };
const OTHERS: readonly Quick[] = [
  { icon: 'commit', text: 'Commit…', name: 'Commit', action: { op: 'commit' } },
  { icon: 'pull', text: 'Pull request…', name: 'Open a pull request', action: { op: 'new-pull-request' } },
  { icon: 'play', text: 'Run task…', name: 'Run a task', action: { op: 'pick-task' } },
];

const Face = ({ icon, text }: Pick<Quick, 'icon' | 'text'>): ReactElement => (
  <>
    <span className="ov-w-quick-icon" aria-hidden="true">
      <Icon svg={WIDGET_ICONS[icon]} />
    </span>
    <span className="ov-w-quick-text">{text}</span>
  </>
);

export function Actions({ onAction }: OwnProps): ReactElement {
  const [isWriting, setIsWriting] = useState(false);
  const addTodo = useRef<HTMLButtonElement>(null);
  const takesFocus = useRef(false);
  // The focus goes back to the button the field came from, unless the user took it elsewhere.
  useEffect(() => {
    if (!isWriting && takesFocus.current) addTodo.current?.focus();
    takesFocus.current = false;
  }, [isWriting]);
  const leave = (hadFocus: boolean): void => {
    takesFocus.current = hadFocus;
    setIsWriting(false);
  };

  if (isWriting) return <TodoField onAction={onAction} onLeave={leave} />;
  const button = ({ icon, text, name, action }: Quick): ReactElement => (
    <ActionButton key={text} className="ov-w-button" action={action} label={name} title={name} onAction={onAction}>
      <Face icon={icon} text={text} />
    </ActionButton>
  );
  return (
    <div className="ov-w-quick">
      {button(NEW_SESSION)}
      <button ref={addTodo} type="button" className="ov-w-button" aria-label="Add a todo" title="Add a todo" onClick={() => setIsWriting(true)}>
        <Face icon="todo" text="Add todo" />
      </button>
      {OTHERS.map(button)}
    </div>
  );
}
