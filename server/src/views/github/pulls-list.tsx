// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The pull requests of one repository, or of several together: the states filter, People, the search, the list newest
// first with more of the closed and merged ones, and a prompt about those shown.
import type { RepoRef } from '@axiboard/shared/issues-model';
import { badges, DEFAULT_FILTER, emptyText, filterLabel, mergeRepoPullRequests, morePages, PAGE_SIZE, pageStates, prStatus, summaryTextMany, whenText, type PrFilterKey } from '@axiboard/shared/pulls-list-model';
import { PR_NARROWED_PAGE_SIZE, prByPeople, prNarrowedText, prPeopleLabel, prSearchWhereText, type Search, type SearchWhere } from '@axiboard/shared/pulls-search-model';
import type { PullRequest, PullRequestRepo } from '@axiboard/shared/remote/dto-review';
import { repoColorMap } from '@axiboard/shared/repo-colors';
import { useEffect, useState, type ReactNode } from 'react';
import { useKeys, useShell } from '../../ui/hooks';
import { List, Message, plainText, State, type ListRow, type Tone } from '../../ui/kit';
import { useRemotes, type Repo } from '../forges/repo';
import { useRepoDialogs } from '../forges/repo-name';
import { folderName, joined, when } from '../forges/text';
import { pullMenu, type PullContext } from './pull-actions';
import { usePullContext } from './pull-context';
import { choosePeople, chooseShown, promptMenu } from './pull-menus';
import { SearchLine, useSearch, useSearched, type Group, type Searching } from './pull-search';
import { useOpenLists, usePagedLists, type OpenList, type PagedList, type PagedLists } from './pulls-read';

const MARKS: Record<PrFilterKey, { mark: string; tone: Tone }> = { open: { mark: '●', tone: 'ok' }, draft: { mark: '○', tone: 'muted' }, closed: { mark: '✕', tone: 'danger' }, merged: { mark: '◆', tone: 'accent' } };

/** One pull request of the list, with the repository it is of. */
interface Row {
  readonly key: string;
  readonly folder: string;
  readonly ref: RepoRef;
  readonly repo: PullRequestRepo | undefined;
  readonly pr: PullRequest;
  /** Where a search found its words. */
  readonly where: SearchWhere | null;
}

interface Named {
  readonly name: string;
  readonly color: string | undefined;
}

/** `named` is there when several repositories show together. */
function rowOf({ pr, where }: Row, named: Named | null): ListRow {
  const found = where ? prSearchWhereText(where) : '';
  const detail = joined(
    pr.author,
    plainText(`${pr.head} → ${pr.base}`),
    whenText(pr, (iso) => when(iso)),
    found && `found in ${found}`,
  );
  const title = `#${pr.number} ${plainText(pr.title)}`;
  const repository = named ? { title: `${named.name} ${title}`, swatch: named.color } : { title };
  // What it waits for is read whole at any width: the branches give way to it.
  return { ...MARKS[prStatus(pr)], ...repository, detail, state: joined(...badges(pr).map((badge) => badge.text)) };
}

export interface PullListProps {
  /** Counts up each time the list is to be read again from outside it. */
  readonly changed?: number;
  readonly repo: Repo;
  readonly focused: boolean;
  readonly onOpen: (pr: PullRequest, ref: RepoRef, search: Search) => void;
  /** A new pull request, with what is known of the first repository shown. */
  readonly onNew: (context: PullContext) => void;
}

interface ListedProps extends PullListProps {
  readonly refs: readonly RepoRef[];
  readonly lists: readonly OpenList[];
  readonly reload: () => void;
}

/** What GitHub says of each repository: its name, and what this account may do there. */
const reposOf = (lists: readonly OpenList[]): ReadonlyMap<string, PullRequestRepo | undefined> => new Map(lists.map(({ folder, listing }) => [folder, listing?.repo]));

/** The open ones of every repository and the pages read so far, as one list. */
function mergedOf(props: ListedProps, pages: readonly PagedList[], filter: readonly PrFilterKey[]) {
  const byFolder = new Map(pages.map((page) => [page.folder, page]));
  const repos = props.lists.map(({ folder, listing }) => ({ key: folder, open: listing?.items ?? [], pages: byFolder.get(folder)?.items ?? [], hasMore: byFolder.get(folder)?.hasMore ?? false }));
  const merged = mergeRepoPullRequests(repos, filter);
  const known = reposOf(props.lists);
  const rows: Row[] = merged.items.map(({ key, pr }) => ({ key: `${key} ${pr.number}`, folder: key, ref: props.repo.refOf(key), repo: known.get(key), pr, where: null }));
  return { rows, hasMore: repos.some((one) => one.hasMore), next: (size: number) => morePages(repos, merged, size) };
}

