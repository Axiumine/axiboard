// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { useQuery } from '@tanstack/react-query';
import { router, Stack } from 'expo-router';
import { useState } from 'react';
import { ScrollView } from 'react-native';
import type { IssueTemplatesAnswer } from '@axiboard/shared/remote/dto-issues';

import { ErrorText, Field, formStyles, Hint, Label, PrimaryButton, SelectRow, SwitchRow } from '@/components/form';
import { withRemote, type Choice, type ChoiceSource } from '@/forges/choices';
import { editIssue, setGitlabNotice } from '@/gitlab/queries';
import type { RepoRef } from '@/issues/model';
import { editGithubIssue, setIssuesNotice } from '@/issues/queries';
import { useCapability, useConnection } from '@/store/connection';
import { ask } from '@/worktrees/queries';
import { BodyField } from './BodyField';
import { PickRow } from './PickRow';

type Draft = { title: string; body: string; labels: Choice[]; assignees: Choice[]; milestone: Choice[]; confidential: boolean };
type Service = 'GitHub' | 'GitLab';

/** Creates the issue: its number, or what went wrong. */
async function create(service: Service, repo: RepoRef, repositoryId: string, draft: Draft): Promise<{ number?: number; error?: string }> {
  const { title, body, confidential } = draft;
  const keys = (list: Choice[]) => list.map((item) => item.key);
  const milestoneId = draft.milestone[0]?.key;
  const shared = { kind: 'create', title, body, assigneeIds: keys(draft.assignees), ...(milestoneId && { milestoneId }) };
  if (service === 'GitHub') {
    const answer = await editGithubIssue(repo, { ...shared, repositoryId, labelIds: keys(draft.labels) });
    if (!answer.ok) return { error: answer.error || 'GitHub did not create the issue.' };
    setIssuesNotice(repo.projectId, { kind: 'ok', text: answer.message || 'Issue created.' });
    return { number: (answer.result as { createIssue?: { issue?: { number?: number } } } | undefined)?.createIssue?.issue?.number };
  }
  const answer = await editIssue(repo, { ...shared, labels: keys(draft.labels), ...(confidential && { confidential }) });
  if (!answer.ok) return { error: answer.error || 'GitLab did not create the issue.' };
  setGitlabNotice(repo.projectId, { kind: 'ok', text: answer.message || 'Issue created.' });
  return { number: (answer.result as { iid?: number } | undefined)?.iid };
}

/** New issue, with the desktop's fields: a template to start from, title, description, assignees, labels, milestone. */
export function NewIssueForm({ service, repo }: { service: Service; repo: RepoRef }) {
  const gitlab = service === 'GitLab';
  const templatesMethod = gitlab ? 'get-gitlab-issue-templates' : 'get-issue-templates';
  const canTemplates = useCapability(templatesMethod);
  const canMilestone = useCapability('get-issue-candidates') || gitlab;
  const online = useConnection((c) => c.status.state === 'online');
  const read = useQuery({
    queryKey: ['issue-templates', service, repo.projectId, repo.folder, repo.remote ?? ''],
    queryFn: () => ask<IssueTemplatesAnswer>(templatesMethod, [repo.projectId, repo.folder, withRemote(repo)], 75_000),
    enabled: online && canTemplates,
  });
  const templates = read.data?.templates ?? [];
  const [draft, setDraft] = useState<Draft>({ title: '', body: '', labels: [], assignees: [], milestone: [], confidential: false });
  const [template, setTemplate] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const patch = (next: Partial<Draft>) => {
    setDraft((was) => ({ ...was, ...next }));
    setError('');
  };
  const source: ChoiceSource = { service: gitlab ? 'gitlab-issue' : 'github', ref: repo };
  // GitHub makes an issue in the repository's own id, read with its templates.
  const ready = gitlab || !!read.data?.repoId;

  const submit = async () => {
    if (!draft.title.trim()) {
      setError('Give the issue a title.');
      return;
    }
    setBusy(true);
    const made = await create(service, repo, read.data?.repoId ?? '', draft);
    setBusy(false);
    if (made.error) {
      setError(made.error);
      return;
    }
    if (!made.number) {
      router.back();
      return;
    }
    const params = { number: String(made.number), projectId: repo.projectId, folder: repo.folder, remote: repo.remote ?? '', title: draft.title };
    router.replace({ pathname: gitlab ? '/gitlab/issue/[number]' : '/issues/[number]', params });
  };

  return (
    <ScrollView style={formStyles.screen} contentContainerStyle={formStyles.content} keyboardShouldPersistTaps="handled">
      <Stack.Screen options={{ title: 'New issue' }} />
      {!gitlab && !canTemplates ? <Hint>A new issue on GitHub needs a newer Axiboard on the computer.</Hint> : null}
      <ErrorText>{read.data && !read.data.ok ? read.data.error : ''}</ErrorText>
      {templates.length ? (
        <>
          <Label>Template</Label>
          <SelectRow
            title="Choose a template"
            placeholder="Blank issue"
            choices={templates.map((item) => ({ key: item.name, label: item.name }))}
            selected={template}
            onSelect={(name) => {
              const chosen = templates.find((item) => item.name === name);
              setTemplate(name);
              if (chosen) patch({ title: chosen.title || draft.title, body: chosen.body });
            }}
          />
        </>
      ) : null}
      <Label>Title</Label>
      <Field value={draft.title} onChangeText={(title) => patch({ title })} maxLength={256} autoCapitalize="sentences" placeholder="Title" accessibilityLabel="Title" />
      <Label>Description</Label>
      <BodyField value={draft.body} onChange={(body) => patch({ body })} placeholder="Describe the issue" />
      <PickRow title="Assignees" source={source} kind="users" multi value={draft.assignees} onChange={(assignees) => patch({ assignees })} />
      <PickRow title="Labels" source={source} kind="labels" multi value={draft.labels} onChange={(labels) => patch({ labels })} />
      {canMilestone ? <PickRow title="Milestone" source={source} kind="milestones" value={draft.milestone} onChange={(milestone) => patch({ milestone })} /> : null}
      {gitlab ? <SwitchRow label="This issue is confidential" value={draft.confidential} onChange={(confidential) => patch({ confidential })} /> : null}
      <ErrorText>{error}</ErrorText>
      <PrimaryButton label={gitlab ? 'Create issue' : 'Submit new issue'} busyLabel="Creating…" busy={busy} disabled={!online || !ready} onPress={submit} />
    </ScrollView>
  );
}
