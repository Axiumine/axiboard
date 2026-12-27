// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { StyleSheet, Text, View } from 'react-native';

import { NoticeBar } from '@/components/actions/parts';
import { Chips } from '@/components/form';
import { IssuesList } from '@/components/gitlab/IssuesList';
import { MergeRequestsList } from '@/components/gitlab/MergeRequestsList';
import { PipelinesList } from '@/components/gitlab/PipelinesList';
import { Loading, partStyles, Problem, s } from '@/components/gitlab/parts';
import type { GitlabRepo } from '@/components/gitlab/useGitlabRepo';
import { statusProblem, type GitlabRef, type GitlabView } from '@/gitlab/model';
import { reloadGitlab, setGitlabNotice, useGitlabNotice } from '@/gitlab/queries';
import { spacing } from '@/theme';

const LISTS: Record<GitlabView, (props: { gitlabRef: GitlabRef; active: boolean }) => React.ReactElement> = { mrs: MergeRequestsList, issues: IssuesList, pipelines: PipelinesList };

/**
 * A view of GitLab in the Git tab, as the desktop's but smaller: the merge requests, the issues or the pipelines of the
 * shown repository, read by glab on the computer. It says what is missing (glab, the sign-in) in place of the list. A
 * repository with several GitLab remotes has a choice of remote.
 */
export function GitlabTab({ projectId, view, repo, active = true }: { projectId: string; view: GitlabView; repo: GitlabRepo; active?: boolean }) {
  const notice = useGitlabNotice(projectId);
  const { ref, status, setRemote } = repo;
  const problem = statusProblem(status.data);
  const target = status.data && 'state' in status.data && status.data.state === 'ready' ? status.data.target : null;
  const remotes = target?.remotes ?? [];
  const List = LISTS[view];

  let body;
  if (!repo.supported || !ref) {
    body = <Problem title="GitLab" text={repo.supported ? 'No folder of this project is attached yet.' : 'GitLab needs a newer Axiboard on the computer.'} />;
  } else if (!status.data) {
    body = status.error ? <Problem title="GitLab" text={status.error.message} onRetry={() => status.refetch()} /> : <Loading text="Reading GitLab…" />;
  } else if (problem) {
    body = (
      <Problem
        title={problem.title}
        text={problem.text}
        onRetry={() => {
          status.refetch().catch(() => {});
          reloadGitlab(ref).catch(() => {});
        }}
      />
    );
  } else body = <List gitlabRef={ref} active={active} />;

  return (
    <View style={s.screen}>
      {remotes.length > 1 ? (
        <View style={styles.remotes}>
          <Text style={partStyles.meta}>Remote</Text>
          <Chips items={remotes.map((remote) => ({ key: remote.name, label: `${remote.name} (${remote.slug})` }))} selected={ref?.remote ?? target?.remote ?? null} onSelect={setRemote} />
        </View>
      ) : null}
      {notice ? <NoticeBar notice={notice} onClose={() => setGitlabNotice(projectId, null)} /> : null}
      <View style={s.screen}>{body}</View>
    </View>
  );
}

const styles = StyleSheet.create({
  remotes: { paddingHorizontal: spacing.lg, paddingTop: spacing.sm, gap: spacing.xs },
});
