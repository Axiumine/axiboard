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
import { Fragment, createContext, useContext, useEffect, useRef, useState, type CSSProperties, type MouseEvent, type ReactElement, type ReactNode, type Ref } from 'react';
import type { Icons } from './commits-checks-helpers';
import { Fresh } from './paint-stamp';
import { Marked } from './search-marked';
import type { MaybeSearch } from './search';
import {
  PR_ICONS, PR_NARROWED_PAGE_SIZE, PR_PAGE_SIZE, PR_STATE_LABELS,
  plural, prEmptyText, prMergeBlock, prMergeLists, prPageStates, prPagedWords, prRowMenuItems,
  prStatus, prWebUrl, prWhenText,
  type Page, type PrFilter, type PrRepo, type PullRequest, type RepoData, type RepoTag, type MultiEntry, type LinkLive,
} from './list-helpers';
import { usePainter } from '../../theme/react';

/** The search as the list reads it: its words, and the text it was typed as. */
export type SearchLike = { terms: readonly unknown[]; raw?: string };
/** Where a search found its words beyond the title (prSearchMatch). */
export type WhereLike = { files: readonly string[] };

export type ListDeps = {
  icons: Icons;
  markHtml?: (text: string | undefined, search: SearchLike) => string;
  whereText?: (where: WhereLike) => string;
};

export type TitleEdit = { text?: string | null; busy?: boolean; error?: string | null };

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

export function ListLiveProvider({ live, children }: { live: ListLive; children: ReactNode }): ReactElement {
  return <ListLiveContext.Provider value={live}>{children}</ListLiveContext.Provider>;
}

export const useListLive = (): ListLive | null => useContext(ListLiveContext);

const svg = (icons: Icons, name: string, size: number): string => icons[name]?.(size) ?? '';

export function Html({ tag: Tag, className, html, ...rest }: { tag: 'span' | 'button'; className?: string; html: string } & Record<string, unknown>): ReactElement {
  return <Tag className={className} {...rest} dangerouslySetInnerHTML={{ __html: html }} />;
}

/** A row's badges: draft, conflicts, the review and the checks (prBadgesHtml). */
export function PrBadges({ pr }: { pr: PullRequest }): ReactElement | null {
  const badges: [string, string][] = [];
  if (prStatus(pr) === 'draft') badges.push(['draft', 'Draft']);
  if (pr.state === 'OPEN') {
    if (pr.mergeable === 'CONFLICTING') badges.push(['conflict', 'Conflicts']);
    if (pr.reviewDecision === 'APPROVED') badges.push(['approved', 'Approved']);
    else if (pr.reviewDecision === 'CHANGES_REQUESTED') badges.push(['changes', 'Changes requested']);
    if (pr.checks === 'SUCCESS') badges.push(['checks-ok', 'Checks passed']);
    else if (pr.checks === 'FAILURE' || pr.checks === 'ERROR') badges.push(['checks-fail', 'Checks failed']);
    else if (pr.checks === 'PENDING' || pr.checks === 'EXPECTED') badges.push(['checks-wait', 'Checks running']);
  }
  if (!badges.length) return null;
  return <>{badges.map(([kind, text]) => <span key={kind} className={`pr-badge pr-badge--${kind}`}>{text}</span>)}</>;
}

/** Copy the address: the button shows a check for a moment (the legacy view swapped its icon and its class). */
function CopyTool(props: { pr: Pick<PullRequest, 'number'>; url: string; icons: Icons; live?: LinkLive }): ReactElement {
  return <Fresh><CopyToolButton {...props} /></Fresh>;
}

function CopyToolButton({ pr, url, icons, live }: { pr: Pick<PullRequest, 'number'>; url: string; icons: Icons; live?: LinkLive }): ReactElement {
  const [done, setDone] = useState(false);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(() => () => { if (timer.current) clearTimeout(timer.current); }, []);
  const copy = live
    ? (event: MouseEvent<HTMLButtonElement>): void => {
      event.stopPropagation();
      live.copyUrl();
      if (timer.current) clearTimeout(timer.current);
      setDone(true);
      timer.current = setTimeout(() => { timer.current = null; setDone(false); }, 1200);
    }
    : undefined;
  return (
    <Html
      tag="button" type="button" className={`ws-btn ws-btn--sm ws-btn--icon${done ? ' is-done' : ''}`} data-act="copy-url" title={`Copy the address: ${url}`}
      aria-label={`Copy the address: ${url} (#${pr.number})`} html={svg(icons, done ? 'check' : 'link', 13)} onClick={copy}
    />
  );
}

