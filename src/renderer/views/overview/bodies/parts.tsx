// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What the bodies of the widgets share: a button that runs an action, the figure of a row, the line of what is left out.
import { useRef, useState } from 'react';
import type { ReactElement, ReactNode } from 'react';
import type { Action, IconName, Tone } from '../../../../../shared/src/overview/types';
import { Icon } from '../../../ui/Icon';
import { WIDGET_ICONS } from '../widget-icons';

/** Where an action comes from: the button, for a menu to open at, and the question to ask before it. */
export interface ActionFrom { anchor: HTMLElement; confirm: string | undefined }

/** Runs an action of a widget. It never rejects: false when it was not done, and then the user was told why. */
export type RunAction = (action: Action, from: ActionFrom) => Promise<boolean>;

/**
 * The second press of a double click. When the first one took its row away, it lands on the row that slid under the
 * pointer: it must not act on that one.
 */
export const isSecondPress = ({ detail }: Pick<UIEvent, 'detail'>): boolean => detail > 1;

/** One run at a time: another press while it lasts does nothing. */
export function useRunning(): [isRunning: boolean, run: (job: () => Promise<unknown>) => void] {
  const [isRunning, setIsRunning] = useState(false);
  const running = useRef(false);
  const run = (job: () => Promise<unknown>): void => {
    if (running.current) return;
    running.current = true;
    setIsRunning(true);
    void job().finally(() => {
      running.current = false;
      setIsRunning(false);
    });
  };
  return [isRunning, run];
}

type ActionButtonProps = Readonly<{
  action: Action;
  /** The question to ask before it. */
  confirm?: string;
  className: string;
  /** Its name for a screen reader, when the text alone says too little. */
  label?: string;
  title?: string;
  onAction: RunAction;
  children: ReactNode;
}>;

/** It stays where the focus is while it runs, so it is not `disabled`. */
export function ActionButton({ action, confirm, className, label, title, onAction, children }: ActionButtonProps): ReactElement {
  const [isRunning, run] = useRunning();
  return (
    <button
      type="button"
      className={isRunning ? `${className} is-running` : className}
      aria-label={label}
      title={title}
      aria-disabled={isRunning || undefined}
      aria-busy={isRunning || undefined}
      onClick={(event) => {
        if (isSecondPress(event)) return;
        const anchor = event.currentTarget;
        run(() => onAction(action, { anchor, confirm }));
      }}
    >
      {children}
    </button>
  );
}

/** The class that gives something the colour of its tone. */
export const toneClass = (tone: Tone | undefined): string => (tone && tone !== 'neutral' ? ` is-${tone}` : '');

/** The figure of a row, in the colour of its tone: a ring that turns for what is at work. */
export function Mark({ icon, tone }: Readonly<{ icon: IconName; tone: Tone | undefined }>): ReactElement {
  if (icon === 'dot' || (tone === 'busy' && icon === 'session')) {
    return <span className={`ov-w-mark${toneClass(tone)}`} aria-hidden="true"><span className={tone === 'busy' ? 'ov-w-ring' : 'ov-w-dot'} /></span>;
  }
  return <span className={`ov-w-mark${toneClass(tone)}`} aria-hidden="true"><Icon svg={WIDGET_ICONS[icon]} /></span>;
}

type MoreProps = Readonly<{
  more: number;
  /** None when only this line has room. */
  shown: number;
  isLeast: boolean;
  /** The widget's. */
  title: string;
  opens: Action | null;
  onAction: RunAction;
}>;

/** “+3 more”, which opens the tab of the widget; only said by a widget that has no other place to show them. */
export function More({ more, shown, isLeast, title, opens, onAction }: MoreProps): ReactElement | null {
  if (more <= 0) return null;
  const count = more.toLocaleString('en-US');
  const [beside, alone] = isLeast ? [`At least ${count} more`, `${count}+ to see`] : [`+${count} more`, `${count} to see`];
  const text = shown ? beside : alone;
  if (!opens) return <p className="ov-w-more">{text}</p>;
  return <ActionButton className="ov-w-more" action={opens} label={`${text}: open ${title}`} onAction={onAction}>{text}</ActionButton>;
}
