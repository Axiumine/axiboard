// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The list of a repository's issues: the open and the closed tabs, the forge's own search ("/") and filter menus ("f"), a
// page at a time, and on a row the sessions that worked on it and "Start a session".
import { ISSUE_STATES, type RepoRef } from '@axiboard/shared/issues-model';
import { useState, type ReactNode } from 'react';
import { attempt } from '../../ui/attempt';
import { useCopy } from '../../ui/clipboard';
import { useKeys, useShell } from '../../ui/hooks';
import { List, Message, plainText, State, Tabs, type ListRow } from '../../ui/kit';
import { menu } from './dialogs';
import type { IssueListing, IssueService, ListedIssue, ListFilter } from './issue-service';
import { useLinked, type LinkedSessions } from './linked';
import { appended, useGrown, type GrownList, type Paging } from './more';
import { useReread } from './pages';
import { useRemotes, type Repo } from './repo';
import { useRepoDialogs } from './repo-name';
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

/** The list of a filter, a page at a time, following each one's cursor. */
function pagingOf(filter: ListFilter, ref: RepoRef): Paging<IssueListing> {
  return {
    first: (link) => filter.list(link, ref, null),
    after: (link, { next, items }) => (next === null ? null : filter.list(link, ref, next).then((more) => ({ ...more, items: appended(items, more.items, (issue) => issue.number) }))),
  };
}

interface Listing {
  readonly filter: ListFilter;
  readonly read: GrownList<IssueListing>;
  /** Puts another filter in place, from its first page; nothing for null. */
  readonly apply: (next: ListFilter | null) => void;
}

function useIssueList(service: IssueService, repo: Repo): Listing {
  const [filter, setFilter] = useState(service.filter);
  const read = useGrown(`issues ${service.name} ${repo.ref.folder} ${repo.ref.remote ?? ''} ${filter.key}`, pagingOf(filter, repo.ref), ['chosen-remote-changed']);
  useRemotes(repo, read.data);
  const apply = (next: ListFilter | null): void => {
    if (next) setFilter(next);
  };
  return { filter, read, apply };
}

interface Keys {
  readonly repo: Repo;
  readonly focused: boolean;
  readonly listing: Listing;
  readonly onNew: () => void;
}

function useListKeys({ repo, focused, listing, onNew }: Keys): void {
  const { link, dialogs } = useShell();
  const { filter, read, apply } = listing;
  const search = async (): Promise<void> => apply(await filter.search(dialogs));
  const choose = async (): Promise<void> => {
    await attempt(dialogs, async () => apply(await filter.choose(link, repo.ref, dialogs)));
  };
  useKeys(focused, [
    { key: '/', label: 'search', run: () => void search() },
    { key: 'f', label: 'filter', run: () => void choose() },
    { key: 'n', label: 'new', run: onNew },
    { key: 'r', label: 'read again', run: read.reload },
    ...(read.data && read.data.next !== null ? [{ key: 'm', label: 'load more', run: read.more }] : []),
  ]);
}

/** What is done with the row the cursor is on. */
function useRowActions({ projectId, folder }: RepoRef, linked: LinkedSessions) {
  const { link, navigation } = useShell();
  const dialogs = useRepoDialogs()(folder);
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
  readonly repo: RepoRef;
  readonly focused: boolean;
  readonly onOpen: (number: number) => void;
}

function Rows({ items, repo, focused, onOpen }: RowsProps): ReactNode {
  const linked = useLinked(repo.projectId);
  const actions = useRowActions(repo, linked);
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
            <Rows items={data.items} repo={repo.ref} focused={focused} onOpen={onOpen} />
          </>
        )}
      </State>
    </>
  );
}