/**
 * The icons before Merge, on every pull request with a web address: Copy the
 * address, Open here (https only), Open in a window of its own (https only),
 * Open in the browser (prLinkToolsHtml). The Issues view shows them too, with its own `noun`.
 */
export function PrLinkTools({ pr, icons, live, noun = 'Pull request' }: { pr: Pick<PullRequest, 'number' | 'url'>; icons: Icons; live?: LinkLive; noun?: string }): ReactElement | null {
  const url = prWebUrl(pr);
  if (!url) return null;
  const inside = /^https:\/\//i.test(url);
  const tool = (act: string, label: string, icon: string, run?: () => void): ReactElement => (
    <Html
      key={act} tag="button" type="button" className="ws-btn ws-btn--sm ws-btn--icon" data-act={act} title={label} aria-label={`${label} (#${pr.number})`} html={icon}
      onClick={live && run ? (event: MouseEvent<HTMLButtonElement>) => { event.stopPropagation(); run(); } : undefined}
    />
  );
  return (
    <span className="pr-link-tools" role="group" aria-label={`${noun} #${pr.number} on GitHub`}>
      <CopyTool pr={pr} url={url} icons={icons} live={live} />
      {inside ? tool('view', 'Open here', svg(icons, 'panel', 13), live?.openHere) : null}
      {inside ? tool('window', 'Open in a window of its own', svg(icons, 'popOut', 13), live?.openWindow) : null}
      {tool('browser', 'Open in the browser', svg(icons, 'globe', 13), live?.openBrowser)}
    </span>
  );
}

/** The title being edited in place: the field, and the pencil turned into Save (prTitleEditHtml). */
export function PrTitleEdit(props: { pr: Pick<PullRequest, 'number'>; edit: TitleEdit; icons: Icons; live?: RowLive }): ReactElement {
  // The field is a new one at every paint of the row, with the text the row was painted with.
  return <Fresh><PrTitleEditField {...props} /></Fresh>;
}

function PrTitleEditField({ pr, edit, icons, live }: { pr: Pick<PullRequest, 'number'>; edit: TitleEdit; icons: Icons; live?: RowLive }): ReactElement {
  const off = !!edit.busy;
  const saveIcon = edit.busy ? '<span class="gg-dialog-spinner" aria-hidden="true"></span>' : svg(icons, 'check', 12);
  return (
    <span className="pr-title-edit">
      <input
        type="text" className="pr-title-input" defaultValue={String(edit.text ?? '')} maxLength={256} spellCheck={true} aria-label={`Title of #${pr.number}`} title="Enter saves, Esc cancels" disabled={off}
        onClick={live ? (event) => event.stopPropagation() : undefined}
        onInput={live ? (event) => live.titleInput(event.currentTarget.value) : undefined}
        onKeyDown={live
          ? (event) => {
            if (event.key === 'Enter' && !event.nativeEvent.isComposing) { event.preventDefault(); live.saveTitle(); }
            else if (event.key === 'Escape') { event.preventDefault(); event.stopPropagation(); live.cancelTitle(); }
          }
          : undefined}
      />
      <Html
        tag="button" type="button" className="ws-btn ws-btn--sm ws-btn--primary pr-title-save" data-act="title-save" disabled={off} html={`${saveIcon}<span>Save</span>`}
        // The button keeps the field's focus, so the row is not painted again under the click.
        onMouseDown={live ? (event: MouseEvent<HTMLButtonElement>) => event.preventDefault() : undefined}
        onClick={live ? (event: MouseEvent<HTMLButtonElement>) => { event.stopPropagation(); live.saveTitle(); } : undefined}
      />
      {edit.error ? <span className="pr-title-error" role="alert">{edit.error}</span> : null}
    </span>
  );
}

/** The repository's name in its color, after a number, when several repositories share the list (prRepoTagHtml). */
export function PrRepoTag({ tag }: { tag: RepoTag }): ReactElement | null {
  const painter = usePainter();
  if (!tag || !tag.name) return null;
  const style = tag.color ? painter.style({ '--repo-color': tag.color } as CSSProperties) : undefined;
  return <span className="pr-repo" style={style} title={tag.title || tag.name}>{tag.name}</span>;
}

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

