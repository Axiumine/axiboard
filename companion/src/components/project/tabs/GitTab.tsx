// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { useCallback, useMemo, useState, type ReactNode } from 'react';
import { ActivityIndicator, StyleSheet, Text, View } from 'react-native';

import { GitGraphView } from '@/components/git/GitGraphView';
import { InitGit } from '@/components/git/InitGit';
import { useGitlabRepo } from '@/components/gitlab/useGitlabRepo';
import { GithubIssues } from '@/components/issues/GithubIssues';
import { forgesOf, mayBeGitlab, missingGlab, olderForges, useProjectForges } from '@/git/forges';
import { carryRepoPatch, repoColors, selectionPatch, selectOnlyRepo, type RepoRef, type RepoSelection } from '@/git/repo-choice';
import { repoRow } from '@/git/repo-row';
import { mercurialProject, vcsOf } from '@/git/vcs';
import { gitlabOffered, type GitlabView } from '@/gitlab/model';
import type { Project } from '@/projects/model';
import { gitViewOn, gitViews, parseGitView, type GitView } from '@/projects/tabs';
import { useProjectUi } from '@/projects/ui-store';
import { ON_COMPUTER } from '@/shell/words';
import { useCapability } from '@/store/connection';
import { colors, spacing } from '@/theme';
import { groupKey } from '@/worktrees/model';
import { useProjectWorktrees } from '@/worktrees/queries';
import { GitViewBar, NoForge } from '../GitViewBar';
import { RepoChips } from '../RepoChips';
import { useGitRepos } from '../useGitRepos';
import { ActionsTab } from './ActionsTab';
import { GitlabTab } from './GitlabTab';
import { PullRequestsTab } from './PullRequestsTab';
import { WorktreesTab } from './WorktreesTab';

const GITLAB_VIEWS: readonly GitlabView[] = ['mrs', 'issues', 'pipelines'];

/**
 * The Mercurial tab, as the desktop's: the Git tab's History and Worktrees, given the project with its id scoped to
 * Mercurial, so every call goes to Mercurial and what they remember (the repositories shown, the view, a commit
 * message) is Mercurial's own. The views of GitHub and GitLab are Git's only.
 */
export function HgTab({ project, active = true }: { project: Project; active?: boolean }) {
  const scoped = useMemo(() => mercurialProject(project), [project]);
  return <GitTab project={scoped} active={active} />;
}

/**
 * The services of a project's repositories. A computer from before get-project-forges does not tell them: there the
 * views of GitHub are always shown, and GitLab's when glab says the shown repository is on it. A repository whose
 * server only glab could name says so where the computer has none (`noGlab`).
 */
function useForges(project: Project, primary: string | null, active: boolean) {
  const { supported, data, reading, readAgain } = useProjectForges(project.id, active);
  const found = supported ? forgesOf(data, primary) : null;
  const isUnnamed = mayBeGitlab(found);
  const gitlab = useGitlabRepo(project, primary, active && (!supported || !!found?.gitlab || isUnnamed));
  const onGitlab = gitlabOffered(gitlab.status.data);
  const noGlab = isUnnamed ? missingGlab(gitlab.status.data) : null;
  const { refetch } = gitlab.status;
  /** Asks the computer's glab again, and its status where it had none: it may have been installed meanwhile. */
  const readServers = useCallback(async () => {
    await readAgain();
    if (noGlab !== null) await refetch();
  }, [readAgain, refetch, noGlab]);
  const of = useCallback((path: string | null) => (supported ? forgesOf(data, path) : olderForges(path, onGitlab && path === primary)), [supported, data, onGitlab, primary]);
  return { of, gitlab, reading, readServers, noGlab };
}

/**
 * The Git tab, as the desktop's: the project's repositories on top, under them the views the shown one has (History and
 * Worktrees, then GitHub's or GitLab's), and the view. A repository on the other service opens the view in the same place
 * there (GH Issues and GLab Issues). Each view is built when first shown and kept while the repository has it, so its
 * scroll and sheets survive switching; the project remembers which one was open and which repositories were shown.
 */
