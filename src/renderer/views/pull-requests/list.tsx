// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The Pull Requests list of the Git tab (project-pull-requests-view.js): the
// badges, the link tools, the title edit, the repository tag, a row, the pages'
// footer, the search status line, the list of one repository, and the list of
// several. The same markup as the legacy builders: tags, classes, attributes,
// text, order. Rendered alone (the tests, renderToStaticMarkup) they are markup
// only; the tab gives them its handlers: a row takes a `live` (RowLive), the
// list's buttons take the ListLive of ListLiveProvider.
//
// What the legacy builders take from the page's globals comes in as `deps`:
// `icons` (PICONS), and, while a search runs, `markHtml` (prMarkHtml: the title
// with the words marked, as sanitized-by-construction HTML) and `whereText`
// (prSearchWhereText), which belong to the search (pull-request-search.js).
import { present } from '../../../common/present';
import { prSearchStatusText } from '../../../../shared/src/pulls-search-model';
import { Fragment, createContext, useContext, type ReactElement, type ReactNode, type Ref } from 'react';
import type { Icons } from './commits-checks-helpers';
import type { Search as SearchLike, WhereLike } from './search';
import { PR_NARROWED_PAGE_SIZE, PR_PAGE_SIZE, prEmptyText, prMergeLists, prPageStates, prPagedWords, type Page, type PrFilter, type PrRepo, type PullRequest, type RepoData, type RepoTag, type MultiEntry } from './list-helpers';
import { failedPage, lastCount, loadMore, readingPages } from './list-page-parts';
import { PrRepoTag, PrRow } from './list-row';

export type { SearchLike, WhereLike };
export { Html, PrBadges, PrLinkTools, PrTitleEdit } from './list-row';
export { PrRepoTag, PrRow };

export type ListDeps = {
  icons: Icons;
  markHtml?: (text: string | undefined, search: SearchLike) => string;
  whereText?: (where: WhereLike) => string;
};

export type TitleEdit = { text?: string | null | undefined; busy?: boolean; error?: string | null };

/** prShownView: what the list shows for the states filter, People and the search. */
export type ShownView = {
  items: readonly PullRequest[];
  candidates: readonly PullRequest[];
  search?: SearchLike | null;
  where?: { get(number: number): WhereLike | undefined } | null;
  read?: number;
  unread?: number;
  people?: readonly string[];
  narrowed?: boolean;
};

export type ListData = RepoData & { page: Page };

// --- What the tab does on a click, when the components are live ---

/** What one row does: its click, its tools, its "…", Merge and the title edit. */
export type RowLive = {
  /** The row (not its tools) was clicked, or Enter or Space was pressed on it. */
  toggle(): void;
  merge(): void;
  more(anchor: HTMLElement): void;
  /** The tools before Merge. */
  copyUrl(): void;
  openHere(): void;
  openWindow(): void;
  openBrowser(): void;
  /** The pencil, the field, Save and Esc of the title edit. */
  editTitle(): void;
  titleInput(text: string): void;
  saveTitle(): void;
  cancelTitle(): void;
};

/** What the list's buttons do, and how a row is drawn live (a region of its own, kept in step by the tab). */
export type ListLive = {
  renderRow(spec: RowProps, repoPath: string): ReactElement;
  pageMore(): void;
  /** Retry in a page's footer: the repository of a row of the merged list, or the only one (null). */
  pageRetry(repoIndex: number | null): void;
  /** Try again on a repository that could not be read. */
  retry(repoIndex: number | null): void;
  textsRetry(): void;
  /** The search's line, a region of its own (it is painted again alone when texts come). */
  renderStatus(view: StatusView, parts: readonly SearchPart[]): ReactElement;
};

const ListLiveContext = createContext<ListLive | null>(null);

export function ListLiveProvider({ live, children }: Readonly<{ live: ListLive; children: ReactNode }>): ReactElement {
  return <ListLiveContext.Provider value={live}>{children}</ListLiveContext.Provider>;
}

export const useListLive = (): ListLive | null => useContext(ListLiveContext);

