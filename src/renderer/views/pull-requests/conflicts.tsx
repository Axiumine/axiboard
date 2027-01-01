// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The conflicts of an open pull request (GitLab: merge request) that has some: see them, resolve them by hand, or start a
// session that resolves them. Nothing is read before a button asks for it; what was read and chosen is kept while the
// head commit stays the same, so a page painted again shows it as it was left. With a new head commit the panel stays
// open and reads the conflicts anew.
import { useEffect, useSyncExternalStore } from 'react';
import type { MouseEvent, ReactElement } from 'react';
import type { ConflictsAnswer, ConflictsAsk, FileChoice, ResolveAnswer, ResolveAsk } from '../../../common/pull-conflicts';
import { reasonOf } from '../../../common/unknown-values';
import { READING_WORDS } from '../../../../shared/src/pull-conflicts-model';
import type { Hand } from './conflict-choices';
import { ConflictCommit } from './conflict-commit';
import { ConflictFiles } from './conflict-files';
import { changed, emptyKept, type Kept } from './conflict-model';

type Props = Readonly<{
  projectId: string;
  folder: string;
  ask: ConflictsAsk;
  head: string | null | undefined;
  /** The branch of the request. */
  branch: string;
  /** Starts a session that resolves the conflicts of `files` (none when they were not read), from the button pressed. */
  start: (files: string[], anchor: Element) => void;
}>;

const entries = new Map<string, Kept>();
const NO_ANSWER = { error: 'No answer from Axiboard.' };

async function read(projectId: string, folder: string, ask: ConflictsAsk): Promise<ConflictsAnswer> {
  try {
    return (await window.api.getPullConflicts(projectId, folder, ask)) || NO_ANSWER;
  } catch (err) {
    return { error: reasonOf(err) };
  }
}

async function send(projectId: string, folder: string, ask: ResolveAsk): Promise<ResolveAnswer> {
  try {
    return (await window.api.resolvePullConflicts(projectId, folder, ask)) || NO_ANSWER;
  } catch (err) {
    return { error: reasonOf(err) };
  }
}

/** The entry of this request: a new one for a new head commit, open or closed as the one before was. */
function entryOf(request: string, head: string | null | undefined): Kept {
  const last = entries.get(request);
  if (last && last.head === head) return last;
  const kept = { ...emptyKept(head), open: last?.open ?? false, hand: last?.hand ?? false };
  entries.set(request, kept);
  return kept;
}

/** The entry of this request, drawn at each of its changes, and read when it is open and has nothing yet. */
function useKept({ projectId, folder, ask, head }: Props): Kept {
  const { forge, remote, number, base } = ask;
  const kept = entryOf([projectId, folder, forge, remote, number, base].join('\n'), head);
  const version = useSyncExternalStore(
    (paint) => {
      kept.pages.add(paint);
      return () => {
        kept.pages.delete(paint);
      };
    },
    () => kept.version,
  );
  useEffect(() => {
    if (!kept.open || kept.found || kept.reading) return;
    kept.reading = true;
    void read(projectId, folder, { forge, remote, number, base }).then((found) => {
      kept.found = found;
      kept.reading = false;
      changed(kept);
    });
  }, [kept, version, projectId, folder, forge, remote, number, base]);
  return kept;
}

function push({ projectId, folder, ask }: Props, kept: Kept, files: FileChoice[]): void {
  const found = kept.found;
  if (!found || 'error' in found) return;
  kept.confirming = false;
  kept.pushing = true;
  changed(kept);
  void send(projectId, folder, { ...ask, commits: found.commits, files }).then((sent) => {
    kept.pushing = false;
    kept.sent = sent;
    changed(kept);
  });
}

function again(kept: Kept): void {
  kept.found = null;
  kept.sent = null;
  kept.confirming = false;
  kept.drafts.clear();
  changed(kept);
}

function handOf(kept: Kept): Hand {
  return {
    drafts: kept.drafts,
    choose: (key, choice) => {
      kept.drafts.set(key, choice);
      changed(kept);
    },
  };
}

function Body({ props, kept }: Readonly<{ props: Props; kept: Kept }>): ReactElement {
  const { found, hand } = kept;
  const { base } = props.ask;
  if (!found) return <div className="pr-muted">{READING_WORDS}</div>;
  return (
    <>
      {'error' in found ? <div className="pr-muted is-error">{found.error}</div> : <ConflictFiles found={found} base={base} hand={hand ? handOf(kept) : null} />}
      {hand && !('error' in found) ? <ConflictCommit found={found} base={base} branch={props.branch} kept={kept} push={(files) => push(props, kept, files)} /> : null}
      <div>
        <button type="button" className="pr-link-btn" data-act="conflicts-again" onClick={() => again(kept)}>
          Read again
        </button>
      </div>
    </>
  );
}

function open(kept: Kept, on: boolean, hand: boolean): void {
  kept.open = on;
  kept.hand = hand;
  changed(kept);
}

function Buttons({ props, kept }: Readonly<{ props: Props; kept: Kept }>): ReactElement {
  const agent = (event: MouseEvent<HTMLElement>): void => {
    event.stopPropagation();
    const files = kept.found && 'files' in kept.found ? kept.found.files.map((file) => file.path) : [];
    props.start(files, event.currentTarget);
  };
  return (
    <div className="pr-status-update">
      <button type="button" className="ws-btn ws-btn--sm" data-act="conflicts" aria-expanded={kept.open} onClick={() => open(kept, !kept.open, false)}>
        {kept.open ? 'Hide conflicts' : 'Show conflicts'}
      </button>
      <button type="button" className="ws-btn ws-btn--sm" data-act="conflicts-hand" aria-pressed={kept.open && kept.hand} onClick={() => open(kept, true, true)}>
        Resolve by hand
      </button>
      <button type="button" className="ws-btn ws-btn--sm" data-act="conflicts-agent" onClick={agent}>
        Resolve with an agent
      </button>
    </div>
  );
}

export function PullConflicts(props: Props): ReactElement {
  const kept = useKept(props);
  return (
    <div className="pr-status pr-conflicts">
      <Buttons props={props} kept={kept} />
      {kept.open ? <Body props={props} kept={kept} /> : null}
    </div>
  );
}
