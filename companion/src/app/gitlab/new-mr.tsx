// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { useQuery } from '@tanstack/react-query';
import { router, Stack, useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { ScrollView } from 'react-native';
import type { MergeRequestTemplatesAnswer } from '@axiboard/shared/remote/dto-gitlab';

import { BodyField } from '@/components/forges/BodyField';
import { PickRow } from '@/components/forges/PickRow';
import { ErrorText, Field, formStyles, Label, PrimaryButton, SelectRow, SwitchRow } from '@/components/form';
import { refFrom } from '@/components/gitlab/parts';
import { useChoices, withRemote, type Choice, type ChoiceSource } from '@/forges/choices';
import { editMergeRequest, setGitlabNotice } from '@/gitlab/queries';
import type { RepoRef } from '@/issues/model';
import { useConnection } from '@/store/connection';
import { ask } from '@/worktrees/queries';

type Draft = {
  source: string;
  target: string;
  title: string;
  description: string;
  draft: boolean;
  squash: boolean;
  removeSourceBranch: boolean;
  assignees: Choice[];
  reviewers: Choice[];
  labels: Choice[];
  milestone: Choice[];
};

const EMPTY: Draft = { source: '', target: '', title: '', description: '', draft: false, squash: false, removeSourceBranch: false, assignees: [], reviewers: [], labels: [], milestone: [] };

/** A title from a branch's name, as the desktop fills it: the last part, in words. */
function titleFromBranch(branch: string): string {
  const words = branch
    .slice(branch.lastIndexOf('/') + 1)
    .replace(/[-_]+/g, ' ')
    .trim();
  return words.charAt(0).toUpperCase() + words.slice(1);
}

function refusal({ source, target, title }: Draft): string {
  if (!source) return 'Choose the branch the merge request comes from.';
  if (!target) return 'Choose the branch it goes into.';
  if (source === target) return 'The source and the target branch must differ.';
  return title.trim() ? '' : 'Give the merge request a title.';
}

function paramsOf({ source, target, assignees, reviewers, labels, milestone, ...fields }: Draft) {
  const ids = (list: Choice[]) => list.map((item) => Number(item.key));
  return {
    kind: 'create',
    ...fields,
    sourceBranch: source,
    targetBranch: target,
    assigneeIds: ids(assignees),
    reviewerIds: ids(reviewers),
    labels: labels.map((item) => item.key),
    ...(milestone[0] && { milestoneId: Number(milestone[0].key) }),
  };
}

const read = (repo: RepoRef, extra: Record<string, unknown>) => ask<MergeRequestTemplatesAnswer>('get-gitlab-merge-request-candidates', [repo.projectId, repo.folder, withRemote(repo, extra)], 75_000);

/** New merge request, with the fields of the desktop's page. */
export default function NewMergeRequestScreen() {
  const repo = refFrom(useLocalSearchParams<{ projectId: string; folder: string; remote?: string }>());
  return repo ? <Form repo={repo} /> : null;
}

function Form({ repo }: { repo: RepoRef }) {
  const source: ChoiceSource = { service: 'gitlab-mr', ref: repo };
  const online = useConnection((c) => c.status.state === 'online');
  const branches = useChoices(source, 'branches', '', true);
  // An older computer refuses the templates' kinds: then there are none to choose.
  const templates = useQuery({ queryKey: ['mr-templates', repo.projectId, repo.folder, repo.remote ?? ''], queryFn: () => read(repo, { kind: 'templates' }), enabled: online });
  const listed = templates.data?.ok ? templates.data : null;
  const [draft, setDraft] = useState<Draft>(EMPTY);
  const [template, setTemplate] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const patch = (next: Partial<Draft>) => {
    setDraft((was) => ({ ...was, ...next }));
    setError('');
  };
  const filled = { ...draft, target: draft.target || listed?.ref || '' };
  const branch = (name: string) => (name ? [{ key: name, label: name }] : []);

  const choose = async (path: string) => {
    setTemplate(path);
    const answer = await read(repo, { kind: 'template', path, ref: listed?.ref ?? '' });
    if (answer.ok) patch({ description: answer.text ?? '' });
    else setError(answer.error || 'The template could not be read.');
  };

  const submit = async () => {
    const wrong = refusal(filled);
    setError(wrong);
    if (wrong) return;
    setBusy(true);
    const answer = await editMergeRequest(repo, paramsOf(filled));
    setBusy(false);
    if (!answer.ok) {
      setError(answer.error || 'GitLab did not create the merge request.');
      return;
    }
    setGitlabNotice(repo.projectId, { kind: 'ok', text: answer.message || 'Merge request created.' });
    const iid = (answer.result as { iid?: number } | undefined)?.iid;
    if (!iid) {
      router.back();
      return;
    }
    router.replace({ pathname: '/gitlab/mr/[iid]', params: { iid: String(iid), projectId: repo.projectId, folder: repo.folder, remote: repo.remote ?? '', title: filled.title } });
  };

  return (
    <ScrollView style={formStyles.screen} contentContainerStyle={formStyles.content} keyboardShouldPersistTaps="handled">
      <Stack.Screen options={{ title: 'New merge request' }} />
      <ErrorText>{branches.error?.message}</ErrorText>
      <PickRow title="From" empty="Source branch" source={source} kind="branches" value={branch(draft.source)} onChange={([next]) => patch({ source: next?.key ?? '', title: draft.title || titleFromBranch(next?.key ?? '') })} />
      <PickRow title="Into" empty="Target branch" source={source} kind="branches" value={branch(filled.target)} onChange={([next]) => patch({ target: next?.key ?? '' })} />
      <Label>Title</Label>
      <Field value={draft.title} onChangeText={(title) => patch({ title })} maxLength={256} autoCapitalize="sentences" placeholder="Title" accessibilityLabel="Title" />
      {listed?.items?.length ? (
        <>
          <Label>Template</Label>
          <SelectRow
            title="Start from a template"
            placeholder="Use a template"
            choices={listed.items.map((item) => ({ key: item.path, label: item.name }))}
            selected={template}
            onSelect={(path) => {
              choose(path).catch(() => {});
            }}
          />
        </>
      ) : null}
      <Label>Description</Label>
      <BodyField value={draft.description} onChange={(description) => patch({ description })} placeholder="Describe the merge request" />
      <PickRow title="Assignees" source={source} kind="users" multi value={draft.assignees} onChange={(assignees) => patch({ assignees })} />
      <PickRow title="Reviewers" source={source} kind="users" multi value={draft.reviewers} onChange={(reviewers) => patch({ reviewers })} />
      <PickRow title="Labels" source={source} kind="labels" multi value={draft.labels} onChange={(labels) => patch({ labels })} />
      <PickRow title="Milestone" source={source} kind="milestones" value={draft.milestone} onChange={(milestone) => patch({ milestone })} />
      <SwitchRow label="Mark as a draft" value={draft.draft} onChange={(value) => patch({ draft: value })} />
      <SwitchRow label="Squash commits when merging" value={draft.squash} onChange={(squash) => patch({ squash })} />
      <SwitchRow label="Delete the source branch when merged" value={draft.removeSourceBranch} onChange={(removeSourceBranch) => patch({ removeSourceBranch })} />
      <ErrorText>{error}</ErrorText>
      <PrimaryButton label="Create merge request" busyLabel="Creating…" busy={busy} disabled={!online} onPress={submit} />
    </ScrollView>
  );
}
