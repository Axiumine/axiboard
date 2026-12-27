// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The sidebar of an issue's page, as GitHub's: assignees, labels, the milestone (each with its gear, for those
// who may), who took part, and locking, pinning and deleting the issue.
import type { ReactElement, ReactNode } from 'react';
import { showContextMenu } from '../../ui/context-menu';
import { Avatar } from '../pull-requests/commits-checks';
import type { PickItem } from '../pull-requests/side-picker';
import { deleteIssue, lock, pin, setIds, setMilestone, unlock } from './issue-actions';
import type { IssueCtx } from './issue-actions';
import { pickItems, pickMilestone } from './pickers';
import { Icon, Label } from './parts';

const LOCK_REASONS: readonly [reason: string | null, label: string][] = [
  ['OFF_TOPIC', 'Off topic'],
  ['RESOLVED', 'Resolved'],
  ['SPAM', 'Spam'],
  ['TOO_HEATED', 'Too heated'],
  [null, 'No reason'],
];

/** A section of a sidebar: its title, its gear (for those who may edit it) and what it holds. */
export function Section({ title, onEdit, children }: Readonly<{ title: string; onEdit: ((anchor: HTMLElement) => void) | null; children: ReactNode }>): ReactElement {
  return (
    <section className="pr-side" data-side={title.toLowerCase()}>
      <header className="pr-side-head">
        <span>{title}</span>
        {onEdit ? (
          <button type="button" className="pr-side-edit" title={`Edit ${title.toLowerCase()}`} aria-label={`Edit ${title.toLowerCase()}`} onClick={(event) => onEdit(event.currentTarget)}>
            <Icon name="gear" size={12} />
          </button>
        ) : null}
      </header>
      <div className="pr-side-body">{children}</div>
    </section>
  );
}

export const People = ({ people }: Readonly<{ people: { login: string; avatar: string | null }[] }>): ReactElement =>
  people.length ? (
    <>
      {people.map((person) => (
        <div key={person.login} className="pr-side-person">
          <Avatar login={person.login} url={person.avatar} size={18} />
          <span>{person.login}</span>
        </div>
      ))}
    </>
  ) : (
    <span className="pr-muted">No one</span>
  );

export const Labels = ({ labels }: Readonly<{ labels: { name: string; color?: string | null; description?: string }[] }>): ReactElement =>
  labels.length ? (
    <div className="pr-side-labels">
      {labels.map((label) => (
        <Label key={label.name} label={label} />
      ))}
    </div>
  ) : (
    <span className="pr-muted">None yet</span>
  );

export const MilestoneLine = ({ milestone }: Readonly<{ milestone: { title: string } | null }>): ReactElement => (milestone ? <span className="iss-milestone">{milestone.title}</span> : <span className="pr-muted">No milestone</span>);

function lockMenu(ctx: IssueCtx, anchor: Element): void {
  showContextMenu(
    [
      { head: 'Lock conversation' },
      ...LOCK_REASONS.map(([reason, label]) => ({
        label,
        onClick: () => {
          void lock(ctx, reason);
        },
      })),
    ],
    { anchor },
  );
}

function Admin({ ctx }: Readonly<{ ctx: IssueCtx }>): ReactElement | null {
  const { head } = ctx;
  if (!head.can.write && !head.can.delete) return null;
  return (
    <section className="pr-side iss-admin">
      {head.can.write ? (
        <>
          <button type="button" className="pr-link-btn" onClick={(event) => (head.locked ? void unlock(ctx) : lockMenu(ctx, event.currentTarget))}>
            {head.locked ? 'Unlock conversation' : 'Lock conversation'}
          </button>
          <button
            type="button"
            className="pr-link-btn"
            onClick={() => {
              void pin(ctx, head.pinned);
            }}
          >
            {head.pinned ? 'Unpin issue' : 'Pin issue'}
          </button>
        </>
      ) : null}
      {head.can.delete ? (
        <button
          type="button"
          className="pr-link-btn iss-danger"
          onClick={() => {
            void deleteIssue(ctx);
          }}
        >
          Delete issue
        </button>
      ) : null}
    </section>
  );
}

function Participants({ participants }: Readonly<{ participants: IssueCtx['head']['participants'] }>): ReactElement {
  return (
    <Section title="Participants" onEdit={null}>
      {participants.items.length ? (
        <div className="pr-side-labels">
          {participants.items.map((person) => (
            <Avatar key={person.login} login={person.login} url={person.avatar} size={20} />
          ))}
        </div>
      ) : (
        <span className="pr-muted">No one yet</span>
      )}
      {participants.totalCount > participants.items.length ? <span className="pr-muted">{`${participants.totalCount} in all`}</span> : null}
    </Section>
  );
}

export function Sidebar({ ctx }: Readonly<{ ctx: IssueCtx }>): ReactElement {
  const { head } = ctx;
  const where = { ctl: ctx.ctl, path: ctx.path };
  const edits = head.can.label || head.can.update;
  const idsOf = (items: { id?: string }[]): string[] => items.map((item) => String(item.id));
  const editIds =
    (side: 'labels' | 'assignees', held: PickItem[]) =>
    (anchor: HTMLElement): void => {
      pickItems({
        where,
        side,
        anchor,
        current: held,
        done: (chosen) => {
          void setIds(ctx, side, idsOf(held), idsOf(chosen));
        },
      });
    };
  return (
    <aside className="pr-sidebar" aria-label="Assignees, labels and milestone">
      <Section title="Assignees" onEdit={edits ? editIds('assignees', head.assignees) : null}>
        <People people={head.assignees} />
      </Section>
      <Section title="Labels" onEdit={edits ? editIds('labels', head.labels) : null}>
        <Labels labels={head.labels} />
      </Section>
      <Section
        title="Milestone"
        onEdit={
          edits
            ? (anchor) => {
                void pickMilestone(where, anchor, head.milestone, (milestone) => {
                  void setMilestone(ctx, milestone);
                });
              }
            : null
        }
      >
        <MilestoneLine milestone={head.milestone} />
      </Section>
      <Participants participants={head.participants} />
      <Admin ctx={ctx} />
    </aside>
  );
}
