// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What the first steps have in common: what a step says of itself in the list of the steps, and its page.
import * as React from 'react';
import { present } from '../../../common/present';
import { StateMark } from '../settings/installation-check';

export type StepId = 'agents' | 'permissions' | 'voice' | 'notifications' | 'phone' | 'project';

export interface StepState {
  /** How it is now, in few words. */
  line: string;
  /** What it is for is there. */
  isSet: boolean;
  /** It goes on by itself, with nothing to wait for. */
  isGoing?: boolean;
  /** What Continue does before the next step; one that has it can be continued from, set or not. */
  onContinue?: () => void;
}

const PAGE = 'first-page';

/** A step: the focus goes to its title, unless a field of its own took it. */
export function StepPage({ title, text, children }: Readonly<{ title: string; text: string; children: React.ReactNode }>): React.ReactElement {
  const heading = React.useRef<HTMLHeadingElement>(null);
  React.useLayoutEffect(() => {
    const element = present(heading.current, 'title of the step');
    if (!element.parentElement?.contains(document.activeElement)) element.focus();
  }, []);
  return (
    <div className={PAGE}>
      <h2 ref={heading} tabIndex={-1}>
        {title}
      </h2>
      <p>{text}</p>
      {children}
    </div>
  );
}

/** Whether a field of a step may take the focus as it comes: the user is at no other control of the step. */
export function mayTakeFocus(field: Element): boolean {
  const { activeElement } = document;
  return !activeElement?.closest(`.${PAGE}`)?.contains(field) || activeElement.tagName === 'H2';
}

interface MarkedRowProps {
  /** Of the mark: 'ok', 'fix', 'waiting', or any other for a dash. */
  state: string;
  label: string;
  small?: string;
  control?: React.ReactNode;
  children?: React.ReactNode;
}

/** A thing the step is about, with a mark that says how it is. */
export function MarkedRow({ state, label, small = '', control = null, children }: Readonly<MarkedRowProps>): React.ReactElement {
  return (
    <div className="settings-field inst-row" data-state={state} role="group" aria-label={label}>
      <StateMark state={state} />
      <div className="settings-field-info">
        <span className="settings-label">{label}</span>
        {small ? <span className="inst-copy">{small}</span> : null}
        {children}
      </div>
      {control ? <div className="settings-field-control">{control}</div> : null}
    </div>
  );
}
