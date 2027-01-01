// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The parts of the History's rows that only draw what they are given: the graph's clip, the Repository cell,
// the ref pills and the tooltips a hover gives them. table.tsx reads the tab and hands these what they show.
import { useState } from 'react';
import type { ReactElement } from 'react';
import { usePainter } from '../../theme/react';
import { Icon } from '../../ui/Icon';
import type { GgPillOptions, GgRefEntry, GgRemoteRef, GgRow, GgState } from './types';
import { GitGraphAvatar } from './avatar';
import { gitGraphAvatarUrlFor } from './table-holds';
import { repoColorStyle } from './view-values';
import { pairedRemote } from '../../../../shared/src/git-graph-rows';

/** The graph's SVG (gitGraphRenderGraphSvg) beside the rows, clipped to their height. */
export function GitGraphClip({ height, svg }: Readonly<{ height: string | number; svg: string }>) {
  const painter = usePainter();
  // nosemgrep: typescript.react.security.audit.react-dangerouslysetinnerhtml.react-dangerouslysetinnerhtml -- the SVG holds numbers and escaped palette colours; the painter escapes each colour it rewrites
  return <div className="gg-graph-clip" style={{ height }} dangerouslySetInnerHTML={{ __html: painter.markup(svg) }} />;
}

/** What the Repository column shows of one repository. */
export interface GgRepoMeta {
  name: string;
  color: string;
  title: string;
}

/** Which optional columns the rows draw (and, with several repositories, their names). */
export interface GgShowCols {
  date?: boolean | undefined;
  author?: boolean | undefined;
  commit?: boolean | undefined;
  repoMeta?: Record<string, GgRepoMeta>;
}

/** A row's repository, by name: long names are cut, the color is what tells the repositories apart. */
export function GitGraphRepoCell({ meta }: Readonly<{ meta: GgRepoMeta | null | undefined }>) {
  const painter = usePainter();
  if (!meta) return <div className="gg-cell gg-cell-repo"></div>;
  const style = meta.color ? painter.style(repoColorStyle(meta.color)) : undefined;
  return (
    <div className="gg-cell gg-cell-repo" title={meta.title || meta.name} style={style}>
      {meta.name}
    </div>
  );
}

/** The elements of a row that took the commit's tooltip by a hover since the tab was drawn (gitGraphShowTooltip). */
export interface GgHover {
  hovered: (key: string) => boolean;
  enter: (key: string) => void;
}

export function useHoverTitles(draw: number | undefined): GgHover | null {
  const [hover, setHover] = useState<{ draw: number; keys: ReadonlySet<string> }>({ draw: -1, keys: new Set() });
  if (draw === undefined) return null;
  return {
    hovered: (key) => hover.draw === draw && hover.keys.has(key),
    enter: (key) =>
      setHover((prev) => {
        if (prev.draw === draw && prev.keys.has(key)) return prev;
        const keys = new Set(prev.draw === draw ? prev.keys : []);
        keys.add(key);
        return { draw, keys };
      }),
  };
}

/** What a hover shows over a row, a ref pill or a stash badge (gitGraphShowTooltip). */
export function gitGraphTooltipText(row: GgRow): string {
  return row.isHead ? 'HEAD — the currently checked-out commit' : row.subject || '';
}

export interface GgRefPillsProps {
  commit: GgRow;
  opts?: GgPillOptions;
  /** In a drawn row: a hover gives the pill the commit's tooltip (`tooltip`) until the next draw. */
  hover?: GgHover | null;
  tooltip?: string;
}

/** What the pills take from the tab: a ref's name (render.ts) and an icon's markup. */
export interface GgPillParts {
  refName: (entry: GgRefEntry) => string | null | undefined;
  icon: (name: string, size: number) => string;
}

/** The pills being built of one commit: each is keyed by its place. */
interface GgPills {
  out: ReactElement[];
  hash: string;
  parts: GgPillParts;
  titleOf: (name: string) => string;
  enter: (key: number) => (() => void) | undefined;
}

/** A local branch, and beside it the remote branch of the same name when the two are combined (returned). */
function pushHead(pills: GgPills, name: string, isHead: boolean, matchingRemote: GgRemoteRef | null | undefined): void {
  const { out, hash, parts, titleOf, enter } = pills;
  out.push(
    <span key={out.length} className={`gg-pill gg-pill-local${isHead ? ' gg-pill-head' : ''}`} data-gg-kind="branch" data-gg-ref-name={name} data-gg-hash={hash} data-gg-ref-type={matchingRemote ? 'local' : undefined} title={titleOf(name)} onMouseEnter={enter(out.length)}>
      <Icon svg={parts.icon('branch', 9)} />
      <span>{name}</span>
    </span>,
  );
  if (!matchingRemote) return;
  out.push(
    <span
      key={out.length}
      className="gg-pill gg-pill-remote gg-pill-combined"
      data-gg-kind="remote-branch"
      data-gg-ref-name={matchingRemote.name}
      data-gg-remote={matchingRemote.remote}
      data-gg-ref-type="remote"
      data-gg-hash={hash}
      title={titleOf(`${matchingRemote.remote}/${matchingRemote.name}`)}
      onMouseEnter={enter(out.length)}
    >
      <span>{matchingRemote.remote}</span>
    </span>,
  );
}

