// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { Text } from 'react-native';

import { PickRow } from '@/components/forges/PickRow';
import { changed, type Choice, type ChoiceSource } from '@/forges/choices';
import type { GitlabRef, IssueHead } from '@/gitlab/model';
import { actionStyles as s } from '@/components/actions/parts';

/** Assignees, labels and milestone of a GitLab issue, saved as each sheet is closed, where the account may. */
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
      {head.dueDate ? <Text style={s.faint}>Due {head.dueDate}</Text> : null}
    </>
  );
}
