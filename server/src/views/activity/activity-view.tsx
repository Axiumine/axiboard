// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What the agents did in a project: the overview of a period, the sessions with their timelines, and the search.
import { ACTIVITY_VIEWS, PERIODS, offText, parseActivityView, parsePeriod, sinceOf, type ActivityPeriod, type ActivityView as Part, type PickedSignal } from '@axiboard/shared/activity-rows';
import type { ActivityOverview, ActivitySignal } from '@axiboard/shared/activity-types';
import { useState, type ReactNode } from 'react';
import { accepted } from '../../ui/attempt';
import type { ViewProps, ViewTarget } from '../../ui/contract';
import { useKeys, useLoaded } from '../../ui/hooks';
import { Message } from '../../ui/state';
import { Tabs } from '../../ui/tabs';
import { PERIOD_TEXT } from './model';
import { OverviewTab } from './overview-tab';
import { SearchTab } from './search-tab';
import { SessionsTab } from './sessions-tab';

const TABS = ACTIVITY_VIEWS.map(({ key, label }) => ({ id: key, title: label }));

/** What another view asks to see first: a signal's actions, a session's timeline, or one of the three parts. */
function useWhere(target: ViewTarget) {
  const asked = target.focusOn ?? {};
  const signal = asked['kind'] && asked['subject'] ? { kind: asked['kind'] as ActivitySignal['kind'], subject: asked['subject'] } : null;
  const [part, setPart] = useState<Part>(signal ? 'search' : parseActivityView(asked['session'] ? 'sessions' : asked['view']));
  const [period, setPeriod] = useState<ActivityPeriod>(parsePeriod(asked['period']));
  const [session, setSession] = useState<string | null>(asked['session'] ?? null);
  const [picked, setPicked] = useState<PickedSignal | null>(signal);
  const open = (sessionId: string | null): void => {
    setSession(sessionId);
    if (sessionId) setPart('sessions');
  };
  const pick = (next: PickedSignal | null): void => {
    setPicked(next);
    setPart('search');
  };
  return { part, setPart, period, setPeriod, session, open, signal: picked, pick };
}

type Where = ReturnType<typeof useWhere>;

interface PartProps {
  readonly projectId: string;
  readonly overview: ActivityOverview;
  readonly where: Where;
  readonly focused: boolean;
  readonly reload: () => void;
}

function Shown({ projectId, overview, where, focused, reload }: PartProps): ReactNode {
  if (where.part === 'sessions') return <SessionsTab projectId={projectId} overview={overview} focused={focused} openId={where.session} onOpen={where.open} />;
  if (where.part === 'search') return <SearchTab projectId={projectId} period={where.period} focused={focused} signal={where.signal} onSignal={where.pick} onSession={where.open} />;
  return <OverviewTab projectId={projectId} period={where.period} overview={overview} focused={focused} onSignal={where.pick} reload={reload} />;
}

function Activity({ target, focused }: ViewProps): ReactNode {
  const projectId = target.projectId ?? '';
  const where = useWhere(target);
  const { period } = where;
  const overview = useLoaded(
    `activity:${projectId}:${period}`,
    async (link) => {
      const since = sinceOf(period, Date.now());
      return accepted(await link.request('get-activity', projectId, since ? { since } : {}));
    },
    ['activity-changed'],
  );
  const nextPeriod = PERIODS[(PERIODS.findIndex(({ key }) => key === period) + 1) % PERIODS.length]?.key ?? period;
  useKeys(focused, [{ key: 'p', label: 'period', run: () => where.setPeriod(nextPeriod) }]);
  const off = overview.data ? offText(overview.data.settings) : null;
  return (
    <box flexDirection="column" flexGrow={1}>
      <Tabs tabs={TABS} active={where.part} onChange={(id) => where.setPart(parseActivityView(id))} focused={focused && !where.session} />
      <Message text={`Period: ${PERIOD_TEXT[period]}`} />
      {overview.error ? <Message text={`Error: ${overview.error}`} tone="danger" /> : null}
      {!overview.data && overview.loading ? <Message text="Loading…" /> : null}
      {off ? <Message text={off} /> : null}
      {overview.data && !off ? <Shown projectId={projectId} overview={overview.data} where={where} focused={focused} reload={overview.reload} /> : null}
    </box>
  );
}

/** A view that is asked to show something else starts over with it. */
export function ActivityView(props: ViewProps): ReactNode {
  return <Activity key={JSON.stringify(props.target)} {...props} />;
}
