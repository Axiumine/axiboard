// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { View, StyleSheet } from 'react-native';

import { PickRow } from '@/components/forges/PickRow';
import { changed, type Choice, type ChoiceSource } from '@/forges/choices';
import type { GitlabRef, MergeRequestHead } from '@/gitlab/model';
import { spacing } from '@/theme';

/** Assignees, reviewers, labels and milestone of a merge request, saved as each sheet is closed; GitLab refuses what the account may not. */
export function MergeRequestSide({ gitlabRef, head, onChange }: { gitlabRef: GitlabRef; head: MergeRequestHead; onChange: (doing: string, params: Record<string, unknown>) => void }) {
  const source: ChoiceSource = { service: 'gitlab-mr', ref: gitlabRef };
  const iid = head.iid;
  const people = (list: MergeRequestHead['assignees']) => list.map((person) => ({ key: String(person.id), label: person.username }));
  const assignees = people(head.assignees);
  const reviewers = people(head.reviewers);
  const labels = head.labels.map((label) => ({ key: label.name, label: label.name, color: label.color }));
  const milestone = head.milestone ? [{ key: String(head.milestone.id), label: head.milestone.title }] : [];
  const setPeople = (kind: 'assignees' | 'reviewers', before: Choice[]) => (next: Choice[]) => {
    const { add, remove } = changed(before, next);
    if (add.length || remove.length) onChange(`Saving the ${kind}`, { kind, iid, userIds: next.map((item) => Number(item.key)) });
  };
  const setLabels = (next: Choice[]) => {
    const { add, remove } = changed(labels, next);
    if (add.length || remove.length) onChange('Saving the labels', { kind: 'labels', iid, add, remove });
  };
  const setMilestone = ([next]: Choice[]) => {
    if (next?.key !== milestone[0]?.key) onChange('Saving the milestone', { kind: 'milestone', iid, milestoneId: next ? Number(next.key) : 0 });
  };
  return (
    <View style={styles.side}>
      <PickRow title="Assignees" empty="No one assigned" source={source} kind="users" multi value={assignees} onChange={setPeople('assignees', assignees)} />
      <PickRow title="Reviewers" empty="No reviewers" source={source} kind="users" multi value={reviewers} onChange={setPeople('reviewers', reviewers)} />
      <PickRow title="Labels" empty="None yet" source={source} kind="labels" multi value={labels} onChange={setLabels} />
      <PickRow title="Milestone" source={source} kind="milestones" value={milestone} onChange={setMilestone} />
    </View>
  );
}

const styles = StyleSheet.create({
  side: { marginHorizontal: spacing.lg, marginTop: spacing.md },
});
