// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { useMemo, useState, type ReactNode } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import { GitGraphView } from '@/components/git/GitGraphView';
import { useGitInfo } from '@/git/info-query';
import { historyRepos, repoColors, type RepoRef } from '@/git/repo-choice';
import type { Project } from '@/projects/model';
import { gitViews, parseGitView, type GitView } from '@/projects/tabs';
import { gitlabOffered } from '@/gitlab/model';
import { useProjectUi } from '@/projects/ui-store';
import { colors, spacing } from '@/theme';
import { useGitlabRepo } from '@/components/gitlab/useGitlabRepo';
import { RepoChips } from '../RepoChips';
import { useRepoSelection } from '../useRepoSelection';
import { ActionsTab } from './ActionsTab';
import { GitlabTab } from './GitlabTab';
import { PullRequestsTab } from './PullRequestsTab';
import { WorktreesTab } from './WorktreesTab';

/**
 * The Git tab: History | Worktrees | Pull Requests (PRs) | Actions, and GitLab for a repository on GitLab. The
 * working tree's changes are the History's "Uncommitted Changes" row. Each view
 * is built when first shown and kept, so its scroll and sheets survive
 * switching; the project remembers which one was open (a saved Changes view
 * is History now).
 */
export function GitTab({ project, active = true }: { project: Project; active?: boolean }) {
  const [saved, patchUi] = useProjectUi(project.id, (ui) => parseGitView(ui.gitView) ?? 'history');
  // GitLab is offered for a repository that is on it (the status says so); a project on GitHub never sees it.
  const gitlab = useGitlabRepo(project, active);
  const views = gitViews(gitlabOffered(gitlab.status.data));
  const view = views.some(({ key }) => key === saved) ? saved : 'history';
  const [visited, setVisited] = useState<GitView[]>([view]);
  if (!visited.includes(view)) setVisited([...visited, view]);

  const bodies: Record<GitView, ReactNode> = {
    history: <HistoryView project={project} />,
    worktrees: <WorktreesTab project={project} active={active && view === 'worktrees'} />,
    pulls: <PullRequestsTab project={project} active={active && view === 'pulls'} />,
    actions: <ActionsTab project={project} active={active && view === 'actions'} />,
    gitlab: <GitlabTab project={project} repo={gitlab} active={active && view === 'gitlab'} />,
  };

  return (
    <View style={styles.screen}>
      <View style={styles.switchBar}>
        <View style={styles.switch} accessibilityRole="tablist" accessibilityLabel="Git view">
          {views.map(({ key, label, a11y }) => {
            const on = key === view;
            return (
              <Pressable
                key={key}
                onPress={() => patchUi({ gitView: key })}
                style={[styles.option, on && styles.optionOn]}
                accessibilityRole="tab"
                accessibilityState={{ selected: on }}
                accessibilityLabel={a11y ?? label}
              >
                <Text style={[styles.optionText, on && styles.optionTextOn]} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.8}>{label}</Text>
              </Pressable>
            );
          })}
        </View>
      </View>
      <View style={styles.body}>
        {views.filter(({ key }) => key === view || visited.includes(key)).map(({ key }) => (
          <View key={key} style={[styles.body, key !== view && styles.hidden]}>{bodies[key]}</View>
        ))}
      </View>
    </View>
  );
}

/**
 * The Git Graph of the selected repositories, merged, with its actions, under the repository chips. Its
 * Uncommitted Changes row opens the changes of that repository, to stage and commit.
 */
function HistoryView({ project }: { project: Project }) {
  // The repositories are read by the Uncommitted Changes too: use what is cached. Until they arrive, the project's folders stand in.
  const info = useGitInfo(project.id, false);
  const known = info.data?.repositories;
  const repositories = useMemo(
    () => historyRepos(known ?? project.folders.map((folder): RepoRef => ({ path: folder.path }))),
    [known, project.folders],
  );
  const { selection, only, toggle } = useRepoSelection(project.id, repositories);
  const colorOf = useMemo(() => repoColors(project), [project]);
  const primary = selection.primary;

  return (
    <View style={styles.body}>
      <RepoChips repos={repositories} selected={primary} onSelect={only} checked={selection.paths} onToggle={toggle} repoColors={colorOf} />
      {primary ? (
        // Its own state (open row, selection, pages) belongs to the repositories it shows.
        <GitGraphView
          key={selection.paths.join('\n')}
          projectId={project.id}
          folders={selection.paths}
          primary={primary}
          repoColors={colorOf}
          repos={repositories}
          embedded
        />
      ) : (
        <View style={styles.empty}>
          <Text style={styles.text}>No folder of this project is attached yet.</Text>
        </View>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1 },
  body: { flex: 1 },
  hidden: { display: 'none' },
  switchBar: { paddingHorizontal: spacing.lg, paddingVertical: spacing.sm, borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: colors.border },
  switch: { height: 36, flexDirection: 'row', backgroundColor: colors.background, borderRadius: 10, padding: 3, borderWidth: StyleSheet.hairlineWidth, borderColor: colors.border },
  option: { flex: 1, alignItems: 'center', justifyContent: 'center', borderRadius: 7 },
  optionOn: { backgroundColor: 'rgba(122,132,255,0.16)' },
  // Four views across a phone: a long label shrinks a little rather than being cut.
  optionText: { color: colors.textDim, fontSize: 13, fontWeight: '600', paddingHorizontal: 2 },
  optionTextOn: { color: '#e4e4fa' },
  text: { color: colors.textFaint, fontSize: 13, paddingVertical: spacing.sm },
  empty: { paddingHorizontal: spacing.lg, paddingVertical: spacing.md },
});
