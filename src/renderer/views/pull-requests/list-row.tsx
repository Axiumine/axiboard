// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// A row of the Pull Requests list and its pieces: the badges, the link tools,
// the title edit and the repository tag. list.tsx gives them to the rest of the app.
import { elementOf } from '../../ui/event-target';
import { useEffect, useRef, useState, type KeyboardEvent, type MouseEvent, type ReactElement, type ReactNode } from 'react';
import { usePainter } from '../../theme/react';
import type { Icons } from './commits-checks-helpers';
import { Fresh } from './paint-stamp';
import { Marked } from './search-marked';
import type { ListDeps, RowLive, RowProps, SearchLike, TitleEdit, WhereLike } from './list';
import { PR_ICONS, PR_STATE_LABELS, plural, prMergeBlock, prRowMenuItems, prStatus, prWebUrl, prWhenText, type LinkLive, type PrRepo, type PullRequest, type RepoTag } from './list-helpers';

const svg = (icons: Icons, name: string, size: number): string => icons[name]?.(size) ?? '';

export function Html({ tag: Tag, className, html, ...rest }: Readonly<{ tag: 'span' | 'button'; className?: string; html: string } & Record<string, unknown>>): ReactElement {
  // nosemgrep: typescript.react.security.audit.react-dangerouslysetinnerhtml.react-dangerouslysetinnerhtml -- every caller passes the app's own SVG and fixed markup, never text from outside
  return <Tag className={className} {...rest} dangerouslySetInnerHTML={{ __html: html }} />;
}

type Badge = [kind: string, text: string];

/** What the merge, the review and the checks of an open pull request say. */
function openBadges(pr: PullRequest): Badge[] {
  const badges: Badge[] = [];
  if (pr.mergeable === 'CONFLICTING') badges.push(['conflict', 'Conflicts']);
  if (pr.reviewDecision === 'APPROVED') badges.push(['approved', 'Approved']);
  else if (pr.reviewDecision === 'CHANGES_REQUESTED') badges.push(['changes', 'Changes requested']);
  if (pr.checks === 'SUCCESS') badges.push(['checks-ok', 'Checks passed']);
  else if (pr.checks === 'FAILURE' || pr.checks === 'ERROR') badges.push(['checks-fail', 'Checks failed']);
  else if (pr.checks === 'PENDING' || pr.checks === 'EXPECTED') badges.push(['checks-wait', 'Checks running']);
  return badges;
}

/** A row's badges: draft, conflicts, the review and the checks (prBadgesHtml). */
export function PrBadges({ pr }: Readonly<{ pr: PullRequest }>): ReactElement | null {
  const badges: Badge[] = [];
  if (prStatus(pr) === 'draft') badges.push(['draft', 'Draft']);
  if (pr.state === 'OPEN') badges.push(...openBadges(pr));
  if (!badges.length) return null;
  return (
    <>
      {badges.map(([kind, text]) => (
        <span key={kind} className={`pr-badge pr-badge--${kind}`}>
          {text}
        </span>
      ))}
    </>
  );
}

type CopyToolProps = Readonly<{ pr: Pick<PullRequest, 'number'>; url: string; icons: Icons; live: LinkLive | undefined }>;

/** Copy the address: the button shows a check for a moment (the legacy view swapped its icon and its class). */
function CopyTool(props: CopyToolProps): ReactElement {
  return (
    <Fresh>
      <CopyToolButton {...props} />
    </Fresh>
  );
}