/** One row (prRowHtml). `repoTag` and `repoIndex` are set only when several repositories are shown. */
export function PrRow({ pr, deps, expanded = false, repo = null, now = new Date(), titleEdit = null, search = null, where = null, repoTag = null, repoIndex = null, live, itemRef, detail }: RowProps): ReactElement {
  const { icons } = deps;
  const status = prStatus(pr);
  const block = prMergeBlock(pr, repo);
  const branches = `${pr.head} → ${pr.base}`;
  const hasMenu = prRowMenuItems(pr, repo, icons).length > 0;
  const searching = !!(search && search.terms && search.terms.length && deps.markHtml);
  // Where the search found its words beyond the title: the files by name in the tooltip.
  const found = searching && where && deps.whereText ? deps.whereText(where) : '';
  const foundTip = found && where && where.files.length ? `Files: ${where.files.slice(0, 12).join(', ')}${where.files.length > 12 ? '…' : ''}` : '';
  let title: ReactNode;
  if (titleEdit) title = <PrTitleEdit pr={pr} edit={titleEdit} icons={icons} live={live} />;
  else {
    title = (
      <>
        {searching && deps.markHtml && search
          ? <span className="pr-title"><Marked text={pr.title} search={search as MaybeSearch} /></span>
          : <span className="pr-title">{pr.title}</span>}
        {pr.viewerCanUpdate
          ? (
            <Html
              tag="button" type="button" className="pr-title-pencil" data-act="title-edit" title="Edit title" aria-label={`Edit the title of #${pr.number}`} html={svg(icons, 'pencil', 12)}
              onClick={live ? (event: MouseEvent<HTMLButtonElement>) => { event.stopPropagation(); live.editTitle(); } : undefined}
            />
          )
          : null}
      </>
    );
  }
  return (
    <div className={`pr-item${expanded ? ' open' : ''}`} data-pr={pr.number} data-repo={repoIndex == null ? undefined : repoIndex} ref={itemRef}>
      <div
        className="pr-row" data-act="toggle" role="button" tabIndex={0} aria-expanded={expanded}
        onClick={live
          ? (event) => {
            if ((event.target as Element).closest('[data-act="merge"], [data-act="more"], .pr-link-tools, .pr-merge-wrap, .pr-title-edit, [data-act="title-edit"]')) return;
            live.toggle();
          }
          : undefined}
        onKeyDown={live
          ? (event) => {
            if (event.target !== event.currentTarget || (event.key !== 'Enter' && event.key !== ' ')) return;
            event.preventDefault();
            live.toggle();
          }
          : undefined}
      >
        <Html tag="span" className="pr-chevron" html={svg(icons, 'chevronRight', 10)} />
        <Html tag="span" className={`pr-state pr-state--${status}`} title={PR_STATE_LABELS[status]} html={PR_ICONS[status](15)} />
        <div className="pr-main">
          <div className="pr-line">{title}<PrBadges pr={pr} /></div>
          <div className="pr-meta">
            <span className="pr-number">#{pr.number}</span>
            <PrRepoTag tag={repoTag} />
            <span>{`${prWhenText(pr, now)} by ${pr.author}`}</span>
            <span className="pr-branches mono" title={branches}>{branches}</span>
            <span className="pr-stats mono"><span className="pr-add">{`+${pr.additions || 0}`}</span>{' '}<span className="pr-del">{`−${pr.deletions || 0}`}</span></span>
            <span>{plural(pr.changedFiles || 0, 'file')}</span>
            {found ? <span className="pr-found" title={foundTip || undefined}>{`Found in ${found}`}</span> : null}
          </div>
        </div>
        <div className="pr-actions">
          <PrLinkTools pr={pr} icons={icons} live={live} />
          {pr.state === 'OPEN'
            ? (
              <span className="pr-merge-wrap" title={block || undefined}>
                <Html
                  tag="button" type="button" className="ws-btn ws-btn--sm ws-btn--primary pr-merge-btn" data-act="merge" disabled={!!block} html={`${PR_ICONS.merged(12)}<span>Merge</span>`}
                  onClick={live ? (event: MouseEvent<HTMLButtonElement>) => { event.stopPropagation(); live.merge(); } : undefined}
                />
              </span>
            ) : null}
          {hasMenu
            ? (
              <Html
                tag="button" type="button" className="ws-btn ws-btn--sm ws-btn--icon" data-act="more" title="More actions" aria-label={`More actions for #${pr.number}`} html={svg(icons, 'dots', 13)}
                onClick={live ? (event: MouseEvent<HTMLButtonElement>) => { event.stopPropagation(); live.more(event.currentTarget); } : undefined}
              />
            )
            : null}
        </div>
      </div>
      <div className="pr-detail" data-detail={pr.number} hidden={!expanded}>{detail}</div>
    </div>
  );
}

