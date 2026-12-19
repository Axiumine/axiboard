// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { router } from 'expo-router';
import { useMemo, useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';

import { actionStyles as s } from '@/components/actions/parts';
import { Chips } from '@/components/form';
import { refParams } from '@/components/gitlab/parts';
import { countsText, githubLine, type IssueState, type RepoRef } from '@/issues/model';
import { reloadGithubIssues, useGithubIssues } from '@/issues/queries';
import { useProjectUi } from '@/projects/ui-store';
import { spacing } from '@/theme';
import { IssueListView } from './IssueListView';
import { partStyles } from './parts';

/** GH Issues: the issues of a repository on GitHub, read by gh on the computer. A repository with several GitHub remotes has a choice of them, the one of Pull Requests and Actions. */
export function GithubIssues({ projectId, folder, active }: { projectId: string; folder: string; active: boolean }) {
  const [remotes, patchUi] = useProjectUi(projectId, (ui) => ui.pullRemotes);
  const remote = remotes?.[folder];
  const ref = useMemo<RepoRef>(() => ({ projectId, folder, remote }), [projectId, folder, remote]);
  const [state, setState] = useState<IssueState>('opened');
  const query = useGithubIssues(ref, state, active);
  const pages = query.data?.pages;
  const rows = useMemo(() => pages?.flatMap((page) => (page.items ?? []).map(githubLine)), [pages]);
  const first = pages?.[0];
  const choices = first?.remotes ?? [];
  return (
    <View style={s.screen}>
      {choices.length > 1 ? (
        <View style={styles.remotes}>
          <Text style={partStyles.meta}>Remote</Text>
          <Chips items={choices.map((choice) => ({ key: choice.name, label: `${choice.name} (${choice.slug})` }))} selected={remote ?? first?.remote ?? null} onSelect={(name) => patchUi({ pullRemotes: { ...remotes, [folder]: name } })} />
        </View>
      ) : null}
      <IssueListView
        query={query}
        rows={rows}
        state={state}
        onState={setState}
        counts={countsText(first?.openCount, first?.closedCount)}
        onOpen={(row) => router.push({ pathname: '/issues/[number]', params: { number: String(row.number), ...refParams(ref), title: row.title } })}
        onReload={() => reloadGithubIssues(ref)}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  remotes: { paddingHorizontal: spacing.lg, paddingTop: spacing.sm, gap: spacing.xs },
});
