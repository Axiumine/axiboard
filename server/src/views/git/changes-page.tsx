// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The Changes of a project: what is not committed, or, asked for, all that the checked-out branch of one of its
// repositories has more than its main branch (git alone), to read and to comment.
import { useEffect, type ReactNode } from 'react';
import type { ViewProps } from '../../ui/contract';
import { useShell } from '../../ui/hooks';
import { Message, State } from '../../ui/state';
import { projectOf } from '../../ui/target';
import { BranchPane } from './branch-pane';
import { repoName } from './changes-rows';
import { ChangesView } from './changes-view';
import { useRepositories } from './repos';
import { leaveBranch, useBranchOf } from './scope';
import { useVcs } from './vcs';

function BranchSide({ target, focused, folder }: ViewProps & { readonly folder: string }): ReactNode {
  const projectId = projectOf(target);
  const { navigation } = useShell();
  const versions = useVcs(projectId);
  const { info, repos } = useRepositories(versions, target.folder);
  const repo = repos.find((one) => one.path === folder && one.git);
  const comments = (): void => navigation.open('git.comments', { projectId, folder, focusOn: { from: target.folder ?? '' } });
  const name = repo && repos.filter((one) => one.git).length > 1 ? repoName(repo) : undefined;
  // Which system the project's views are on is still read.
  if (!versions.ready) return <Message text="Loading…" />;
  return (
    <State of={info}>
      {() =>
        // A repository that is gone, or one of the other system, has no branch to show.
        repo && versions.vcs === 'git' ? <BranchPane projectId={projectId} repo={repo} name={name} focused={focused} onUncommitted={() => leaveBranch(projectId)} onComments={comments} /> : <ChangesView target={target} focused={focused} />
      }
    </State>
  );
}

/** The orders that were heard already: coming back to one leaves the branch shown. */
const heard = new WeakSet<object>();

/** What asks the Changes for a file or an action, as the palette does, is of what is not committed. */
function useUncommittedOrder({ target }: ViewProps): void {
  const projectId = projectOf(target);
  const { focusOn } = target;
  useEffect(() => {
    if (!focusOn || heard.has(focusOn)) return;
    heard.add(focusOn);
    leaveBranch(projectId);
  }, [projectId, focusOn]);
}

export function ChangesPage(props: ViewProps): ReactNode {
  useUncommittedOrder(props);
  const folder = useBranchOf(projectOf(props.target));
  return folder === undefined ? <ChangesView {...props} /> : <BranchSide {...props} folder={folder} />;
}