export type RowProps = {
  pr: PullRequest;
  deps: ListDeps;
  expanded?: boolean;
  repo?: PrRepo | null;
  now?: Date;
  titleEdit?: TitleEdit | null;
  search?: SearchLike | null;
  where?: WhereLike | null;
  repoTag?: RepoTag;
  repoIndex?: number | null;
  /** The handlers of a live row; without them the row is markup. */
  live?: RowLive;
  /** The row's element, for the view that paints what is under it. */
  itemRef?: Ref<HTMLDivElement>;
  /** What is under the open row (the pull request's tabs), drawn inside `.pr-detail`. */
  detail?: ReactNode;
};

/** The pages' footer of one repository: Reading…, an error with Retry, the count and Load more (prFooterHtml). */
export function PrFooter({ data, filter, narrowed = false }: Readonly<{ data: { page: Page }; filter: PrFilter; narrowed?: boolean }>): ReactElement | null {
  const live = useListLive();
  const states = prPageStates(filter);
  if (!states.length) return null;
  const { page } = data;
  const words = prPagedWords(states);
  // With the search or People on, the footer counts what was looked through, not what shows.
  const size = narrowed ? PR_NARROWED_PAGE_SIZE : PR_PAGE_SIZE;
  if (page.error) return failedPage(page.error, live);
  if (!page.loaded) return readingPages(words);
  const shown = `${page.items.length} of ${page.totalCount} ${words} ${narrowed ? 'read' : 'shown'}`;
  if (!page.hasNextPage) return lastCount(page.totalCount, shown);
  return (
    <div className="pr-footer">
      <span>{shown}</span>
      {loadMore({ loading: !!page.loading }, size, live)}
    </div>
  );
}

/** What the search's line is told of the view. */
export type StatusView = Pick<ShownView, 'search' | 'read' | 'unread'> & { items: readonly unknown[] };

type Texts = NonNullable<RepoData['texts']>;
export type SearchPart = { texts: RepoData['texts']; candidates: readonly PullRequest[] };

/**
 * The line over the rows while the search runs: how far it has read, or why it
 * stopped. `parts` is what was looked through, one per repository
 * (prSearchStatusFor).
 */
export function PrSearchStatusFor({ view, parts }: { view: StatusView | null | undefined; parts: readonly SearchPart[] }): ReactElement | null {
  const live = useListLive();
  if (!view || !view.search?.terms.length) return null;
  return live ? live.renderStatus(view, parts) : <PrSearchStatusLine view={view} parts={parts} />;
}

/** How many pull requests the search could not look into, and why the first repository's. */
function searchFailures(parts: readonly SearchPart[]): { failed: number; error: string } {
  let failed = 0;
  let error = '';
  for (const { texts, candidates } of parts) {
    const count = candidates.filter((pr) => present(texts, 'texts').failed.has(pr.number) && !texts?.map?.has(pr.number)).length;
    failed += count;
    if (count && texts?.error && !error) error = texts.error;
  }
  return { failed, error };
}

/** The line itself (PrSearchStatusFor, or the region that paints it again). */
export function PrSearchStatusLine({ view, parts }: Readonly<{ view: StatusView; parts: readonly SearchPart[] }>): ReactElement | null {
  const live = useListLive();
  if (!view.search?.terms.length) return null;
  const total = parts.reduce((n, part) => n + part.candidates.length, 0);
  const { failed, error } = searchFailures(parts);
  const words = prSearchStatusText({ failed, error, read: Number(view.read), unread: Number(view.unread), total, matching: view.items.length });
  let inner: ReactNode;
  if (failed && error) {
    inner = (
      <>
        <span>{words}</span>
        <button type="button" className="ws-btn ws-btn--sm" data-act="texts-retry" onClick={live ? () => live.textsRetry() : undefined}>
          Retry
        </button>
      </>
    );
  } else if (view.unread) {
    inner = (
      <>
        <span className="git-loading-dot"></span>
        <span>{words}</span>
      </>
    );
  } else {
    inner = <span>{words}</span>;
  }
  return (
    <div className={`pr-search-status${failed && error ? ' is-error' : ''}`} id="pr-search-status" role="status">
      {inner}
    </div>
  );
}

