// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The sidebar of an issue's page, as GitLab's: assignees, labels, the milestone, the due date, the weight (where the
// edition has one), whether the issue is confidential, the merge requests that mention it (each with its gear for those
// who may edit), and locking and deleting the issue.
import type { ReactElement } from 'react';
import { When } from '../../pull-requests/commits-checks';
import { deleteIssue, setAssignees, setConfidential, setDueDate, setLabels, setLocked, setMilestone } from './issue-actions';
import type { IssueCtx } from './issue-actions';
import { pickItems, pickMilestone } from './pickers';
import { Labels, MilestoneLine, People, Section } from './side';
import { fieldsIn } from '../../../../common/unknown-values';
import type { Label, Person } from './model';

function DueDate({ ctx }: Readonly<{ ctx: IssueCtx }>): ReactElement {
  const { head, detail, ctl } = ctx;
  if (detail.editing !== 'due') return head.dueDate ? <span>{head.dueDate}</span> : <span className="pr-muted">No due date</span>;
  const close = (): void => {
    detail.editing = null;
    ctl.bump();
  };
  return (
    <form
      className="iss-due"
      onSubmit={(event) => {
        event.preventDefault();
        void setDueDate(ctx, String(fieldsIn(event.currentTarget.elements.namedItem('due')).value) || null);
      }}
    >
      <input
        name="due"
        type="date"
        defaultValue={head.dueDate ?? ''}
        aria-label="Due date"
        autoFocus
        onKeyDown={(event) => {
          if (event.key === 'Escape') close();
        }}
      />
      <button type="submit" className="ws-btn ws-btn--sm ws-btn--primary">
        Save
      </button>
      {head.dueDate ? (
        <button
          type="button"
          className="ws-btn ws-btn--sm"
          onClick={() => {
            void setDueDate(ctx, null);
          }}
        >
          Remove
        </button>
      ) : null}
      <button type="button" className="ws-btn ws-btn--sm" onClick={close}>
        Cancel
      </button>
    </form>
  );
}

function Confidential({ ctx }: Readonly<{ ctx: IssueCtx }>): ReactElement {
  const { head } = ctx;
  return (
    <>
      <span className={head.confidential ? '' : 'pr-muted'}>{head.confidential ? "Confidential: only the project's members can see it" : 'Not confidential'}</span>
      {head.can.write ? (
        <button
          type="button"
          className="pr-link-btn"
          onClick={() => {
            void setConfidential(ctx, !head.confidential);
          }}
        >
          {head.confidential ? 'Turn off' : 'Turn on'}
        </button>
      ) : null}
    </>
  );
}

function Related({ ctx }: Readonly<{ ctx: IssueCtx }>): ReactElement {
  const { relatedMergeRequests: merge } = ctx.head;
  if (!merge.length) return <span className="pr-muted">None</span>;
  return (
    <>
      {merge.map((request) => (
        <div key={request.number} className="pr-side-person">
          <button
            type="button"
            className="pr-link-btn"
            title={request.title}
            onClick={() => {
              void window.api.openExternal(request.url);
            }}
          >{`!${request.number} ${request.title}`}</button>
          <span className="pr-muted">{request.draft ? `${request.state}, draft` : request.state}</span>
        </div>
      ))}
    </>
  );
}

function Admin({ ctx }: Readonly<{ ctx: IssueCtx }>): ReactElement | null {
  const { head } = ctx;
  if (!head.can.write && !head.can.delete) return null;
  return (
    <section className="pr-side iss-admin">
      {head.can.write ? (
        <button
          type="button"
          className="pr-link-btn"
          onClick={() => {
            void setLocked(ctx, !head.locked);
          }}
        >
          {head.locked ? 'Unlock discussion' : 'Lock discussion'}
        </button>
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

function PeopleAndLabels({ ctx }: Readonly<{ ctx: IssueCtx }>): ReactElement {
  const { head, ctl } = ctx;
  const edit = head.can.write;
  const editLabels = (anchor: HTMLElement): void => {
    pickItems<Label>({
      ctl,
      side: 'labels',
      anchor,
      current: head.labels,
      done: (chosen) => {
        void setLabels(
          ctx,
          head.labels.map((label) => label.name),
          chosen.map((item) => item.name),
        );
      },
    });
  };
  const editPeople = (anchor: HTMLElement): void => {
    pickItems<Person>({
      ctl,
      side: 'assignees',
      anchor,
      current: head.assignees,
      done: (chosen) => {
        void setAssignees(
          ctx,
          head.assignees.map((person) => person.id),
          chosen.map((item) => item.id),
        );
      },
    });
  };
  return (
    <>
      <Section title="Assignees" onEdit={edit ? editPeople : null}>
        <People people={head.assignees} />
      </Section>
      <Section title="Labels" onEdit={edit ? editLabels : null}>
        <Labels labels={head.labels} />
      </Section>
    </>
  );
}

function MilestoneSection({ ctx }: Readonly<{ ctx: IssueCtx }>): ReactElement {
  const { head, ctl } = ctx;
  const edit = head.can.write;
  return (
    <Section
      title="Milestone"
      onEdit={
        edit
          ? (anchor) => {
              void pickMilestone(ctl, anchor, head.milestone, (milestone) => {
                void setMilestone(ctx, milestone);
              });
            }
          : null
      }
    >
      <MilestoneLine milestone={head.milestone} />
    </Section>
  );
}

function DueSection({ ctx }: Readonly<{ ctx: IssueCtx }>): ReactElement {
  const { head, detail, ctl } = ctx;
  const edit = head.can.write;
  return (
    <Section
      title="Due date"
      onEdit={
        edit
          ? () => {
              detail.editing = 'due';
              ctl.bump();
            }
          : null
      }
    >
      <DueDate ctx={ctx} />
    </Section>
  );
}

export function Sidebar({ ctx }: Readonly<{ ctx: IssueCtx }>): ReactElement {
  const { head } = ctx;
  return (
    <aside className="pr-sidebar" aria-label="Assignees, labels and milestone">
      <PeopleAndLabels ctx={ctx} />
      <MilestoneSection ctx={ctx} />
      <DueSection ctx={ctx} />
      {head.weight === null ? null : (
        <Section title="Weight" onEdit={null}>
          <span>{head.weight}</span>
        </Section>
      )}
      <Section title="Confidentiality" onEdit={null}>
        <Confidential ctx={ctx} />
      </Section>
      <Section title="Merge requests" onEdit={null}>
        <Related ctx={ctx} />
      </Section>
      <Admin ctx={ctx} />
      {head.createdAt ? (
        <span className="pr-muted iss-created">
          Created <When iso={head.createdAt} />
        </span>
      ) : null}
    </aside>
  );
}
