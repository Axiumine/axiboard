// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { Pressable, StyleSheet, Text, View } from 'react-native';

import { Chips } from '@/components/form';
import { IssuesList } from '@/components/gitlab/IssuesList';
import { MergeRequestsList } from '@/components/gitlab/MergeRequestsList';
import { PipelinesList } from '@/components/gitlab/PipelinesList';
import { Loading, partStyles, Problem, s } from '@/components/gitlab/parts';
import type { GitlabRepo } from '@/components/gitlab/useGitlabRepo';
import { NoticeBar } from '@/components/actions/parts';
import { GITLAB_VIEWS, parseGitlabView, statusProblem, type GitlabView } from '@/gitlab/model';
import { reloadGitlab, setGitlabNotice, useGitlabNotice } from '@/gitlab/queries';
import type { Project } from '@/projects/model';
import { useProjectUi } from '@/projects/ui-store';
import { colors, spacing } from '@/theme';
import { RepoChips } from '../RepoChips';

/**
 * The Git tab's GitLab view, as the desktop's GitLab views but smaller: the merge requests, issues and pipelines of the
 * chosen repository on GitLab, read by glab on the computer. It says what is missing (glab, a GitLab remote, the
 * sign-in) in place of the lists. A repository with several GitLab remotes has a choice of remote.
 */
export function GitlabTab({ project, repo, active = true }: { project: Project; repo: GitlabRepo; active?: boolean }) {
  const pid = project.id;
  const [view, patchUi] = useProjectUi(pid, (ui) => parseGitlabView(ui.gitlabView));
  const notice = useGitlabNotice(pid);
  const { ref, status, repositories, selection, only, setRemote } = repo;
  const problem = statusProblem(status.data);
  const target = status.data && 'state' in status.data && status.data.state === 'ready' ? status.data.target : null;
  const remotes = target?.remotes ?? [];

  let body;
  if (!repo.supported || !ref) {
    body = <Problem title="GitLab" text={repo.supported ? 'No folder of this project is attached yet.' : 'GitLab needs a newer Axiboard on the computer.'} />;
  } else if (!status.data) {
    body = status.error ? <Problem title="GitLab" text={status.error.message} onRetry={() => status.refetch()} /> : <Loading text="Reading GitLab…" />;
  } else if (problem) {
    body = <Problem title={problem.title} text={problem.text} onRetry={() => { status.refetch().catch(() => {}); reloadGitlab(ref).catch(() => {}); }} />;
  } else if (view === 'issues') {
    body = <IssuesList gitlabRef={ref} active={active} />;
  } else {
    body = view === 'pipelines' ? <PipelinesList gitlabRef={ref} active={active} /> : <MergeRequestsList gitlabRef={ref} active={active} />;
  }

  return (
    <View style={s.screen}>
      <RepoChips repos={repositories} selected={selection.primary} onSelect={only} />
      {remotes.length > 1 ? (
        <View style={styles.remotes}>
          <Text style={partStyles.meta}>Remote</Text>
          <Chips items={remotes.map((remote) => ({ key: remote.name, label: `${remote.name} (${remote.slug})` }))} selected={ref?.remote ?? target?.remote ?? null} onSelect={setRemote} />
        </View>
      ) : null}
      {!problem && ref && status.data ? (
        <View style={styles.switchBar}>
          <View style={styles.switch} accessibilityRole="tablist" accessibilityLabel="GitLab view">
            {GITLAB_VIEWS.map(({ key, label }) => {
              const on = key === view;
              return (
                <Pressable key={key} onPress={() => patchUi({ gitlabView: key as GitlabView })} style={[styles.option, on && styles.optionOn]} accessibilityRole="tab" accessibilityState={{ selected: on }}>
                  <Text style={[styles.optionText, on && styles.optionTextOn]} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.8}>{label}</Text>
                </Pressable>
              );
            })}
          </View>
        </View>
      ) : null}
      {notice ? <NoticeBar notice={notice} onClose={() => setGitlabNotice(pid, null)} /> : null}
      <View style={s.screen}>{body}</View>
    </View>
  );
}

const styles = StyleSheet.create({
  remotes: { paddingHorizontal: spacing.lg, paddingTop: spacing.sm, gap: spacing.xs },
  switchBar: { paddingHorizontal: spacing.lg, paddingVertical: spacing.sm },
  switch: { height: 34, flexDirection: 'row', backgroundColor: colors.background, borderRadius: 10, padding: 3, borderWidth: StyleSheet.hairlineWidth, borderColor: colors.border },
  option: { flex: 1, alignItems: 'center', justifyContent: 'center', borderRadius: 7 },
  optionOn: { backgroundColor: 'rgba(122,132,255,0.16)' },
  optionText: { color: colors.textDim, fontSize: 12.5, fontWeight: '600', paddingHorizontal: 2 },
  optionTextOn: { color: '#e4e4fa' },
});
