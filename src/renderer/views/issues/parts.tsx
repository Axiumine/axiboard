// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The small pieces the Issues view draws everywhere: an icon, a label, a state, the line over the view, the
// empty and the reading states, the "N sessions" of an issue.
import type { ReactElement, ReactNode } from 'react';
import { usePainter } from '../../theme/react';
import { PICONS } from '../../ui/icons';
import { labelStyleVars } from '../pull-requests/commits-checks-helpers';
import type { Notice } from './model';

export const Svg = ({ html, className }: Readonly<{ html: string; className: string }>): ReactElement => (
  // nosemgrep: typescript.react.security.audit.react-dangerouslysetinnerhtml.react-dangerouslysetinnerhtml -- one of the app's own icons, no text of others
  <span className={className} aria-hidden="true" dangerouslySetInnerHTML={{ __html: html }} />
);

export const Icon = ({ name, size = 13 }: Readonly<{ name: keyof typeof PICONS; size?: number }>): ReactElement => <Svg className="iss-icon" html={PICONS[name](size)} />;

/** A label in its own colours. */
export function Label({ label }: Readonly<{ label: { name: string; color?: string | null; description?: string } }>): ReactElement {
  const painter = usePainter();
  const style = painter.style(Object.fromEntries(labelStyleVars(label.color)));
  return (
    <span className="pr-label" style={style} title={label.description || label.name}>
      {label.name}
    </span>
  );
}

const stateSvg = (inside: string): string => `<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="9"/>${inside}</svg>`;
const OPEN_ICON = stateSvg('<circle cx="12" cy="12" r="1.5"/>');
const DONE_ICON = stateSvg('<path d="m8.5 12 2.5 2.5 4.5-5"/>');
const NOT_PLANNED_ICON = stateSvg('<path d="m8 16 8-8"/>');

/** GitHub's own three: open (green), closed as completed (violet), closed as not planned (grey). */
export function stateMark(issue: { state: string; stateReason: string | null }): { tone: string; icon: string; words: string } {
  if (issue.state !== 'CLOSED') return { tone: 'open', icon: OPEN_ICON, words: 'Open' };
  return issue.stateReason === 'NOT_PLANNED' ? { tone: 'draft', icon: NOT_PLANNED_ICON, words: 'Closed as not planned' } : { tone: 'merged', icon: DONE_ICON, words: 'Closed' };
}

export function StateBadge({ issue }: Readonly<{ issue: { state: string; stateReason: string | null } }>): ReactElement {
  const mark = stateMark(issue);
  return (
    <span className={`iss-state iss-state--${mark.tone}`}>
      <Svg className="iss-icon" html={mark.icon} />
      {mark.words}
    </span>
  );
}

export const Empty = ({ title, children }: Readonly<{ title: string; children?: ReactNode }>): ReactElement => (
  <div className="git-empty-state">
    <div className="git-empty-title">{title}</div>
    <div>{children}</div>
  </div>
);

export const Reading = ({ what }: Readonly<{ what: string }>): ReactElement => (
  <div className="git-loading">
    <span className="git-loading-dot"></span>
    {`Reading ${what}…`}
  </div>
);

/** The line over a page: a change on its way, how it ended. */
export function NoticeLine({ notice, onClose }: Readonly<{ notice: Notice | null; onClose: () => void }>): ReactElement | null {
  if (!notice) return null;
  return (
    <div className={`wt-notice wt-notice--${notice.kind}`} role="status">
      {notice.kind === 'busy' ? <span className="git-loading-dot"></span> : null}
      <span className="wt-notice-text">{notice.text}</span>
      {notice.kind === 'busy' ? null : (
        <button type="button" className="wt-notice-close" title="Dismiss" aria-label="Dismiss" onClick={onClose}>
          <Icon name="x" size={10} />
        </button>
      )}
    </div>
  );
}
