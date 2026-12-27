// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { router } from 'expo-router';
import { useMemo, useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';

import { actionStyles as s } from '@/components/actions/parts';
import { Chips } from '@/components/form';
import { refParams } from '@/components/gitlab/parts';
import { Sheet } from '@/components/Sheet';
import { BUILD_LABEL, buildRequest, issueBuildKey } from '@/factory/mark-model';
import { useFactoryMarks } from '@/factory/mark-queries';
import { useFactorySend } from '@/factory/queries';
import { useChosenRemotes } from '@/git/chosen-remotes';
import { countsText, githubLine, type IssueLine, type IssueState, type RepoRef } from '@/issues/model';
import { reloadGithubIssues, useGithubIssues } from '@/issues/queries';
import { useCapability } from '@/store/connection';
import { spacing } from '@/theme';
import { IssueListView } from './IssueListView';
import { partStyles } from './parts';

/** GH Issues: the issues of a repository on GitHub, read by gh on the computer. A repository with several GitHub remotes has a choice of them, the one of Pull Requests and Actions. */
export function GithubIssues({ projectId, folder, active }: { projectId: string; folder: string; active: boolean }) {
  const [remotes, chooseRemote] = useChosenRemotes(projectId, 'github');
  const remote = remotes?.[folder];
  const ref = useMemo<RepoRef>(() => ({ projectId, folder, remote }), [projectId, folder, remote]);
  const [state, setState] = useState<IssueState>('opened');
  const query = useGithubIssues(ref, state, active);
  const pages = query.data?.pages;
  const rows = useMemo(() => pages?.flatMap((page) => (page.items ?? []).map(githubLine)), [pages]);
  const first = pages?.[0];
  const choices = first?.remotes ?? [];
  // What is opened is of the remote the list is of, whatever is chosen meanwhile.
  const shown = refParams({ ...ref, remote: remote ?? first?.remote });
  // A long press on an issue offers what the desktop's Start menu does: the factory builds it, while no job works on it.
  const factory = useFactoryMarks(projectId);
  const { send } = useFactorySend(projectId);
  const canCreate = useCapability('get-issue-templates');
  const [menu, setMenu] = useState<IssueLine | null>(null);
  const buildKey = menu ? issueBuildKey(factory, folder, menu.number) : null;
  return (
    <View style={s.screen}>
      {choices.length > 1 ? (
        <View style={styles.remotes}>
          <Text style={partStyles.meta}>Remote</Text>
          <Chips items={choices.map((choice) => ({ key: choice.name, label: `${choice.name} (${choice.slug})` }))} selected={remote ?? first?.remote ?? null} onSelect={(name) => chooseRemote(folder, name)} />
        </View>
      ) : null}
      <IssueListView
        query={query}
        rows={rows}
        state={state}
        onState={setState}
        counts={countsText(first?.openCount, first?.closedCount)}
        onOpen={(row) => router.push({ pathname: '/issues/[number]', params: { number: String(row.number), ...shown, title: row.title } })}
        onLongPress={factory?.enabled ? setMenu : undefined}
        onReload={() => reloadGithubIssues(ref)}
        onNew={canCreate ? () => router.push({ pathname: '/issues/new', params: shown }) : undefined}
      />
      <Sheet
        visible={menu !== null}
        title={menu ? `#${menu.number} ${menu.title}` : ''}
        options={
          buildKey && factory
            ? [
                {
                  label: BUILD_LABEL,
                  onPress: () => {
                    void send(buildRequest(buildKey, factory));
                  },
                },
              ]
            : []
        }
        footer={buildKey ? undefined : 'The factory cannot build this one: a job already works on it, or it reads its issues from another folder.'}
        onClose={() => setMenu(null)}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  remotes: { paddingHorizontal: spacing.lg, paddingTop: spacing.sm, gap: spacing.xs },
});
