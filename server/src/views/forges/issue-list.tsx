// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The list of a repository's issues: the open and the closed tabs, the forge's own search ("/") and filter menus ("f"), a
// page at a time, and on a row the sessions that worked on it and "Start a session".
import { ISSUE_STATES, type RepoRef } from '@axiboard/shared/issues-model';
import { useRef, useState, type ReactNode } from 'react';
import type { Link } from '../../link/link';
import { attempt } from '../../ui/attempt';
import { useCopy } from '../../ui/clipboard';
import { useKeys, useLoaded, useShell, type Loaded } from '../../ui/hooks';
import { List, Message, plainText, State, Tabs, type ListRow } from '../../ui/kit';
import { menu } from './dialogs';
import type { IssueListing, IssueService, ListedIssue, ListFilter } from './issue-service';
import { useLinked, type LinkedSessions } from './linked';
import { useReread } from './pages';
import { useRemotes, type Repo } from './repo';
import { startOn } from './start-session';
import { joined, plural, when } from './text';

const rowOf = (issue: ListedIssue, sessions: string): ListRow => ({
  mark: issue.open ? '●' : '✓',
  tone: issue.open ? 'ok' : 'accent',
  title: `#${issue.number} ${plainText(issue.title)}`,
  labels: issue.labels,
  detail: plainText(
    joined(issue.open ? 'open' : 'closed', issue.confidential && 'confidential', issue.author, when(issue.at), issue.milestone && `milestone ${issue.milestone}`, issue.comments > 0 && plural(issue.comments, 'comment'), issue.assignees.length > 0 && `assigned to ${issue.assignees.join(', ')}`, sessions),
  ),
});

/** `pages` pages of the list, following each one's cursor. */
async function readList(filter: ListFilter, { link, ref }: { link: Link; ref: RepoRef }, pages: number): Promise<IssueListing> {
  let listing = await filter.list(link, ref, null);
  for (let page = 1; page < pages && listing.next !== null; page += 1) {
    const more = await filter.list(link, ref, listing.next);
    listing = { ...more, items: [...listing.items, ...more.items] };
  }
  return listing;
}

interface Listing {
  readonly filter: ListFilter;
  readonly read: Loaded<IssueListing>;
  readonly more: () => void;
  /** Puts another filter in place, from its first page; nothing for null. */
  readonly apply: (next: ListFilter | null) => void;
}

function useIssueList(service: IssueService, repo: Repo): Listing {
  const [filter, setFilter] = useState(service.filter);
  const pages = useRef(1);
  const read = useLoaded(`issues ${service.name} ${repo.ref.folder} ${repo.ref.remote ?? ''} ${filter.key}`, (link) => readList(filter, { link, ref: repo.ref }, pages.current), ['chosen-remote-changed']);
  useRemotes(repo, read.data);
  const more = (): void => {
    pages.current += 1;
    read.reload();
  };
  const apply = (next: ListFilter | null): void => {
    if (!next) return;
    pages.current = 1;
    setFilter(next);
  };
  return { filter, read, more, apply };
}

interface Keys {
  readonly repo: Repo;
  readonly focused: boolean;
  readonly listing: Listing;
  readonly onNew: () => void;
}

function useListKeys({ repo, focused, listing, onNew }: Keys): void {
  const { link, dialogs } = useShell();
  const { filter, read, more, apply } = listing;
  const search = async (): Promise<void> => apply(await filter.search(dialogs));
  const choose = async (): Promise<void> => {
    await attempt(dialogs, async () => apply(await filter.choose(link, repo.ref, dialogs)));
  };
  useKeys(focused, [
    { key: '/', label: 'search', run: () => void search() },
    { key: 'f', label: 'filter', run: () => void choose() },
    { key: 'n', label: 'new', run: onNew },
    { key: 'r', label: 'read again', run: read.reload },
    ...(read.data && read.data.next !== null ? [{ key: 'm', label: 'load more', run: more }] : []),
  ]);
}

/** What is done with the row the cursor is on. */
function useRowActions(projectId: string, linked: LinkedSessions) {
  const { link, dialogs, navigation } = useShell();
  const copy = useCopy();
  const start = (issue: ListedIssue): void => {
    if (issue.start) void startOn({ link, dialogs, navigation, projectId }, issue.start);
    else dialogs.notice('The forge did not say which repository this is.', 'error');
  };
  const sessions = (issue: ListedIssue): void => void linked.open(issue.start);
  const open = (issue: ListedIssue): void => {
    const badge = linked.badge(issue.start);
    void menu(dialogs, `Issue #${issue.number}`, [!!issue.start && { title: 'Start a session on this…', run: () => start(issue) }, !!badge && { title: 'Sessions that worked on this', detail: badge, run: () => sessions(issue) }, { title: 'Copy the address', run: () => copy(issue.url) }]);
  };
  return { start, sessions, open };
}

interface RowsProps {
  readonly items: readonly ListedIssue[];
  readonly projectId: string;
  readonly focused: boolean;
  readonly onOpen: (number: number) => void;
}

function Rows({ items, projectId, focused, onOpen }: RowsProps): ReactNode {
  const linked = useLinked(projectId);
  const actions = useRowActions(projectId, linked);
  const [selected, setSelected] = useState<number>();
  const under = items.find((issue) => issue.number === selected) ?? items[0];
  useKeys(
    focused,
    under
      ? [
          { key: '.', label: 'actions', run: () => actions.open(under) },
          { key: 's', label: 'start', run: () => actions.start(under) },
          { key: 'v', label: 'sessions', run: () => actions.sessions(under) },
        ]
      : [],
  );
  return <List items={items} keyOf={(issue) => String(issue.number)} row={(issue) => rowOf(issue, linked.badge(issue.start))} focused={focused} onSelect={(issue) => setSelected(issue.number)} onOpen={(issue) => onOpen(issue.number)} onMenu={actions.open} empty="No issues." />;
}

export interface IssueListProps {
  readonly service: IssueService;
  readonly repo: Repo;
  readonly focused: boolean;
  readonly onTop: boolean;
  readonly onOpen: (number: number) => void;
  readonly onNew: () => void;
}

export function IssueList({ service, repo, focused, onTop, onOpen, onNew }: IssueListProps): ReactNode {
  const listing = useIssueList(service, repo);
  const { filter, read, apply } = listing;
  useReread(onTop, read.reload);
  useListKeys({ repo, focused, listing, onNew });
  const tab = (id: string): void => apply(filter.withState(ISSUE_STATES.find((one) => one.key === id)?.key ?? 'opened'));
  return (
    <>
      <Tabs tabs={ISSUE_STATES.map(({ key, label }) => ({ id: key, title: label }))} active={filter.state} onChange={tab} focused={focused} />
      {filter.shown ? <Message text={plainText(`${filter.shown} · f changes or clears it`)} /> : null}
      <State of={read}>
        {(data) => (
          <>
            {data.counts ? <Message text={data.counts} /> : null}
            <Rows items={data.items} projectId={repo.ref.projectId} focused={focused} onOpen={onOpen} />
          </>
        )}
      </State>
    </>
  );
}