function CopyToolButton({ pr, url, icons, live }: CopyToolProps): ReactElement {
  const [done, setDone] = useState(false);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(
    () => () => {
      if (timer.current) clearTimeout(timer.current);
    },
    [],
  );
  const copy = live
    ? (event: MouseEvent<HTMLButtonElement>): void => {
        event.stopPropagation();
        live.copyUrl();
        if (timer.current) clearTimeout(timer.current);
        setDone(true);
        timer.current = setTimeout(() => {
          timer.current = null;
          setDone(false);
        }, 1200);
      }
    : undefined;
  return <Html tag="button" type="button" className={`ws-btn ws-btn--sm ws-btn--icon${done ? ' is-done' : ''}`} data-act="copy-url" title={`Copy the address: ${url}`} aria-label={`Copy the address: ${url} (#${pr.number})`} html={svg(icons, done ? 'check' : 'link', 13)} onClick={copy} />;
}

type PrLinkToolsProps = Readonly<{ pr: Pick<PullRequest, 'number' | 'url'>; icons: Icons; live?: LinkLive; noun?: string }>;

/**
 * The icons before Merge, on every pull request with a web address: Copy the
 * address, Open here (https only), Open in a window of its own (https only),
 * Open in the browser (prLinkToolsHtml). The Issues view shows them too, with its own `noun`.
 */
