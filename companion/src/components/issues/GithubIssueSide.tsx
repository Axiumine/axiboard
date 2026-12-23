// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { PickRow } from '@/components/forges/PickRow';
import { changed, type Choice, type ChoiceSource } from '@/forges/choices';
import type { GithubIssueHead, RepoRef } from '@/issues/model';
import { useCapability } from '@/store/connection';

/** Assignees, labels and milestone of a GitHub issue, saved as each sheet is closed, where the account may. */
export function GithubIssueSide({ issueRef, head, onChange }: { issueRef: RepoRef; head: GithubIssueHead; onChange: (doing: string, params: Record<string, unknown>) => void }) {
  const canMilestone = useCapability('get-issue-candidates');
  const source: ChoiceSource = { service: 'github', ref: issueRef };
  const edits = head.can.label || head.can.update;
  const assignees = head.assignees.map((person) => ({ key: person.id, label: person.login }));
  const labels = head.labels.map((label) => ({ key: label.id, label: label.name, color: label.color }));
  const milestone = head.milestone ? [{ key: head.milestone.id, label: head.milestone.title }] : [];
  const sets = (kind: 'assignees' | 'labels', before: Choice[]) => (next: Choice[]) => {
    const { add, remove } = changed(before, next);
    if (add.length || remove.length) onChange(`Saving the ${kind}`, { kind, issueId: head.id, add, remove });
  };
  const setMilestone = ([next]: Choice[]) => {
    if (next?.key !== milestone[0]?.key) onChange('Saving the milestone', { kind: 'milestone', issueId: head.id, ...(next && { milestoneId: next.key }) });
  };
  return (
    <>
      <PickRow title="Assignees" empty="No one assigned" source={source} kind="users" multi value={assignees} onChange={edits ? sets('assignees', assignees) : undefined} />
      <PickRow title="Labels" empty="None yet" source={source} kind="labels" multi value={labels} onChange={edits ? sets('labels', labels) : undefined} />
      <PickRow title="Milestone" source={source} kind="milestones" value={milestone} onChange={edits && canMilestone ? setMilestone : undefined} />
    </>
  );
}
