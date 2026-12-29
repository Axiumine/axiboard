// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The issues of a repository, on GitHub or on GitLab: the list by state, a page at a time, and an issue's page with its
// timeline and what the account may do.
import { useRef, useState, type ReactNode } from 'react';
import { ISSUE_STATES, type IssueEntry, type IssueLine, type IssueState, type RepoRef } from '@axiboard/shared/issues-model';
import type { ViewTarget } from '../../ui/contract';
import { useCopy } from '../../ui/clipboard';
import { useKeys, useLoaded, useShell } from '../../ui/hooks';
import { List, Message, State, Tabs, type ListRow } from '../../ui/kit';
import { Conversation, type Entry } from './conversation';
import { menu } from './dialogs';
import { useChange, usePages } from './hooks';
import { PageStack, useReread } from './pages';
import { changeIssueState, changeSide, commentOn, newIssue, retitle, type IssueContext } from './issue-edits';
import type { Cursor, IssueListing, IssueRead, IssueService } from './issue-service';
import { Pinned, type Repo, RepoGate, useRemotes } from './repo';
import { joined, oneLine, plural, when } from './text';

const rowOf = (issue: IssueLine): ListRow => ({
  mark: issue.open ? '●' : '✓',
  tone: issue.open ? 'ok' : 'accent',
  title: `#${issue.number} ${issue.title}`,
  detail: joined(issue.open ? 'open' : 'closed', issue.confidential && 'confidential', issue.author, when(issue.at), issue.comments > 0 && plural(issue.comments, 'comment'), ...issue.labels.map((label) => label.name)),
});

function useContext_(service: IssueService, ref: RepoRef, after: () => void): IssueContext {
  const { link, dialogs } = useShell();
  return { link, dialogs, change: useChange(after), ref, service };
}

/** `pages` pages of the list, following each one's cursor. */
async function readList(read: (after: Cursor) => Promise<IssueListing>, pages: number): Promise<IssueListing> {
  let listing = await read(null);
  for (let page = 1; page < pages && listing.next !== null; page += 1) {
    const more = await read(listing.next);
    listing = { ...more, items: [...listing.items, ...more.items] };
  }
  return listing;
}

interface ListPageProps {
  readonly service: IssueService;
  readonly repo: Repo;
  readonly focused: boolean;
  readonly onOpen: (number: number) => void;
}

function useIssueList(service: IssueService, repo: Repo, state: IssueState) {
  const pages = useRef(1);
  const listing = useLoaded(`issues ${service.name} ${repo.ref.folder} ${repo.ref.remote ?? ''} ${state}`, (link) => readList((after) => service.list(link, repo.ref, state, after), pages.current), ['chosen-remote-changed']);
  const more = (): void => {
    pages.current += 1;
    listing.reload();
  };
  useRemotes(repo, listing.data);
  return { ...listing, more };
}

function ListPage({ service, repo, focused, onTop, onOpen }: ListPageProps & { onTop: boolean }): ReactNode {
  const [state, setState] = useState<IssueState>('opened');
  const listing = useIssueList(service, repo, state);
  useReread(onTop, listing.reload);
  const context = useContext_(service, repo.ref, listing.reload);
  useKeys(focused, [{ key: 'n', label: 'new', run: () => void newIssue(context) }, { key: 'r', label: 'read again', run: listing.reload }, ...(listing.data && listing.data.next !== null ? [{ key: 'm', label: 'load more', run: listing.more }] : [])]);
  return (
    <>
      <Tabs tabs={ISSUE_STATES.map(({ key, label }) => ({ id: key, title: label }))} active={state} onChange={(id) => setState(ISSUE_STATES.find((one) => one.key === id)?.key ?? 'opened')} focused={focused} />
      <State of={listing}>
        {(data) => (
          <>
            {data.counts ? <Message text={data.counts} /> : null}
            <List items={data.items} keyOf={(issue) => String(issue.number)} row={rowOf} focused={focused} onOpen={(issue) => onOpen(issue.number)} filterable empty="No issues." />
          </>
        )}
      </State>
    </>
  );
}