/** The pages' footer of one repository: Reading…, an error with Retry, the count and Load more (prFooterHtml). */
export function PrFooter({ data, filter, narrowed = false }: { data: { page: Page }; filter: PrFilter; narrowed?: boolean }): ReactElement | null {
  const live = useListLive();
  const states = prPageStates(filter);
  if (!states.length) return null;
  const { page } = data;
  const words = prPagedWords(states);
  // With the search or People on, the footer counts what was looked through, not what shows.
  const size = narrowed ? PR_NARROWED_PAGE_SIZE : PR_PAGE_SIZE;
  if (page.error) {
    return <div className="pr-footer is-error"><span>{page.error}</span><button type="button" className="ws-btn ws-btn--sm" data-act="page-retry" onClick={live ? () => live.pageRetry(null) : undefined}>Retry</button></div>;
  }
  if (!page.loaded) return <div className="pr-footer"><span className="git-loading-dot"></span><span>{`Reading ${words} pull requests…`}</span></div>;
  const shown = `${page.items.length} of ${page.totalCount} ${words} ${narrowed ? 'read' : 'shown'}`;
  if (!page.hasNextPage) return page.totalCount ? <div className="pr-footer"><span>{shown}</span></div> : null;
  return (
    <div className="pr-footer">
      <span>{shown}</span>
      <button type="button" className="ws-btn ws-btn--sm pr-more-btn" data-act="page-more" disabled={!!page.loading} onClick={live ? () => live.pageMore() : undefined}>{page.loading ? 'Loading…' : `Load ${size} more`}</button>
    </div>
  );
}

/** What the search's line is told of the view. */
export type StatusView = Pick<ShownView, 'search' | 'read' | 'unread'> & { items: readonly unknown[] };

type Texts = NonNullable<RepoData['texts']>;
export type SearchPart = { texts: Texts; candidates: readonly PullRequest[] };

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

/** The line itself (PrSearchStatusFor, or the region that paints it again). */
export function PrSearchStatusLine({ view, parts }: { view: StatusView; parts: readonly SearchPart[] }): ReactElement | null {
  const live = useListLive();
  if (!view.search?.terms.length) return null;
  const total = parts.reduce((n, part) => n + part.candidates.length, 0);
  let failed = 0;
  let error = '';
  for (const { texts, candidates } of parts) {
    const count = candidates.filter(pr => texts.failed.has(pr.number) && !texts.map?.has(pr.number)).length;
    failed += count;
    if (count && texts.error && !error) error = texts.error;
  }
  let inner: ReactNode;
  if (failed && error) {
    inner = (
      <>
        <span>{`${plural(failed, 'pull request')} could not be searched: ${error}`}</span>
        <button type="button" className="ws-btn ws-btn--sm" data-act="texts-retry" onClick={live ? () => live.textsRetry() : undefined}>Retry</button>
      </>
    );
  } else if (view.unread) {
    inner = <><span className="git-loading-dot"></span><span>{`Searching descriptions, comments and files: ${view.read} of ${total} read`}</span></>;
  } else {
    inner = <span>{`${view.items.length} of ${plural(total, 'pull request')} match`}</span>;
  }
  return <div className={`pr-search-status${failed && error ? ' is-error' : ''}`} id="pr-search-status" role="status">{inner}</div>;
}