export function PrLinkTools({ pr, icons, live, noun = 'Pull request' }: PrLinkToolsProps): ReactElement | null {
  const url = prWebUrl(pr);
  if (!url) return null;
  const inside = /^https:\/\//i.test(url);
  const tool = (act: string, label: string, icon: string, run?: () => void): ReactElement => (
    <Html
      key={act}
      tag="button"
      type="button"
      className="ws-btn ws-btn--sm ws-btn--icon"
      data-act={act}
      title={label}
      aria-label={`${label} (#${pr.number})`}
      html={icon}
      onClick={
        live && run
          ? (event: MouseEvent<HTMLButtonElement>) => {
              event.stopPropagation();
              run();
            }
          : undefined
      }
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

type PrTitleEditProps = Readonly<{ pr: Pick<PullRequest, 'number'>; edit: TitleEdit; icons: Icons; live?: RowLive }>;

/** The title being edited in place: the field, and the pencil turned into Save (prTitleEditHtml). */
export function PrTitleEdit(props: PrTitleEditProps): ReactElement {
  // The field is a new one at every paint of the row, with the text the row was painted with.
  return (
    <Fresh>
      <PrTitleEditField {...props} />
    </Fresh>
  );
}

/** Enter saves the title, Escape leaves it as it was. */
const titleKeys =
  (live: RowLive) =>
  (event: KeyboardEvent<HTMLInputElement>): void => {
    if (event.key === 'Enter' && !event.nativeEvent.isComposing) {
      event.preventDefault();
      live.saveTitle();
    } else if (event.key === 'Escape') {
      event.preventDefault();
      event.stopPropagation();
      live.cancelTitle();
    }
  };

function PrTitleEditField({ pr, edit, icons, live }: PrTitleEditProps): ReactElement {
  const off = !!edit.busy;
  const saveIcon = edit.busy ? '<span class="gg-dialog-spinner" aria-hidden="true"></span>' : svg(icons, 'check', 12);
  return (
    <span className="pr-title-edit">
      <input
        type="text"
        className="pr-title-input"
        defaultValue={edit.text ?? ''}
        maxLength={256}
        spellCheck={true}
        aria-label={`Title of #${pr.number}`}
        title="Enter saves, Esc cancels"
        disabled={off}
        onClick={live ? (event) => event.stopPropagation() : undefined}
        onInput={live ? (event) => live.titleInput(event.currentTarget.value) : undefined}
        onKeyDown={live ? titleKeys(live) : undefined}
      />
      <Html
        tag="button"
        type="button"
        className="ws-btn ws-btn--sm ws-btn--primary pr-title-save"
        data-act="title-save"
        disabled={off}
        html={`${saveIcon}<span>Save</span>`}
        // The button keeps the field's focus, so the row is not painted again under the click.
        onMouseDown={live ? (event: MouseEvent<HTMLButtonElement>) => event.preventDefault() : undefined}
        onClick={
          live
            ? (event: MouseEvent<HTMLButtonElement>) => {
                event.stopPropagation();
                live.saveTitle();
              }
            : undefined
        }
      />
      {edit.error ? (
        <span className="pr-title-error" role="alert">
          {edit.error}
        </span>
      ) : null}
    </span>
  );
}

/** The repository's name in its color, after a number, when several repositories share the list (prRepoTagHtml). */
export function PrRepoTag({ tag }: Readonly<{ tag: RepoTag }>): ReactElement | null {
  const painter = usePainter();
  if (!tag || !tag.name) return null;
  const style = tag.color ? painter.style({ '--repo-color': tag.color }) : undefined;
  return (
    <span className="pr-repo" style={style} title={tag.title || tag.name}>
      {tag.name}
    </span>
  );
}

/** The search, when its words are to be marked on the row. */
const markedSearch = (search: SearchLike | null | undefined, deps: ListDeps): SearchLike | null => (search && search.terms.length && deps.markHtml ? search : null);

type RowTitleProps = Readonly<{ pr: PullRequest; icons: Icons; marked: SearchLike | null; live: RowLive | undefined }>;

/** The title, the search's words marked in it, and the pencil that edits it. */
function RowTitle({ pr, icons, marked, live }: RowTitleProps): ReactElement {
  return (
    <>
      {marked ? (
        <span className="pr-title">
          <Marked text={pr.title} search={marked} />
        </span>
      ) : (
        <span className="pr-title">{pr.title}</span>
      )}
      {pr.viewerCanUpdate ? (
        <Html
          tag="button"
          type="button"
          className="pr-title-pencil"
          data-act="title-edit"
          title="Edit title"
          aria-label={`Edit the title of #${pr.number}`}
          html={svg(icons, 'pencil', 12)}
          onClick={
            live
              ? (event: MouseEvent<HTMLButtonElement>) => {
                  event.stopPropagation();
                  live.editTitle();
                }
              : undefined
          }
        />
      ) : null}
    </>
  );
}

/** The files the search found its words in, by name, the first 12. */
function foundFiles(files: readonly string[]): string {
  if (!files.length) return '';
  return `Files: ${files.slice(0, 12).join(', ')}${files.length > 12 ? '…' : ''}`;
}

/** Where the search found its words beyond the title: the files by name in the tooltip. */
function RowFound({ searching, where, deps }: Readonly<{ searching: boolean; where: WhereLike | null | undefined; deps: ListDeps }>): ReactElement | null {
  const found = searching && where && deps.whereText ? deps.whereText(where) : '';
  const foundTip = found && where ? foundFiles(where.files) : '';
  return found ? <span className="pr-found" title={foundTip || undefined}>{`Found in ${found}`}</span> : null;
}

type RowMetaProps = Readonly<{ pr: PullRequest; now: Date | undefined; repoTag: RepoTag; children: ReactNode }>;

/** The line under the title: number, repository, when and who, branches and changes. */
function RowMeta({ pr, now = new Date(), repoTag, children }: RowMetaProps): ReactElement {
  const branches = `${pr.head} → ${pr.base}`;
  return (
    <div className="pr-meta">
      <span className="pr-number">#{pr.number}</span>
      <PrRepoTag tag={repoTag} />
      <span>{`${prWhenText(pr, now)} by ${pr.author}`}</span>
      <span className="pr-branches mono" title={branches}>
        {branches}
      </span>
      <span className="pr-stats mono">
        <span className="pr-add">{`+${pr.additions || 0}`}</span> <span className="pr-del">{`−${pr.deletions || 0}`}</span>
      </span>
      <span>{plural(pr.changedFiles || 0, 'file')}</span>
      {children}
    </div>
  );
}

type RowActionsProps = Readonly<{ pr: PullRequest; icons: Icons; repo: PrRepo | null | undefined; live: RowLive | undefined }>;

/** The link tools, Merge on an open pull request, and "…". */
function RowActions({ pr, icons, repo = null, live }: RowActionsProps): ReactElement {
  const block = prMergeBlock(pr, repo);
  const hasMenu = prRowMenuItems(pr, repo, icons).length > 0;
  return (
    <div className="pr-actions">
      <PrLinkTools pr={pr} icons={icons} {...(live ? { live } : {})} />
      {pr.state === 'OPEN' ? (
        <span className="pr-merge-wrap" title={block || undefined}>
          <Html
            tag="button"
            type="button"
            className="ws-btn ws-btn--sm ws-btn--primary pr-merge-btn"
            data-act="merge"
            disabled={!!block}
            html={`${PR_ICONS.merged(12)}<span>Merge</span>`}
            onClick={
              live
                ? (event: MouseEvent<HTMLButtonElement>) => {
                    event.stopPropagation();
                    live.merge();
                  }
                : undefined
            }
          />
        </span>
      ) : null}
      {hasMenu ? (
        <Html
          tag="button"
          type="button"
          className="ws-btn ws-btn--sm ws-btn--icon"
          data-act="more"
          title="More actions"
          aria-label={`More actions for #${pr.number}`}
          html={svg(icons, 'dots', 13)}
          onClick={
            live
              ? (event: MouseEvent<HTMLButtonElement>) => {
                  event.stopPropagation();
                  live.more(event.currentTarget);
                }
              : undefined
          }
        />
      ) : null}
    </div>
  );
}

/** A click on the row, but not on its tools, opens or closes it; so do Enter and Space on the row itself. */
function rowHandlers(live: RowLive | undefined): { onClick?: (event: MouseEvent<HTMLDivElement>) => void; onKeyDown?: (event: KeyboardEvent<HTMLDivElement>) => void } {
  if (!live) return {};
  return {
    onClick: (event) => {
      if (elementOf(event.target)?.closest('[data-act="merge"], [data-act="more"], .pr-link-tools, .pr-merge-wrap, .pr-title-edit, [data-act="title-edit"]')) return;
      live.toggle();
    },
    onKeyDown: (event) => {
      if (event.target !== event.currentTarget || (event.key !== 'Enter' && event.key !== ' ')) return;
      event.preventDefault();
      live.toggle();
    },
  };
}

/** One row (prRowHtml). `repoTag` and `repoIndex` are set only when several repositories are shown. */
export function PrRow({ pr, deps, expanded = false, repo, now, titleEdit, search, where, repoTag, repoIndex, live, itemRef, detail }: Readonly<RowProps>): ReactElement {
  const { icons } = deps;
  const status = prStatus(pr);
  const marked = markedSearch(search, deps);
  const editLive = live ? { live } : {};
  return (
    <div className={`pr-item${expanded ? ' open' : ''}`} data-pr={pr.number} data-repo={repoIndex == null ? undefined : repoIndex} ref={itemRef}>
      <div className="pr-row" data-act="toggle" role="button" tabIndex={0} aria-expanded={expanded} {...rowHandlers(live)}>
        <Html tag="span" className="pr-chevron" html={svg(icons, 'chevronRight', 10)} />
        <Html tag="span" className={`pr-state pr-state--${status}`} title={PR_STATE_LABELS[status]} html={PR_ICONS[status](15)} />
        <div className="pr-main">
          <div className="pr-line">
            {titleEdit ? <PrTitleEdit pr={pr} edit={titleEdit} icons={icons} {...editLive} /> : <RowTitle pr={pr} icons={icons} marked={marked} live={live} />}
            <PrBadges pr={pr} />
          </div>
          <RowMeta pr={pr} now={now} repoTag={repoTag}>
            <RowFound searching={!!marked} where={where} deps={deps} />
          </RowMeta>
        </div>
        <RowActions pr={pr} icons={icons} repo={repo} live={live} />
      </div>
      <div className="pr-detail" data-detail={pr.number} hidden={!expanded}>
        {detail}
      </div>
    </div>
  );
}
