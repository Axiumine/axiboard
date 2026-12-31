// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The Activity tab of a project page: what the agents did in the project, its tokens and cost, the signals of what could go
// better and the reviews of the harness, the sessions with their timelines, and a search in the actions. The tab reads again,
// quietly, when more of the past was read; what the user opened and typed stays when the page draws the tab again.
import { useCallback, useEffect, useMemo, useRef } from 'react';
import type { ReactElement } from 'react';
import { allSignals } from '../../../../shared/src/activity-text';
import type { ActivityOverview, ActivitySignal } from '../../../../shared/src/activity-types';
import type { PProject } from '../projects/types';
import { useTabState } from '../factory/tab-state';
import { ActivityBar } from './ActivityBar';
import { CostSection } from './CostSection';
import { LargestOutputs } from './LargestOutputs';
import { ReferencesSection } from './ReferencesSection';
import { NO_FILTER, filterOfSignal } from './filter';
import type { ActionFilter } from './filter';
import { sinceOf } from './period';
import type { Period } from './period';
import { SearchSection } from './SearchSection';
import { SessionsSection } from './SessionsSection';
import { ReviewsSection, SignalsSection } from './SignalsSection';
import { ToolsSection } from './ToolsSection';
import { useActivity } from './use-activity';
import { useActivitySettings } from './use-activity-settings';

const NONE: string[] = [];

/** What the tab says when there is nothing to show: more is coming while the past is read. */
function emptyText(period: Period, reading: boolean): string {
  if (reading) return 'Nothing yet. Sessions show here as the past ones are read.';
  return period === 'all' ? 'Nothing yet. The actions of the agents show here once a session of this project has run.' : 'Nothing in this period. Try a longer one.';
}

/** Brings a part of the tab into view. */
const reveal = (id: string): void => document.getElementById(id)?.scrollIntoView({ block: 'nearest' });

function Sections({ project, overview, period, round }: Readonly<{ project: PProject; overview: ActivityOverview; period: Period; round: number }>): ReactElement {
  const [filter, setFilter] = useTabState<ActionFilter>(project.id, 'filter', NO_FILTER);
  const [open, setOpen] = useTabState<string[]>(project.id, 'open', NONE);
  // The search keeps the period it was asked in until the user picks another: a start that moved with the clock would ask again at each draw.
  const since = useMemo(() => sinceOf(period), [period]);
  const { settings, tools, commands, usage, weeks, sessions, reviews, largest } = overview;
  const search = (next: ActionFilter): void => {
    setFilter(next);
    reveal('ac-search');
  };
  const openSession = (sessionId: string): void => {
    setOpen((before) => (before.includes(sessionId) ? before : [...before, sessionId]));
    reveal(`ac-session-${sessionId}`);
  };
  const pick = (signal: ActivitySignal): void => search(filterOfSignal(signal));
  return (
    <>
      {settings.review ? <SignalsSection signals={allSignals(overview)} onPick={pick} /> : null}
      {settings.review ? <ReviewsSection reviews={reviews} /> : null}
      {settings.cost && usage.length > 0 ? <CostSection usage={usage} weeks={weeks} /> : null}
      <ToolsSection tools={tools} showOutput={largest !== undefined} commands={commands} onTool={(tool) => search({ ...NO_FILTER, tool })} onCommand={(text) => search({ ...NO_FILTER, text })} />
      {largest === undefined || largest.length === 0 ? null : <LargestOutputs actions={largest} sessions={sessions} onOpenSession={openSession} />}
      <SessionsSection projectId={project.id} sessions={sessions} showCost={settings.cost} open={open} round={round} onToggle={(id) => setOpen((before) => (before.includes(id) ? before.filter((one) => one !== id) : [...before, id]))} />
      <SearchSection projectId={project.id} tools={tools} sessions={sessions} filter={filter} onFilter={setFilter} since={since} onOpenSession={openSession} round={round} />
    </>
  );
}

export function ActivityTab({ project, body, onLeave }: Readonly<{ project: PProject; body: HTMLElement; onLeave: () => void }>): ReactElement {
  const [period, setPeriod] = useTabState<Period>(project.id, 'period', 'month');
  const root = useRef<HTMLDivElement>(null);
  // Another tab drawn in the same body takes this one's elements out of the page, and leaves it running: it does nothing then.
  const isShown = useCallback(() => root.current?.isConnected === true, []);
  const { overview, error, refreshing, round, retry } = useActivity(project.id, period, isShown);
  const { settings } = useActivitySettings(project.id);
  // The body is the page's: the sheet pads it while this tab is in it.
  useEffect(() => {
    body.classList.add('ac-body');
    return () => body.classList.remove('ac-body');
  }, [body]);
  // The tab was turned off while it is open: the page goes back to the Overview.
  const hidden = settings !== null && !(settings.view && settings.index);
  useEffect(() => {
    if (!hidden) return undefined;
    // After this draw: the page draws the Overview at once, which React does not do inside another draw.
    const timer = setTimeout(() => {
      if (isShown()) onLeave();
    }, 0);
    return () => clearTimeout(timer);
  }, [hidden, isShown, onLeave]);

  const failed =
    error === null ? null : (
      <div className="ac-error" role="alert">
        {error}{' '}
        <button type="button" className="ac-link" onClick={retry}>
          Try again
        </button>
      </div>
    );
  if (overview === null)
    return (
      <div className="ac-root" ref={root}>
        {failed ?? <div className="ac-note">Loading the activity...</div>}
      </div>
    );
  const empty = overview.totals.actions === 0 && overview.sessions.length === 0;
  return (
    <div className="ac-root" ref={root}>
      {failed}
      <ActivityBar project={project} overview={overview} period={period} onPeriod={setPeriod} refreshing={refreshing} />
      <ReferencesSection projectId={project.id} />
      {empty ? <div className="ac-note">{emptyText(period, overview.progress !== null)}</div> : <Sections project={project} overview={overview} period={period} round={round} />}
    </div>
  );
}
