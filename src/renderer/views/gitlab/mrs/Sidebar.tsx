// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The sidebar of a merge request's page, as GitLab's: assignees, reviewers, labels and the milestone (each with its
// gear), and who approved.
import type { ReactElement } from 'react';
import { Avatar } from '../../pull-requests/commits-checks';
import { Labels, MilestoneLine, Section } from '../../issues/Sidebar';
import { setLabels, setMilestone, setPeople } from './mr-actions';
import type { MrCtx } from './mr-actions';
import { pickLabels, pickMilestone, pickPeople } from './pickers';
import type { Person } from './model';

export const People = ({ people, none = 'No one' }: Readonly<{ people: Person[]; none?: string }>): ReactElement =>
  people.length ? (
    <>
      {people.map((person) => (
        <div key={person.id} className="pr-side-person">
          <Avatar login={person.username} url={person.avatar} size={18} />
          <span>{person.username}</span>
        </div>
      ))}
    </>
  ) : (
    <span className="pr-muted">{none}</span>
  );

function LabelsSection({ ctx }: Readonly<{ ctx: MrCtx }>): ReactElement {
  return (
    <Section
      title="Labels"
      onEdit={(anchor) => {
        pickLabels({
          ctl: ctx.ctl,
          anchor,
          current: ctx.head.labels,
          done: (chosen) => {
            void setLabels(ctx, ctx.head.labels, chosen);
          },
        });
      }}
    >
      <Labels labels={ctx.head.labels} />
    </Section>
  );
}

export function Sidebar({ ctx }: Readonly<{ ctx: MrCtx }>): ReactElement {
  const { head, detail, ctl } = ctx;
  const editPeople =
    (kind: 'assignees' | 'reviewers', held: Person[]) =>
    (anchor: HTMLElement): void => {
      pickPeople({
        ctl,
        anchor,
        current: held,
        done: (chosen) => {
          void setPeople(ctx, kind, chosen);
        },
      });
    };
  return (
    <aside className="pr-sidebar" aria-label="Assignees, reviewers, labels and milestone">
      <Section title="Assignees" onEdit={editPeople('assignees', head.assignees)}>
        <People people={head.assignees} />
      </Section>
      <Section title="Reviewers" onEdit={editPeople('reviewers', head.reviewers)}>
        <People people={head.reviewers} />
      </Section>
      <LabelsSection ctx={ctx} />
      <Section
        title="Milestone"
        onEdit={(anchor) => {
          void pickMilestone(ctl, anchor, head.milestone, (milestone) => {
            void setMilestone(ctx, milestone);
          });
        }}
      >
        <MilestoneLine milestone={head.milestone} />
      </Section>
      <Section title="Approvals" onEdit={null}>
        <People people={detail.approvals?.approvedBy ?? []} none="Not approved yet" />
      </Section>
    </aside>
  );
}
