// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// "Comments (3)" in the heading of the Changes: how many the repository has, and the way to their list. And what was done
// to one in the diff, told to who does not see it.
import { useEffect, useState, useSyncExternalStore } from 'react';
import type { ReactElement } from 'react';
import { openInBody } from '../dialogs/open-in-body';
import { CommentsDialog } from './CommentsDialog';
import { commentsStore, forgetGoneProjects } from './comments-store';
import type { DiffSource } from './diff-source';

interface Props {
  projectId: string;
  repo: string;
  source: () => DiffSource;
}

const ID = 'git-comments-open';

/** The button goes with the last comment, and is another when the page is drawn again: the focus then stays beside where it was. */
function openComments(button: HTMLElement, props: Omit<Parameters<typeof CommentsDialog>[0], 'onClose'>): void {
  const page = button.ownerDocument;
  openInBody(
    (close) => (
      <CommentsDialog
        {...props}
        onClose={() => {
          close();
          if (!button.isConnected) (page.getElementById(ID) ?? page.querySelector<HTMLElement>('.git-heading-right button'))?.focus();
        }}
      />
    ),
    { holdsFocus: true },
  );
}

/** Always there, as the button is not: a screen reader tells only what changes in a region it knows. */
export function CommentsTold({ projectId, repo }: Readonly<Pick<Props, 'projectId' | 'repo'>>): ReactElement {
  const store = commentsStore(projectId);
  const read = (): string => store.told(repo);
  const told = useSyncExternalStore(store.subscribe, read, read);
  // What was told before this region was there, as when the page is drawn again, is no news.
  const [old, setOld] = useState(told);
  if (old && told !== old) setOld('');
  return (
    <span className="git-comments-told" role="status">
      {told === old ? '' : told}
    </span>
  );
}

export function CommentsButton({ projectId, repo, source }: Readonly<Props>): ReactElement | null {
  const store = commentsStore(projectId);
  const count = useSyncExternalStore(store.subscribe, store.list, store.list).filter((one) => one.repo === repo).length;
  useEffect(() => void forgetGoneProjects(projectId, async () => (await window.api.getProjectTree(false))?.projects ?? null), [projectId]);
  if (!count) return null;
  return (
    <button type="button" id={ID} className="ws-ghost ws-ghost--sm git-comments-open" onClick={(event) => openComments(event.currentTarget, { projectId, repo, source: source() })}>
      Comments ({count})
    </button>
  );
}