export function GitTab({ project, active = true }: { project: Project; active?: boolean }) {
  const pid = project.id;
  const hg = vcsOf(pid) === 'hg';
  const [saved] = useProjectUi(pid, (ui) => parseGitView(ui.gitView, ui.gitlabView) ?? 'history');
  const { repositories, selection, ui, patchUi, loading } = useGitRepos(project);
  const canIssues = useCapability('get-issues');
  const canWorktrees = useCapability('get-project-worktrees');
  const groups = useProjectWorktrees(saved === 'worktrees' && canWorktrees ? pid : undefined).data?.repositories;

  const { primary } = selection;
  const forges = useForges(project, primary, active && !hg);
  // A Mercurial repository is on neither service: nothing is asked, and nothing said of it.
  const on = hg ? { path: primary ?? '', github: false, gitlab: false, otherHosts: [] } : forges.of(primary);
  const view = gitViewOn(saved, on, canIssues);
  const row = repoRow({ view, repositories, groups, ui, onGithub: (path) => forges.of(path)?.github !== false });
  const tints = useMemo(() => repoColors(project, (groups ?? []).map(groupKey)), [project, groups]);

  const views = gitViews(on, view, canIssues);
  const [visited, setVisited] = useState<GitView[]>([view]);
  if (!visited.includes(view)) setVisited([...visited, view]);

  const { toggled } = row;
  // A view of one repository keeps the ones the others show together, when it is among them.
  const showOnly = (path: string) => patchUi({ ...(toggled ? selectionPatch(selectOnlyRepo(path)) : carryRepoPatch(ui, path)), gitView: gitViewOn(view, forges.of(path), canIssues) });
  const shows = (key: GitView) => active && key === view;

  const viewBar = <GitViewBar views={views} active={view} onChange={(next) => patchUi({ gitView: next })} bare={ON_COMPUTER} />;
  // A computer has the views and the commands of the history in one row, which the history draws.
  const barInHistory = ON_COMPUTER && view === 'history' && !!selection.primary && !(hg && loading);

  const body = (key: GitView): ReactNode => {
    switch (key) {
      case 'history':
        return hg && loading ? <ActivityIndicator style={styles.loading} color={colors.accent} /> : <HistoryView project={project} repositories={repositories} selection={selection} colorOf={tints} lead={barInHistory ? viewBar : null} active={shows(key)} />;
      case 'worktrees':
        return <WorktreesTab project={project} active={shows(key)} />;
      case 'pulls':
        return <PullRequestsTab project={project} repositories={repositories} shownPaths={row.selection.paths} active={shows(key)} />;
      case 'issues':
        return primary ? <GithubIssues key={primary} projectId={pid} folder={primary} active={shows(key)} /> : null;
      // Its workflow, filter and page are of one repository.
      case 'actions':
        return <ActionsTab key={primary} project={project} repositories={repositories} active={shows(key)} />;
      default: {
        const gitlabView = GITLAB_VIEWS.find((name) => key === `gitlab-${name}`) ?? 'mrs';
        return <GitlabTab projectId={pid} view={gitlabView} repo={forges.gitlab} active={shows(key)} />;
      }
    }
  };

  return (
    <View style={styles.screen}>
      <RepoChips
        repos={row.repos}
        selected={row.selection.primary}
        onSelect={showOnly}
        checked={row.selection.paths}
        onToggle={toggled ? (path) => patchUi(selectionPatch(toggled(path))) : undefined}
        checkable={view === 'pulls' ? (path) => forges.of(path)?.github !== false : undefined}
        repoColors={tints}
        segments={ON_COMPUTER}
      />
      {hg ? null : <InitGit projectId={pid} />}
      {barInHistory ? null : <View style={ON_COMPUTER && styles.barRow}>{viewBar}</View>}
      {!hg && on?.path && !on.github && !on.gitlab ? (
        <NoForge
          hosts={on.otherHosts}
          why={forges.noGlab}
          reading={forges.reading}
          onRead={() => {
            forges.readServers().catch(() => {});
          }}
        />
      ) : null}
      <View style={styles.body}>
        {views
          .filter(({ key }) => key === view || visited.includes(key))
          .map(({ key }) => (
            <View key={key} style={[styles.body, key !== view && styles.hidden]}>
              {body(key)}
            </View>
          ))}
      </View>
    </View>
  );
}

/**
 * The Git Graph of the selected repositories, merged, with its actions. Its Uncommitted Changes row opens the changes of
 * that repository, to stage and commit.
 */
function HistoryView({ project, repositories, selection, colorOf, lead, active }: { project: Project; repositories: RepoRef[]; selection: RepoSelection; colorOf: Record<string, string>; lead: ReactNode; active: boolean }) {
  if (!selection.primary) {
    const none = vcsOf(project.id) === 'hg' ? 'No Mercurial repository in this project.' : 'No folder of this project is attached yet.';
    return (
      <View style={styles.empty}>
        <Text style={styles.text}>{none}</Text>
      </View>
    );
  }
  return (
    // Its own state (open row, selection, pages) belongs to the repositories it shows.
    <GitGraphView key={selection.paths.join('\n')} projectId={project.id} folders={selection.paths} primary={selection.primary} repoColors={colorOf} repos={repositories} embedded lead={lead} active={active} />
  );
}

const styles = StyleSheet.create({
  loading: { marginVertical: spacing.lg },
  barRow: { paddingHorizontal: spacing.lg, paddingVertical: spacing.sm, borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: colors.border },
  screen: { flex: 1 },
  body: { flex: 1 },
  hidden: { display: 'none' },
  text: { color: colors.textFaint, fontSize: 13, paddingVertical: spacing.sm },
  empty: { flex: 1, paddingHorizontal: spacing.lg, paddingVertical: spacing.md },
});
