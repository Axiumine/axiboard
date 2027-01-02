// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// "Create status badge": a workflow's badge as Markdown, for a branch and an event, as on the desktop.
import { useState } from 'react';
import { StyleSheet, View } from 'react-native';

import { badgeMarkdown, type Workflow } from '@/actions/model';
import { useDispatchForm, type ActionsRef } from '@/actions/queries';
import { Chips, Code, Field, Label, PrimaryButton } from '@/components/form';
import { Sheet } from '@/components/Sheet';
import { spacing } from '@/theme';

/** What a workflow usually starts on, while its file has not said. */
const EVENTS = ['push', 'pull_request', 'schedule', 'workflow_dispatch'];

type Props = { at: ActionsRef; workflow: Workflow; repo: { host: string; owner: string; repo: string }; onCopy: (markdown: string) => void; onClose: () => void };

export function BadgeSheet({ at, workflow, repo, onCopy, onClose }: Props) {
  const [branch, setBranch] = useState('');
  const [event, setEvent] = useState('');
  const form = useDispatchForm(at, workflow.id, null, !workflow.dynamic);
  const known = form.data?.ok ? form.data.events : [];
  const events = known.length ? known : EVENTS;
  const markdown = badgeMarkdown({ name: workflow.name, host: repo.host, owner: repo.owner, repo: repo.repo, file: workflow.file, branch: branch.trim(), event });
  return (
    <Sheet visible title="Create status badge" onClose={onClose}>
      <View style={styles.body}>
        <Label>Branch</Label>
        <Field value={branch} onChangeText={setBranch} placeholder="Default branch" autoCapitalize="none" autoCorrect={false} accessibilityLabel="Branch" />
        <Label>Event</Label>
        <Chips items={[{ key: '', label: 'Default' }, ...events.map((name) => ({ key: name, label: name }))]} selected={event} onSelect={setEvent} />
        <Label>Markdown</Label>
        <Code>{markdown}</Code>
        <PrimaryButton
          label="Copy status badge Markdown"
          onPress={() => {
            onClose();
            onCopy(markdown);
          }}
        />
      </View>
    </Sheet>
  );
}

const styles = StyleSheet.create({
  body: { paddingHorizontal: spacing.lg, paddingBottom: spacing.md, gap: spacing.sm },
});
