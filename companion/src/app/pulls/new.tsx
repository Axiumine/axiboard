// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { router, Stack, useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { ScrollView } from 'react-native';

import { BodyField } from '@/components/forges/BodyField';
import { PickRow } from '@/components/forges/PickRow';
import { ErrorText, Field, formStyles, Label, PrimaryButton, SwitchRow } from '@/components/form';
import { refFrom } from '@/components/gitlab/parts';
import { useChoices, type ChoiceSource } from '@/forges/choices';
import { editPullRequest, setPullNotice } from '@/pulls/queries';
import { useCapability, useConnection } from '@/store/connection';

/** New pull request, from one branch into another, with the fields of the desktop's dialog. */
export default function NewPullRequestScreen() {
  const repo = refFrom(useLocalSearchParams<{ projectId: string; folder: string; remote?: string }>());
  return repo ? <Form source={{ service: 'github', ref: repo }} /> : null;
}

function Form({ source }: { source: ChoiceSource }) {
  const { ref } = source;
  const online = useConnection((c) => c.status.state === 'online');
  const detailed = useCapability('get-pull-request-conversation');
  const branches = useChoices(source, 'branches', '', true);
  const [head, setHead] = useState('');
  const [chosenBase, setBase] = useState('');
  const [title, setTitle] = useState('');
  const [body, setBody] = useState('');
  const [draft, setDraft] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const base = chosenBase || branches.data?.defaultBranch || '';
  const branch = (name: string) => (name ? [{ key: name, label: name }] : []);

  const submit = async () => {
    const wrong = !head ? 'Choose the branch to merge.' : !base ? 'Choose the branch it goes into.' : head === base ? 'Choose two different branches.' : !title.trim() ? 'Give the pull request a title.' : '';
    setError(wrong);
    if (wrong) return;
    setBusy(true);
    const answer = await editPullRequest({ ...ref, number: 0 }, { kind: 'create', base, head, title, body, draft });
    setBusy(false);
    if (!answer.ok) {
      setError(answer.error || 'GitHub did not create the pull request.');
      return;
    }
    setPullNotice(ref.projectId, { kind: 'ok', text: answer.message || 'Pull request created.' });
    const { number } = answer as { number?: number };
    if (!number || !detailed) {
      router.back();
      return;
    }
    router.replace({ pathname: '/pulls/[number]', params: { number: String(number), projectId: ref.projectId, folder: ref.folder, remote: ref.remote ?? '', title } });
  };

  return (
    <ScrollView style={formStyles.screen} contentContainerStyle={formStyles.content} keyboardShouldPersistTaps="handled">
      <Stack.Screen options={{ title: 'New pull request' }} />
      <ErrorText>{branches.error?.message}</ErrorText>
      <PickRow title="Compare" empty="Branch to merge" source={source} kind="branches" value={branch(head)} onChange={([next]) => setHead(next?.key ?? '')} />
      <PickRow title="Base" empty="Branch to merge into" source={source} kind="branches" value={branch(base)} onChange={([next]) => setBase(next?.key ?? '')} />
      <Label>Title</Label>
      <Field value={title} onChangeText={setTitle} maxLength={256} autoCapitalize="sentences" placeholder="Title" accessibilityLabel="Title" />
      <Label>Description</Label>
      <BodyField value={body} onChange={setBody} placeholder="Describe the pull request" />
      <SwitchRow label="Create as a draft" value={draft} onChange={setDraft} />
      <ErrorText>{error}</ErrorText>
      <PrimaryButton label="Create pull request" busyLabel="Creating…" busy={busy} disabled={!online} onPress={submit} />
    </ScrollView>
  );
}