/** The search's line over one repository's rows (prSearchStatusHtml). */
export function PrSearchStatus({ data, view }: Readonly<{ data: { texts?: RepoData['texts'] }; view: ShownView | null | undefined }>): ReactElement | null {
  if (!view || !view.search?.terms.length) return null;
  const texts: Texts = data.texts || { failed: new Set<number>() };
  return <PrSearchStatusFor view={view} parts={[{ texts, candidates: view.candidates }]} />;
}

/** The title edit of this row, if it is the one being edited: its text is the draft (prTitleEditOf). */
export function titleEditOf(data: Pick<RepoData, 'titleEdit' | 'drafts'>, pr: Pick<PullRequest, 'number' | 'title'>): TitleEdit | null {
  const edit = data.titleEdit;
  if (!edit || edit.number !== pr.number) return null;
  return { text: data.drafts?.get(`title:${pr.number}`) ?? pr.title, busy: !!edit.busy, error: edit.error || '' };
}

const ERROR_TITLES: Record<string, string> = {
  'gh-missing': 'The GitHub CLI is needed',
  'gh-auth': 'Sign in to GitHub',
  'no-github-remote': 'No GitHub remote',
  'not-found': 'Repository not found on GitHub',
};

/** A repository that could not be read: why, and Try again (prErrorHtml); among several repositories it names the one it is about. */
export function PrError({ data, entry = null }: Readonly<{ data: Pick<RepoData, 'error' | 'errorCode'>; entry?: Pick<MultiEntry, 'tag' | 'index'> | null }>): ReactElement {
  const live = useListLive();
  const title = ERROR_TITLES[data.errorCode || ''] || 'The pull requests could not be read';
  const text = data.errorCode === 'no-github-remote' ? 'Pull requests are listed for repositories on GitHub, and this one has no GitHub remote.' : data.error;
  return (
    <div className="git-empty-state">
      {entry ? (
        <div className="pr-error-repo">
          <PrRepoTag tag={entry.tag} />
        </div>
      ) : null}
      <div className="git-empty-title">{title}</div>
      <div>{text || ''}</div>
      <button type="button" className="ws-btn ws-btn--sm" data-act="retry" data-repo={entry ? entry.index : undefined} onClick={live ? () => live.retry(entry ? entry.index : null) : undefined}>
        Try again
      </button>
    </div>
  );
}

function EmptyState({ text }: Readonly<{ text: string }>): ReactElement {
  return (
    <div className="git-empty-state">
      <div className="git-empty-title">{text}</div>
    </div>
  );
}

/** The search the view narrows the list with; null without one. */
function searchShown(view: ShownView | null): SearchLike | null {
  return view && view.search?.terms.length ? view.search : null;
}

/** What one repository's list is drawn from. */
type ListDraw = Readonly<{ data: ListData; filter: PrFilter; view: ShownView | null; now: Date; deps: ListDeps; repoPath: string; live: ListLive | null }>;

/** The rows of one repository; the view draws them when they are live. */
function listRows(items: readonly PullRequest[], { data, view, now, deps, repoPath, live }: ListDraw): ReactElement {
  const search = searchShown(view);
  const repo = data.open?.repo || null;
  return (
    <div className="pr-rows">
      {items.map((pr) => {
        const spec: RowProps = { pr, deps, expanded: data.expanded.has(pr.number), repo, now, titleEdit: titleEditOf(data, pr), search, where: view?.where?.get(pr.number) || null };
        return live ? live.renderRow(spec, repoPath) : <PrRow key={pr.number} {...spec} />;
      })}
    </div>
  );
}

/** The empty line, unless a page or the texts are still being read. */
function emptyLine({ data, filter, view }: ListDraw): ReactElement | null {
  const waitingForPage = prPageStates(filter).length > 0 && !data.page.loaded;
  const waitingForTexts = !!(view && view.unread);
  if (waitingForPage || waitingForTexts) return null;
  const search = searchShown(view);
  return <EmptyState text={prEmptyText(filter, { people: view?.people || [], search: search ? search.raw : '' })} />;
}

/**
 * The list for one repository's data and the filter: the search's line, rows,
 * an empty line, the pages' footer (prListHtml). `view` narrows it by People
 * and the search; without one every pull request of the filter's states shows.
 */
