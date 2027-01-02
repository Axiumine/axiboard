// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { useState } from 'react';

import { PickRow } from '@/components/forges/PickRow';
import { SideRow } from '@/components/forges/SideRow';
import { TextPrompt } from '@/components/TextPrompt';
import { changed, type Choice, type ChoiceSource } from '@/forges/choices';
import type { GitlabRef, IssueHead } from '@/gitlab/model';

const DATE_SHAPE = 'YYYY-MM-DD';

/** Whether a text is a day of the calendar as GitLab takes it: 2027-02-30 is none. */
function isDay(text: string): boolean {
  const date = /^\d{4}-\d{2}-\d{2}$/.test(text) ? new Date(`${text}T00:00:00Z`) : null;
  return !!date && !Number.isNaN(date.getTime()) && date.toISOString().startsWith(text);
}

/** The day an issue is due, typed; an empty one takes it away. */
function DueRow({ due, onDue }: { due: string | null; onDue?: (date: string | null) => void }) {
  const [isOpen, setOpen] = useState(false);
  return (
    <>
      <SideRow title="Due date" value={due ?? ''} empty="No due date" onPress={onDue && (() => setOpen(true))} />
      <TextPrompt
        visible={isOpen}
        title="Due date"
        message={due ? `As ${DATE_SHAPE}. Leave it empty to remove the due date.` : `As ${DATE_SHAPE}.`}
        placeholder={DATE_SHAPE}
        initialValue={due ?? ''}
        canSubmit={(text) => isDay(text.trim()) || (!text.trim() && !!due)}
        onClose={() => setOpen(false)}
        onSubmit={(text) => {
          if (text !== (due ?? '')) onDue?.(text || null);
        }}
      />
    </>
  );
}

/** Assignees, labels, milestone, due date and confidentiality of a GitLab issue, saved as each is changed, where the account may. */
export function IssueSide({ gitlabRef, head, onChange }: { gitlabRef: GitlabRef; head: IssueHead; onChange: (doing: string, params: Record<string, unknown>) => void }) {
  const source: ChoiceSource = { service: 'gitlab-issue', ref: gitlabRef };
  const edits = head.can.write;
  const number = head.number;
  const assignees = head.assignees.map((person) => ({ key: person.id, label: person.login }));
  const labels = head.labels.map((label) => ({ key: label.name, label: label.name, color: label.color }));
  const milestone = head.milestone ? [{ key: head.milestone.id, label: head.milestone.title }] : [];
  const setAssignees = (next: Choice[]) => {
    const { add, remove } = changed(assignees, next);
    if (add.length || remove.length) onChange('Saving the assignees', { kind: 'assignees', number, assigneeIds: next.map((item) => item.key) });
  };
  const setLabels = (next: Choice[]) => {
    const { add, remove } = changed(labels, next);
    if (add.length || remove.length) onChange('Saving the labels', { kind: 'labels', number, add, remove });
  };
  const setMilestone = ([next]: Choice[]) => {
    if (next?.key !== milestone[0]?.key) onChange('Saving the milestone', { kind: 'milestone', number, ...(next && { milestoneId: next.key }) });
  };
  return (
    <>
      <PickRow title="Assignees" empty="No one assigned" source={source} kind="users" multi value={assignees} onChange={edits ? setAssignees : undefined} />
      <PickRow title="Labels" empty="None yet" source={source} kind="labels" multi value={labels} onChange={edits ? setLabels : undefined} />
      <PickRow title="Milestone" source={source} kind="milestones" value={milestone} onChange={edits ? setMilestone : undefined} />
      <DueRow due={head.dueDate} onDue={edits ? (dueDate) => onChange('Saving the due date', { kind: 'due-date', number, ...(dueDate && { dueDate }) }) : undefined} />
      {head.weight === null ? null : <SideRow title="Weight" value={String(head.weight)} empty="" />}
      <SideRow
        title="Confidential"
        value={head.confidential ? "Only the project's members can see it" : ''}
        empty="Not confidential"
        action={head.confidential ? 'Turn off' : 'Turn on'}
        onPress={edits ? () => onChange('Saving the confidentiality', { kind: 'confidential', number, confidential: !head.confidential }) : undefined}
      />
    </>
  );
}
