// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The end of a resolution by hand: commit the merge and push it to the request's branch, asked again before it is done,
// and what came of it.
import type { ReactElement } from 'react';
import type { Conflicts, FileChoice } from '../../../common/pull-conflicts';
import { changed, choicesOf, type Kept } from './conflict-model';

type Props = Readonly<{ found: Conflicts; base: string; branch: string; kept: Kept; push: (files: FileChoice[]) => void }>;

function confirming(kept: Kept, on: boolean): void {
  kept.confirming = on;
  changed(kept);
}

function Ask({ base, branch, kept, files, push }: Readonly<{ base: string; branch: string; kept: Kept; files: FileChoice[]; push: Props['push'] }>): ReactElement {
  return (
    <div className="pr-status-update">
      <span>{`Merge ${base} into ${branch} with these choices and push the commit to ${branch}. Commit hooks do not run.`}</span>
      <button type="button" className="ws-btn ws-btn--sm ws-btn--primary" data-act="conflicts-push" onClick={() => push(files)}>
        Commit and push
      </button>
      <button type="button" className="ws-btn ws-btn--sm" data-act="conflicts-cancel" onClick={() => confirming(kept, false)}>
        Cancel
      </button>
    </div>
  );
}

/** What is said in place of the button (nothing, when ''), or null when there is something to commit. */
function standing({ files, more }: Conflicts, { sent, pushing }: Kept): string | null {
  if (sent && 'ok' in sent) return `Pushed ${sent.commit.slice(0, 7)} to ${sent.branch}. Refresh to see the new state of the request.`;
  if (!files.length) return '';
  if (more || files.some((file) => !file.resolve)) return 'Not every conflict can be resolved here: use an agent.';
  return pushing ? 'Committing and pushing…' : null;
}

export function ConflictCommit({ found, base, branch, kept, push }: Props): ReactElement | null {
  const { files } = found;
  const { sent } = kept;
  const stands = standing(found, kept);
  if (stands !== null) return stands ? <div className="pr-muted">{stands}</div> : null;
  const chosen = choicesOf(files, kept.drafts);
  if (kept.confirming && chosen) return <Ask base={base} branch={branch} kept={kept} files={chosen} push={push} />;
  return (
    <div>
      {sent && 'error' in sent ? <div className="pr-muted is-error">{sent.error}</div> : null}
      <button type="button" className="ws-btn ws-btn--sm ws-btn--primary" data-act="conflicts-commit" disabled={!chosen} title={chosen ? undefined : 'Choose for every conflict first'} onClick={() => confirming(kept, true)}>
        Commit and push…
      </button>
    </div>
  );
}