export function PrList({ data, filter, now = new Date(), view = null, deps, repoPath = '' }: Readonly<{ data: ListData; filter: PrFilter; now?: Date; view?: ShownView | null; deps: ListDeps; repoPath?: string }>): ReactElement {
  const live = useListLive();
  const items = view ? view.items : prMergeLists(data.open?.items, data.page.items, filter);
  const draw: ListDraw = { data, filter, view, now, deps, repoPath, live };
  const rows = items.length ? listRows(items, draw) : emptyLine(draw);
  return (
    <>
      <PrSearchStatus data={data} view={view} />
      {rows}
      {data.open?.truncated ? <div className="pr-footer">Only the newest 1000 open pull requests are listed.</div> : null}
      <PrFooter data={data} filter={filter} narrowed={!!view?.narrowed} />
    </>
  );
}

// ---- Several repositories at once ----

/** What prMergeRepoViews gives: the merged rows, and the views they come from. */
export type MergedViews = {
  items: readonly PullRequest[];
  rows: readonly { entry: MultiEntry; pr: PullRequest; where: WhereLike | null }[];
  views: { get(path: string): { candidates: readonly PullRequest[] } | null | undefined };
  search: SearchLike;
  people: readonly string[];
  narrowed: boolean;
  read?: number;
  unread?: number;
};

/** A line, with Retry, for each repository whose page could not be read. */
function pageErrorLines(read: readonly MultiEntry[], live: ListLive | null): ReactElement[] {
  return read
    .filter((entry) => entry.data.page.error)
    .map((entry) => (
      <div key={entry.path} className="pr-footer is-error">
        <span>
          <PrRepoTag tag={entry.tag} />
          {` ${entry.data.page.error}`}
        </span>
        <button type="button" className="ws-btn ws-btn--sm" data-act="page-retry" data-repo={entry.index} onClick={live ? () => live.pageRetry(entry.index) : undefined}>
          Retry
        </button>
      </div>
    ));
}

/** Pages' footers of several repositories: a line per failed page, then one count with one Load more for all (prMultiFooterHtml). */
export function PrMultiFooter({ entries, merged, filter, narrowed = false }: Readonly<{ entries: readonly MultiEntry[]; merged: Pick<MergedViews, 'rows'>; filter: PrFilter; narrowed?: boolean }>): ReactElement | null {
  const live = useListLive();
  const states = prPageStates(filter);
  if (!states.length) return null;
  const words = prPagedWords(states);
  const size = narrowed ? PR_NARROWED_PAGE_SIZE : PR_PAGE_SIZE;
  const read = entries.filter((entry) => entry.data.open);
  const errors = pageErrorLines(read, live);
  if (read.some((entry) => !entry.data.page.loaded && !entry.data.page.error)) {
    return (
      <>
        {errors}
        {readingPages(words)}
      </>
    );
  }
  const pages = read.filter((entry) => entry.data.page.loaded).map((entry) => entry.data.page);
  if (!pages.length) return errors.length ? <>{errors}</> : null;
  const total = pages.reduce((n, page) => n + page.totalCount, 0);
  // Not the pull requests read but those shown: the merge may hold some back until the others catch up.
  const count = narrowed ? pages.reduce((n, page) => n + page.items.length, 0) : merged.rows.filter((row) => row.pr.state !== 'OPEN').length;
  const shown = `${count} of ${total} ${words} ${narrowed ? 'read' : 'shown'}`;
  if (!pages.some((page) => page.hasNextPage)) {
    return (
      <>
        {errors}
        {lastCount(total, shown)}
      </>
    );
  }
  const loading = pages.some((page) => page.loading);
  return (
    <>
      {errors}
      <div className="pr-footer">
        <span>{shown}</span>
        {loadMore({ loading }, size, live)}
      </div>
    </>
  );
}

/** A repository that could not be read, among others that could: one line, with Try again (prMultiErrorLineHtml). */
export function PrMultiErrorLine({ entry }: Readonly<{ entry: Pick<MultiEntry, 'tag' | 'data' | 'index'> }>): ReactElement {
  const live = useListLive();
  return (
    <div className="pr-footer is-error">
      <span>
        <PrRepoTag tag={entry.tag} />
        {` ${entry.data.error || 'The pull requests could not be read.'}`}
      </span>
      <button type="button" className="ws-btn ws-btn--sm" data-act="retry" data-repo={entry.index} onClick={live ? () => live.retry(entry.index) : undefined}>
        Try again
      </button>
    </div>
  );
}