const errorLine = (folder: string, error: string, many: boolean): string => plainText(many ? `Error: ${folderName(folder)}: ${error}` : `Error: ${error}`);

/** A repository with its remote named, as its list was read from it: what is done to a row goes there. */
function pinnedOf({ repo, lists }: ListedProps, folder: string): RepoRef {
  if (folder === repo.ref.folder) return repo.pinned;
  const ref = repo.refOf(folder);
  const remote = ref.remote ?? new Map(lists.map((list) => [list.folder, list.listing?.remote])).get(folder);
  return remote ? { ...ref, remote } : ref;
}

/** The remotes a repository's answer named, for `o`. */
function Offer({ repo, list }: Readonly<{ repo: Repo; list: OpenList }>): ReactNode {
  useRemotes(repo, list.listing ?? undefined, list.folder);
  return null;
}

/** What could not be read, and who is shown. */
function Notes({ lists, pages, many }: Readonly<{ lists: readonly OpenList[]; pages: PagedLists; many: boolean }>): ReactNode {
  const failed = [...lists, ...(pages.data ?? [])].flatMap(({ folder, error }) => (error ? [errorLine(folder, error, many)] : []));
  return (
    <>
      {failed.map((line, at) => (
        <Message key={`${at} ${line}`} text={line} tone="danger" />
      ))}
    </>
  );
}

/** What the list is narrowed and searched by. */
function useNarrowing() {
  const { dialogs } = useShell();
  const [filter, setFilter] = useState<readonly PrFilterKey[]>(DEFAULT_FILTER);
  const [people, setPeople] = useState<readonly string[]>([]);
  const searching = useSearch();
  const chooseFilter = async (): Promise<void> => {
    const chosen = await chooseShown(dialogs, filter);
    if (chosen) setFilter(chosen);
  };
  const choosePerson = async (prs: PullRequest[]): Promise<void> => {
    const chosen = await choosePeople(dialogs, prs, people);
    if (chosen) setPeople(chosen);
  };
  const narrowed = people.length > 0 || searching.search.terms.length > 0;
  return { filter, people, searching, narrowed, chooseFilter, choosePerson };
}

type Narrowing = ReturnType<typeof useNarrowing>;

/** The pull requests that show, and what the search says of the reading. */
function useRows(props: ListedProps, { filter, people, searching, narrowed }: Narrowing) {
  const size = narrowed ? PR_NARROWED_PAGE_SIZE : PAGE_SIZE;
  const pages = usePagedLists(props.refs, pageStates(filter), size);
  const merged = mergedOf(props, pages.data ?? [], filter);
  const candidates = merged.rows.filter((row) => prByPeople(row.pr, [...people]));
  const groups: Group[] = props.refs.map((ref) => ({ ref, prs: candidates.filter((row) => row.folder === ref.folder).map((row) => row.pr) }));
  const searched = useSearched(groups, searching.search);
  const found = candidates.flatMap((row) => {
    const where = searched.whereOf(row.ref, row.pr);
    return where ? [{ ...row, where }] : [];
  });
  const rows = searching.search.terms.length ? found : candidates;
  const loadMore = (): void => pages.more(merged.next(size));
  return { rows, all: merged.rows, hasMore: merged.hasMore, pages, searched, loadMore };
}

interface ListKeys {
  readonly props: ListedProps;
  readonly narrowing: Narrowing;
  readonly listed: ReturnType<typeof useRows>;
  readonly selected: Row | undefined;
}

