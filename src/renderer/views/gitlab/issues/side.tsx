// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The sections of a sidebar, as the issue page and the new issue page draw them: a title with its gear (for those who may
// edit it), people, labels, a milestone.
import type { ReactElement, ReactNode } from 'react';
import { Avatar } from '../../pull-requests/commits-checks';
import { Icon, Label } from './parts';

/** A section of a sidebar: its title, its gear (for those who may edit it) and what it holds. */
export function Section({ title, onEdit, children }: Readonly<{ title: string; onEdit: ((anchor: HTMLElement) => void) | null; children: ReactNode }>): ReactElement {
  return (
    <section className="pr-side" data-side={title.toLowerCase()}>
      <header className="pr-side-head">
        <span>{title}</span>
        {onEdit ? <button type="button" className="pr-side-edit" title={`Edit ${title.toLowerCase()}`} aria-label={`Edit ${title.toLowerCase()}`} onClick={event => onEdit(event.currentTarget)}><Icon name="gear" size={12} /></button> : null}
      </header>
      <div className="pr-side-body">{children}</div>
    </section>
  );
}

export const People = ({ people }: Readonly<{ people: { login: string; avatar: string | null }[] }>): ReactElement => (
  people.length
    ? <>{people.map(person => <div key={person.login} className="pr-side-person"><Avatar login={person.login} url={person.avatar} size={18} /><span>{person.login}</span></div>)}</>
    : <span className="pr-muted">No one</span>
);

export const Labels = ({ labels }: Readonly<{ labels: { name: string; color?: string | null; description?: string }[] }>): ReactElement => (
  labels.length ? <div className="pr-side-labels">{labels.map(label => <Label key={label.name} label={label} />)}</div> : <span className="pr-muted">None yet</span>
);

export const MilestoneLine = ({ milestone }: Readonly<{ milestone: { title: string } | null }>): ReactElement => (
  milestone ? <span className="iss-milestone">{milestone.title}</span> : <span className="pr-muted">No milestone</span>
);