/** Whether a branch of the commit is the checked-out one (the name of that one, when it is known, says which). */
const isHeadBranch = (commit: GgRow, name: string, headBranchName: string | null | undefined): boolean => !!commit.isHead && (headBranchName ? name === headBranchName : true);

/** The local branches; gives the remote branches that are drawn with them. */
function pushHeads(pills: GgPills, commit: GgRow, opts: GgPillOptions): Set<string> {
  const combine = opts.combineLocalAndRemote !== false;
  const remotes = commit.refs?.remotes || [];
  const usedRemotes = new Set<string>();
  for (const headEntry of commit.refs?.heads || []) {
    const name = pills.parts.refName(headEntry);
    if (!name) continue;
    const matchingRemote = combine ? pairedRemote(remotes, name, usedRemotes) : null;
    if (matchingRemote) usedRemotes.add(`${matchingRemote.remote}/${matchingRemote.name}`);
    pushHead(pills, name, isHeadBranch(commit, name, opts.headBranchName), matchingRemote);
  }
  return usedRemotes;
}

function pushRemotes(pills: GgPills, commit: GgRow, usedRemotes: ReadonlySet<string>): void {
  const { out, hash, titleOf, enter } = pills;
  for (const remote of commit.refs?.remotes || []) {
    if (usedRemotes.has(`${remote.remote}/${remote.name}`)) continue;
    out.push(
      <span key={out.length} className="gg-pill gg-pill-remote" data-gg-kind="remote-branch" data-gg-ref-name={remote.name} data-gg-remote={remote.remote} data-gg-hash={hash} title={titleOf(`${remote.remote}/${remote.name}`)} onMouseEnter={enter(out.length)}>
        <span>{`${remote.remote}/${remote.name}`}</span>
      </span>,
    );
  }
}

function pushTags(pills: GgPills, commit: GgRow): void {
  const { out, hash, parts, titleOf, enter } = pills;
  for (const tagEntry of commit.refs?.tags || []) {
    const name = parts.refName(tagEntry);
    if (!name) continue;
    out.push(
      <span key={out.length} className="gg-pill gg-pill-tag" data-gg-kind="tag" data-gg-ref-name={name} data-gg-hash={hash} title={titleOf(name)} onMouseEnter={enter(out.length)}>
        <Icon svg={parts.icon('tag', 9)} />
        <span>{name}</span>
      </span>,
    );
  }
}

/**
 * A commit's ref pills (render.ts's gitGraphRenderRefPills as elements): its
 * local branches (each with the remote branch of the same name beside it when
 * local and remote are combined), the other remote branches, then its tags.
 */
export function gitGraphRefPillElements({ commit, opts = {}, hover = null, tooltip = '' }: GgRefPillsProps, parts: GgPillParts): ReactElement[] {
  const out: ReactElement[] = [];
  const pills: GgPills = {
    out,
    hash: commit.hash,
    parts,
    titleOf: (name) => (hover && hover.hovered(`pill:${out.length}`) ? tooltip : name),
    enter: (key) => (hover ? () => hover.enter(`pill:${key}`) : undefined),
  };
  const usedRemotes = pushHeads(pills, commit, opts);
  pushRemotes(pills, commit, usedRemotes);
  pushTags(pills, commit);
  return out;
}

/** A row's author: its avatar (when the row's repository shows avatars) and name; '*' for the working tree. */
export function GitGraphRowAuthor({ row, state, kind, avatar }: Readonly<{ row: GgRow; state: GgState; kind: string; avatar: boolean }>) {
  if (kind === 'uncommitted') return <div className="gg-cell gg-cell-author">*</div>;
  if (!avatar) return <div className="gg-cell gg-cell-author">{row.authorName || ''}</div>;
  return (
    <div className="gg-cell gg-cell-author">
      <GitGraphAvatar email={row.authorEmail} url={gitGraphAvatarUrlFor(state, row.authorEmail)} source={state} />
      {row.authorName || ''}
    </div>
  );
}

/** A stash row's badge: its ref. */
export function GitGraphStashBadge({ row, hover, tooltip }: Readonly<{ row: GgRow; hover: GgHover | null; tooltip: string }>) {
  return (
    <span className="gg-stash-badge" data-gg-kind="stash" data-gg-hash={row.hash} title={hover && hover.hovered('stash') ? tooltip : 'Stash'} onMouseEnter={hover ? () => hover.enter('stash') : undefined}>
      {row.stashRef ?? `stash@{${row.stashIndex}}`}
    </span>
  );
}