function useListKeys({ props, narrowing, listed, selected }: ListKeys): void {
  const { dialogs } = useShell();
  const { searching } = narrowing;
  const readAgain = (): void => {
    props.reload();
    listed.pages.again();
  };
  const base = usePullContext(props.repo.ref, undefined, readAgain);
  const repoDialogs = useRepoDialogs();
  const contextOf = (row: Pick<Row, 'folder' | 'repo'>): PullContext => ({ ...base, dialogs: repoDialogs(row.folder), ref: pinnedOf(props, row.folder), repo: row.repo });
  const first = { folder: props.repo.ref.folder, repo: reposOf(props.lists).get(props.repo.ref.folder) };
  const create = (): void => {
    // Of several repositories the first one shown gets it: it is said which.
    if (props.lists.length > 1) dialogs.notice(`The new pull request is of ${folderName(first.folder)}.`);
    props.onNew(contextOf(first));
  };
  useKeys(props.focused && !searching.typing, [
    { key: 'f', label: 'show', run: () => void narrowing.chooseFilter() },
    { key: 'a', label: 'people', run: () => void narrowing.choosePerson(listed.all.map((row) => row.pr)) },
    { key: '/', label: 'search', run: searching.open },
    { key: 'y', label: 'prompt', run: () => void promptMenu({ dialogs, copy: base.copy }, listed.rows) },
    { key: 'n', label: 'new', run: create },
    { key: 'r', label: 'read again', run: readAgain },
    ...(selected ? [{ key: '.', label: 'actions', run: () => void pullMenu(contextOf(selected), selected.pr) }] : []),
    ...(listed.hasMore ? [{ key: 'm', label: 'load more', run: listed.loadMore }] : []),
    ...(listed.searched.failed ? [{ key: 't', label: 'retry', run: listed.searched.retry }] : []),
    ...(searching.text ? [{ key: 'escape', label: 'end search', run: searching.end }] : []),
  ]);
}

function emptyOf(narrowing: Narrowing, reading: boolean): string {
  if (reading) return 'Reading pull requests…';
  const nothing = emptyText(narrowing.filter);
  return narrowing.narrowed ? prNarrowedText(nothing, narrowing.people, narrowing.searching.search.raw) : nothing;
}

/** The line over the list, and the search's under it. */
function Heading({ props, narrowing, hasMore, status, searching }: Readonly<{ props: ListedProps; narrowing: Narrowing; hasMore: boolean; status: string; searching: Searching }>): ReactNode {
  const summary = summaryTextMany(props.lists.map((list) => list.listing ?? undefined));
  const who = narrowing.people.length ? `People: ${prPeopleLabel([...narrowing.people])}` : '';
  return (
    <>
      <Message text={joined(summary, `Show: ${filterLabel(narrowing.filter)}`, who, hasMore && 'm loads more')} />
      {searching.typing || searching.text ? <SearchLine searching={searching} focused={props.focused} /> : null}
      {status ? <Message text={plainText(status)} /> : null}
    </>
  );
}

function Listed(props: ListedProps): ReactNode {
  const { repo, focused, onOpen } = props;
  const narrowing = useNarrowing();
  const listed = useRows(props, narrowing);
  const { searching } = narrowing;
  const [selected, setSelected] = useState<string>();
  useListKeys({ props, narrowing, listed, selected: listed.rows.find((row) => row.key === selected) ?? listed.rows[0] });
  const many = repo.shown.length > 1;
  const colors = repoColorMap(repo.folders);
  const named = (row: Row): Named | null => (many ? { name: folderName(row.folder), color: colors[row.folder] } : null);
  // The repository on screen keeps the remote its list was read from.
  const open = (row: Row): void => onOpen(row.pr, pinnedOf(props, row.folder), searching.search);
  return (
    <>
      {props.lists.map((list) => (
        <Offer key={list.folder} repo={repo} list={list} />
      ))}
      <Heading props={props} narrowing={narrowing} hasMore={listed.hasMore} status={listed.searched.status} searching={searching} />
      <Notes lists={props.lists} pages={listed.pages} many={many} />
      <List items={listed.rows} keyOf={(row) => row.key} row={(row) => rowOf(row, named(row))} focused={focused && !searching.typing} onSelect={(row) => setSelected(row.key)} onOpen={open} empty={emptyOf(narrowing, listed.pages.loading)} />
    </>
  );
}

export function PullList(props: PullListProps): ReactNode {
  const refs = props.repo.shown.map(props.repo.refOf);
  const open = useOpenLists(refs);
  const { reload } = open;
  const { changed = 0 } = props;
  useEffect(() => {
    if (changed) reload();
  }, [changed, reload]);
  return <State of={open}>{(lists) => <Listed {...props} refs={refs} lists={lists} reload={reload} />}</State>;
}
