// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The list of workflow runs: its count, the runs and its pages.
import type * as React from 'react';
import * as AM from '../../../../../shared/src/actions-model';
import { pageDeps } from '../page-deps';
import { ACT_ICONS, PICONS } from './icons';
import { StateIcon } from './state-icon';
import { ErrorBlock, Loading } from './states';
import type { Entry, RepoData, Run, RunsAnswer } from './types';

const plural = (n: number, word: string): string => {
  const many = `${word}s`;
  return `${n} ${n === 1 ? word : many}`;
};

function relative(iso: string | null | undefined, now: Date): string {
  return pageDeps.prRelative(iso, now);
}

/** The text of the search box looks through the runs of the page shown. */
function matchedText(runs: Run[], text: string): string {
  const shown = runs.filter((run) => AM.matchesText(run, text)).length;
  return `${shown} of this page's ${plural(runs.length, 'run')} match "${text}"`;
}

function totalText(total: number, filtered: boolean): string {
  const count = total > 2500 ? '2,500+' : total.toLocaleString('en-US');
  const result = filtered ? ' result' : '';
  const s = total === 1 ? '' : 's';
  return `${count} workflow run${result}${s}`;
}

/** What the list says under the filters: "123 workflow runs", or "4 workflow run results" with a filter. */
export function countText(data: RepoData, entry: Entry<RunsAnswer> | undefined): string {
  const parsed = AM.parseQuery(data.query) as Record<string, string | undefined>;
  const { text } = parsed;
  if (text) return matchedText(entry?.data?.runs || [], text);
  const filtered = Object.keys(parsed).some((k) => k !== 'text' && parsed[k]);
  return totalText(entry?.data?.total || 0, filtered);
}

export function runMetaText(run: Run): string {
  return `${run.workflow} #${run.number}: ${AM.triggerText(run)}`;
}

function durationText(run: Run, now: number): string {
  const state = AM.runState(run.status, run.conclusion);
  if (state.bucket === 'queued' || state.bucket === 'waiting') return state.label;
  const text = AM.formatDuration(AM.runDuration(run, now));
  if (state.bucket !== 'running') return text;
  return text ? `${text}…` : 'In progress';
}

export function RunRow({ run, now }: Readonly<{ run: Run; now: Date }>): React.ReactElement {
  const state = AM.runState(run.status, run.conclusion);
  const branch =
    run.branch && run.event !== 'merge_group' ? (
      <span className="act-branch" title={run.headRepository && run.fromFork ? `${run.headRepository}:${run.branch}` : run.branch}>
        {run.fromFork && run.headRepository ? `${run.headRepository.split('/')[0]}:${run.branch}` : run.branch}
      </span>
    ) : null;
  return (
    <div className="act-run" role="listitem" data-act="open-run" data-id={String(run.id)} tabIndex={0} aria-label={`${state.a11y}: ${run.title}`}>
      <StateIcon state={state} size={15} />
      <div className="act-run-text">
        <div className="act-run-title">{run.title || run.workflow}</div>
        <div className="act-run-meta">{runMetaText(run)}</div>
      </div>
      <div className="act-run-branch">{branch}</div>
      <div className="act-run-when">
        <span title={run.createdAt || ''}>
          {ACT_ICONS.calendar(11)}
          {relative(run.createdAt, now)}
        </span>
        <span>
          {ACT_ICONS.timer(11)}
          {durationText(run, now.getTime())}
        </span>
      </div>
      <button type="button" className="ws-btn ws-btn--sm ws-btn--icon act-run-more" data-act="run-menu" data-id={String(run.id)} title={`More actions for workflow run ${run.number}`} aria-label={`More actions for workflow run ${run.number}`}>
        {PICONS.dots(13)}
      </button>
    </div>
  );
}

function RunsHead({ data, entry }: Readonly<{ data: RepoData; entry: Entry<RunsAnswer> }>): React.ReactElement {
  return (
    <div className="act-count">
      <span>{countText(data, entry)}</span>
      {data.query.trim() ? (
        <button type="button" className="act-link" data-act="clear-filter">
          Clear filter
        </button>
      ) : null}
      <span className="act-auto" title="The list reads GitHub again every 30 seconds while it is on screen">
        Auto-refresh: 30s
      </span>
    </div>
  );
}

function Pager({ pageNo, pages }: Readonly<{ pageNo: number; pages: number }>): React.ReactElement {
  return (
    <div className="act-pager">
      <button type="button" className="ws-btn ws-btn--sm" data-act="page-prev" disabled={pageNo <= 1}>
        Previous
      </button>
      <span>
        Page {pageNo} of {pages > 999 ? '1000+' : pages}
      </span>
      <button type="button" className="ws-btn ws-btn--sm" data-act="page-next" disabled={pageNo >= pages}>
        Next
      </button>
    </div>
  );
}

/** What stands in for the list when there are no runs to show. */
function emptyText(notice: string | undefined, shown: number, query: string): string | null {
  if (notice) return notice;
  if (shown) return null;
  return query.trim() ? 'No results matched your search.' : 'There are no workflow runs yet.';
}

export function RunsList({ data, entry }: Readonly<{ data: RepoData; entry: Entry<RunsAnswer> | undefined }>): React.ReactElement {
  if (!entry || (!entry.data && entry.loading)) return <Loading text="Reading workflow runs…" />;
  if (!entry.data && entry.error) return <ErrorBlock entry={entry} what="The workflow runs" />;
  const now = new Date();
  const answer = entry.data || { runs: [], total: 0 };
  const parsed = AM.parseQuery(data.query);
  const runs = answer.runs.filter((run) => AM.matchesText(run, parsed.text));
  const pages = Math.max(1, Math.ceil(Math.min(answer.total || 0, 1000 * 25) / 25));
  const head = <RunsHead data={data} entry={entry} />;
  const empty = emptyText(answer.notice, runs.length, data.query);
  if (empty)
    return (
      <>
        {head}
        <div className="act-empty-list">{empty}</div>
      </>
    );
  return (
    <>
      {head}
      <div className="act-runs" role="list">
        {runs.map((run) => (
          <RunRow key={run.id} run={run} now={now} />
        ))}
      </div>
      {pages > 1 ? <Pager pageNo={data.pageNo} pages={pages} /> : null}
    </>
  );
}