function entryOf(entry: IssueEntry): Entry {
  if (entry.kind === 'event') return { key: entry.key, row: { title: entry.text, detail: when(entry.at), tone: 'muted' }, body: entry.text };
  const facts = `${when(entry.at)}${entry.marks}`;
  const body = [`**${entry.byline}** ${facts}`, entry.body || '*No description provided.*', entry.reactions].filter(Boolean).join('\n\n');
  return { key: entry.key, row: { title: entry.byline, detail: joined(facts, oneLine(entry.body)) }, body };
}

/** The description first, as the timeline does not carry it. */
function entriesOf({ page, entries }: IssueRead): Entry[] {
  const description = { key: 'description', row: { title: 'Description', detail: oneLine(page.body) }, body: page.body || '*No description provided.*' };
  return [description, ...entries.map(entryOf)];
}

function issueMenu(context: IssueContext, issue: IssueRead, copy: (text: string) => boolean): Promise<void> {
  return menu(context.dialogs, `Issue #${issue.page.number}`, [
    !!issue.comment && { title: 'Comment', run: () => commentOn(context, issue) },
    !!issue.title && { title: 'Edit title', run: () => retitle(context, issue) },
    ...issue.sides.map((side) => ({ title: `${side.name}…`, run: () => changeSide(context, side) })),
    ...issue.states.map((change) => ({ title: `${change.title}: ${change.confirm}`, run: () => changeIssueState(context, change) })),
    { title: 'Copy the address', run: () => copy(issue.page.url) },
  ]);
}

function Shown({ issue, context, focused, more }: Readonly<{ issue: IssueRead; context: IssueContext; focused: boolean; more: () => void }>): ReactNode {
  const copy = useCopy();
  const { page } = issue;
  const open = (): void => void issueMenu(context, issue, copy);
  useKeys(focused, [{ key: '.', label: 'actions', run: open }, { key: 'c', label: 'comment', run: () => void commentOn(context, issue) }, ...(issue.hasMore ? [{ key: 'm', label: 'load more', run: more }] : [])]);
  const facts = [joined(...page.labels.map((label) => label.name)), ...page.facts].filter(Boolean);
  return (
    <>
      <Message text={`#${page.number} ${page.title}`} tone="text" />
      <Message text={joined(page.open ? 'Open' : 'Closed', page.confidential && 'confidential', `${page.byline} opened ${when(page.createdAt)}${page.marks}`)} />
      <Conversation entries={entriesOf(issue)} focused={focused} facts={facts} onOpen={open} />
    </>
  );
}

function IssuePageView({ service, repo, number, focused }: Readonly<{ service: IssueService; repo: RepoRef; number: number; focused: boolean }>): ReactNode {
  const pages = useRef(1);
  const issue = useLoaded(`issue ${service.name} ${repo.folder} ${number}`, (link) => service.read(link, repo, number, pages.current));
  const context = useContext_(service, repo, issue.reload);
  const more = (): void => {
    pages.current += 1;
    issue.reload();
  };
  useKeys(focused, [{ key: 'r', label: 'read again', run: issue.reload }]);
  return <State of={issue}>{(data) => <Shown issue={data} context={context} focused={focused} more={more} />}</State>;
}

type Page = { readonly name: 'list' } | { readonly name: 'issue'; readonly number: number };

function Issues({ service, repo, focused, target }: Readonly<{ service: IssueService; repo: Repo; focused: boolean; target: ViewTarget }>): ReactNode {
  const first = Number(target.focusOn?.['number'] ?? 0);
  const pages = usePages<Page>(() => (first ? [{ name: 'list' }, { name: 'issue', number: first }] : [{ name: 'list' }]), focused);
  return (
    <PageStack pages={pages} focused={focused}>
      {(page, live, onTop) => (page.name === 'issue' ? <Pinned of={repo.pinned}>{(at) => <IssuePageView service={service} repo={at} number={page.number} focused={live} />}</Pinned> : <ListPage service={service} repo={repo} focused={live} onTop={onTop} onOpen={(number) => pages.open({ name: 'issue', number })} />)}
    </PageStack>
  );
}

export function IssuesView({ service, target, focused }: Readonly<{ service: IssueService; target: ViewTarget; focused: boolean }>): ReactNode {
  return (
    <RepoGate target={target} focused={focused} service={service.name === 'GitHub' ? 'github' : 'gitlab'}>
      {(repo) => <Issues service={service} repo={repo} focused={focused} target={target} />}
    </RepoGate>
  );
}