/** No repository is read: what each one says when all of them failed, else that they are being read. */
function nothingRead(entries: readonly MultiEntry[], allFailed: boolean, renderError: (data: RepoData, entry: MultiEntry) => ReactNode): ReactElement {
  if (allFailed)
    return (
      <>
        {entries.map((entry) => (
          <Fragment key={entry.path}>{renderError(entry.data, entry)}</Fragment>
        ))}
      </>
    );
  return (
    <div className="git-loading">
      <span className="git-loading-dot"></span>Reading pull requests…
    </div>
  );
}

type RowDraw = Readonly<{ deps: ListDeps; now: Date; search: SearchLike | null; live: ListLive | null }>;

/** A row of the merged list, naming its repository; the view draws it when it is live. */
function mergedRow({ entry, pr, where }: MergedViews['rows'][number], { deps, now, search, live }: RowDraw): ReactNode {
  const spec: RowProps = {
    pr,
    deps,
    expanded: entry.data.expanded.has(pr.number),
    repo: entry.data.open?.repo || null,
    now,
    titleEdit: titleEditOf(entry.data, pr),
    search,
    where,
    repoTag: entry.tag,
    repoIndex: entry.index,
  };
  return live ? live.renderRow(spec, entry.path) : <PrRow key={`${entry.path}#${pr.number}`} {...spec} />;
}

/** The empty line of the merged list, unless a page, the texts or a repository are still being read. */
function mergedEmptyLine({ merged, filter, read, reading }: Readonly<{ merged: MergedViews; filter: PrFilter; read: readonly MultiEntry[]; reading: boolean }>): ReactElement | null {
  const waitingForPage = prPageStates(filter).length > 0 && read.some((entry) => !entry.data.page.loaded);
  if (waitingForPage || merged.unread || reading) return null;
  const search = merged.search.terms.length ? merged.search : null;
  return <EmptyState text={prEmptyText(filter, { people: merged.people, search: search ? search.raw : '' })} />;
}

/**
 * The list of several repositories: the search's line, a line per repository
 * that failed, the merged rows (each naming its repository), an empty line,
 * the footer (prMultiListHtml). `renderError` (PrError by default), for the case
 * where every repository failed.
 */
export function PrMultiList({
  entries,
  merged,
  state,
  now = new Date(),
  deps,
  renderError = (data, entry) => <PrError data={data} entry={entry} />,
}: Readonly<{
  entries: readonly MultiEntry[];
  merged: MergedViews;
  state: { filter: PrFilter };
  now?: Date;
  deps: ListDeps;
  renderError?: (data: RepoData, entry: MultiEntry) => ReactNode;
}>): ReactElement {
  const live = useListLive();
  const { filter } = state;
  const search = merged.search.terms.length ? merged.search : null;
  const read = entries.filter((entry) => entry.data.open);
  const failed = entries.filter((entry) => !entry.data.open && entry.data.error && !entry.data.loading);
  const reading = entries.some((entry) => !entry.data.open && !failed.includes(entry));
  if (!read.length) return nothingRead(entries, failed.length === entries.length, renderError);
  const parts: SearchPart[] = read.map((entry) => ({ texts: entry.data.texts, candidates: merged.views.get(entry.path)?.candidates ?? [] }));
  const draw: RowDraw = { deps, now, search, live };
  const rows = merged.rows.length ? <div className="pr-rows">{merged.rows.map((row) => mergedRow(row, draw))}</div> : mergedEmptyLine({ merged, filter, read, reading });
  return (
    <>
      <PrSearchStatusFor view={merged} parts={parts} />
      {failed.map((entry) => (
        <PrMultiErrorLine key={entry.path} entry={entry} />
      ))}
      {rows}
      {read
        .filter((entry) => entry.data.open?.truncated)
        .map((entry) => (
          <div key={entry.path} className="pr-footer">{`Only the newest 1000 open pull requests of ${entry.tag?.name} are listed.`}</div>
        ))}
      <PrMultiFooter entries={entries} merged={merged} filter={filter} narrowed={merged.narrowed} />
    </>
  );
}