/** The search's line over one repository's rows (prSearchStatusHtml). */
export function PrSearchStatus({ data, view }: { data: { texts?: RepoData['texts'] }; view: ShownView | null | undefined }): ReactElement | null {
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
export function PrError({ data, entry = null }: { data: Pick<RepoData, 'error' | 'errorCode'>; entry?: Pick<MultiEntry, 'tag' | 'index'> | null }): ReactElement {
  const live = useListLive();
  const title = ERROR_TITLES[data.errorCode || ''] || 'The pull requests could not be read';
  const text = data.errorCode === 'no-github-remote'
    ? 'Pull requests are listed for repositories on GitHub, and this one has no GitHub remote.'
    : data.error;
  return (
    <div className="git-empty-state">
      {entry ? <div className="pr-error-repo"><PrRepoTag tag={entry.tag} /></div> : null}
      <div className="git-empty-title">{title}</div>
      <div>{text || ''}</div>
      <button type="button" className="ws-btn ws-btn--sm" data-act="retry" data-repo={entry ? entry.index : undefined} onClick={live ? () => live.retry(entry ? entry.index : null) : undefined}>Try again</button>
    </div>
  );
}

function EmptyState({ text }: { text: string }): ReactElement {
  return <div className="git-empty-state"><div className="git-empty-title">{text}</div></div>;
}

/**
 * The list for one repository's data and the filter: the search's line, rows,
 * an empty line, the pages' footer (prListHtml). `view` narrows it by People
 * and the search; without one every pull request of the filter's states shows.
 */
export function PrList({ data, filter, now = new Date(), view = null, deps, repoPath = '' }: { data: ListData; filter: PrFilter; now?: Date; view?: ShownView | null; deps: ListDeps; repoPath?: string }): ReactElement {
  const live = useListLive();
  const items = view ? view.items : prMergeLists(data.open?.items, data.page.items, filter);
  const search = view && view.search?.terms.length ? view.search : null;
  const repo = data.open?.repo || null;
  const waitingForPage = prPageStates(filter).length > 0 && !data.page.loaded;
  const waitingForTexts = !!(view && view.unread);
  const empty = prEmptyText(filter, { people: view?.people || [], search: search ? search.raw : '' });
  let rows: ReactNode = null;
  if (items.length) {
    rows = (
      <div className="pr-rows">
        {items.map((pr) => {
          const spec: RowProps = { pr, deps, expanded: data.expanded.has(pr.number), repo, now, titleEdit: titleEditOf(data, pr), search, where: view?.where?.get(pr.number) || null };
          return live ? live.renderRow(spec, repoPath) : <PrRow key={pr.number} {...spec} />;
        })}
      </div>
    );
  } else if (!(waitingForPage || waitingForTexts)) rows = <EmptyState text={empty} />;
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

/** Pages' footers of several repositories: a line per failed page, then one count with one Load more for all (prMultiFooterHtml). */
export function PrMultiFooter({ entries, merged, filter, narrowed = false }: { entries: readonly MultiEntry[]; merged: Pick<MergedViews, 'rows'>; filter: PrFilter; narrowed?: boolean }): ReactElement | null {
  const live = useListLive();
  const states = prPageStates(filter);
  if (!states.length) return null;
  const words = prPagedWords(states);
  const size = narrowed ? PR_NARROWED_PAGE_SIZE : PR_PAGE_SIZE;
  const read = entries.filter(entry => entry.data.open);
  const errors = read.filter(entry => entry.data.page.error).map(entry => (
    <div key={entry.path} className="pr-footer is-error">
      <span><PrRepoTag tag={entry.tag} />{` ${entry.data.page.error}`}</span>
      <button type="button" className="ws-btn ws-btn--sm" data-act="page-retry" data-repo={entry.index} onClick={live ? () => live.pageRetry(entry.index) : undefined}>Retry</button>
    </div>
  ));
  if (read.some(entry => !entry.data.page.loaded && !entry.data.page.error)) {
    return <>{errors}<div className="pr-footer"><span className="git-loading-dot"></span><span>{`Reading ${words} pull requests…`}</span></div></>;
  }
  const pages = read.filter(entry => entry.data.page.loaded).map(entry => entry.data.page);
  if (!pages.length) return errors.length ? <>{errors}</> : null;
  const total = pages.reduce((n, page) => n + page.totalCount, 0);
  // Not the pull requests read but those shown: the merge may hold some back until the others catch up.
  const count = narrowed ? pages.reduce((n, page) => n + page.items.length, 0) : merged.rows.filter(row => row.pr.state !== 'OPEN').length;
  const shown = `${count} of ${total} ${words} ${narrowed ? 'read' : 'shown'}`;
  if (!pages.some(page => page.hasNextPage)) {
    return <>{errors}{total ? <div className="pr-footer"><span>{shown}</span></div> : null}</>;
  }
  const loading = pages.some(page => page.loading);
  return (
    <>
      {errors}
      <div className="pr-footer">
        <span>{shown}</span>
        <button type="button" className="ws-btn ws-btn--sm pr-more-btn" data-act="page-more" disabled={loading} onClick={live ? () => live.pageMore() : undefined}>{loading ? 'Loading…' : `Load ${size} more`}</button>
      </div>
    </>
  );
}

/** A repository that could not be read, among others that could: one line, with Try again (prMultiErrorLineHtml). */
export function PrMultiErrorLine({ entry }: { entry: Pick<MultiEntry, 'tag' | 'data' | 'index'> }): ReactElement {
  const live = useListLive();
  return (
    <div className="pr-footer is-error">
      <span><PrRepoTag tag={entry.tag} />{` ${entry.data.error || 'The pull requests could not be read.'}`}</span>
      <button type="button" className="ws-btn ws-btn--sm" data-act="retry" data-repo={entry.index} onClick={live ? () => live.retry(entry.index) : undefined}>Try again</button>
    </div>
  );
}

/**
 * The list of several repositories: the search's line, a line per repository
 * that failed, the merged rows (each naming its repository), an empty line,
 * the footer (prMultiListHtml). `renderError` (PrError by default), for the case
 * where every repository failed.
 */
export function PrMultiList({ entries, merged, state, now = new Date(), deps, renderError = (data, entry) => <PrError data={data} entry={entry} /> }: {
  entries: readonly MultiEntry[];
  merged: MergedViews;
  state: { filter: PrFilter };
  now?: Date;
  deps: ListDeps;
  renderError?: (data: RepoData, entry: MultiEntry) => ReactNode;
}): ReactElement {
  const live = useListLive();
  const { filter } = state;
  const search = merged.search.terms.length ? merged.search : null;
  const read = entries.filter(entry => entry.data.open);
  const failed = entries.filter(entry => !entry.data.open && entry.data.error && !entry.data.loading);
  const reading = entries.some(entry => !entry.data.open && !failed.includes(entry));
  if (!read.length) {
    if (failed.length === entries.length) return <>{entries.map(entry => <Fragment key={entry.path}>{renderError(entry.data, entry)}</Fragment>)}</>;
    return <div className="git-loading"><span className="git-loading-dot"></span>Reading pull requests…</div>;
  }
  const parts: SearchPart[] = read.map(entry => ({ texts: entry.data.texts as Texts, candidates: merged.views.get(entry.path)?.candidates ?? [] }));
  const waitingForPage = prPageStates(filter).length > 0 && read.some(entry => !entry.data.page.loaded);
  const empty = prEmptyText(filter, { people: merged.people, search: search ? search.raw : '' });
  let rows: ReactNode = null;
  if (merged.rows.length) {
    rows = (
      <div className="pr-rows">
        {merged.rows.map(({ entry, pr, where }) => {
          const spec: RowProps = {
            pr, deps, expanded: entry.data.expanded.has(pr.number), repo: entry.data.open?.repo || null, now,
            titleEdit: titleEditOf(entry.data, pr), search, where, repoTag: entry.tag, repoIndex: entry.index,
          };
          return live ? live.renderRow(spec, entry.path) : <PrRow key={`${entry.path}#${pr.number}`} {...spec} />;
        })}
      </div>
    );
  } else if (!(waitingForPage || merged.unread || reading)) rows = <EmptyState text={empty} />;
  return (
    <>
      <PrSearchStatusFor view={merged} parts={parts} />
      {failed.map(entry => <PrMultiErrorLine key={entry.path} entry={entry} />)}
      {rows}
      {read.filter(entry => entry.data.open?.truncated).map(entry => (
        <div key={entry.path} className="pr-footer">{`Only the newest 1000 open pull requests of ${entry.tag?.name} are listed.`}</div>
      ))}
      <PrMultiFooter entries={entries} merged={merged} filter={filter} narrowed={merged.narrowed} />
    </>
  );
}
