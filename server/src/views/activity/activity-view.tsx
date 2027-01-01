// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What the agents did in a project: the overview of a period, the sessions with their timelines, and the search.
import { ACTIVITY_VIEWS, offText, parseActivityView, parsePeriod, sinceOf, type ActivityPeriod, type ActivityView as Part, type PickedSignal } from '@axiboard/shared/activity-rows';
import type { ActivityOverview, SignalKind } from '@axiboard/shared/activity-types';
import { useState, type ReactNode } from 'react';
import { accepted, attempt } from '../../ui/attempt';
import type { ViewProps, ViewTarget } from '../../ui/contract';
import { useKeys, useLoaded, useShell } from '../../ui/hooks';
import { Message } from '../../ui/state';
import { Tabs } from '../../ui/tabs';
import { changeSetting } from './changes';
import { PERIOD_TEXT } from './model';
import { OverviewTab } from './overview-tab';
import { References } from './references';
import { SearchTab, type Found } from './search-tab';
import { SessionsTab } from './sessions-tab';
import { projectOf } from '../../ui/target';

const KINDS: readonly SignalKind[] = ['repeated-command', 'failing-tool', 'retried', 'throwaway-script', 'reread-file', 'large-output'];
const NEXT_PERIOD: Readonly<Record<ActivityPeriod, ActivityPeriod>> = { '7': '30', '30': 'all', all: '7' };
const TABS = ACTIVITY_VIEWS.map(({ key, label }) => ({ id: key, title: label }));
const NOTHING: Found = { text: '', tool: '' };

function signalAsked(asked: Readonly<Record<string, string>>): PickedSignal | null {
  const kind = KINDS.find((one) => one === asked['kind']);
  return kind && asked['subject'] ? { kind, subject: asked['subject'] } : null;
}

function partAsked(asked: Readonly<Record<string, string>>, hasSignal: boolean): Part {
  if (hasSignal) return 'search';
  return asked['session'] ? 'sessions' : parseActivityView(asked['view']);
}

/** What another view asks to see first: a signal's actions, a session's timeline, or one of the three parts. */
function useWhere(target: ViewTarget) {
  const asked = target.focusOn ?? {};
  const signal = signalAsked(asked);
  const [part, setPart] = useState<Part>(() => partAsked(asked, signal !== null));
  const [period, setPeriod] = useState<ActivityPeriod>(parsePeriod(asked['period']));
  const [session, setSession] = useState<string | null>(asked['session'] ?? null);
  const [picked, setPicked] = useState<PickedSignal | null>(signal);
  const [found, setFound] = useState<Found>(NOTHING);
  const open = (sessionId: string | null): void => {
    setSession(sessionId);
    if (sessionId) setPart('sessions');
  };
  const pick = (next: PickedSignal | null): void => {
    setPicked(next);
    setPart('search');
  };
  // A row of the overview starts a search of its own, as on the desktop.
  const find = (next: Partial<Found>): void => {
    setFound({ ...NOTHING, ...next });
    pick(null);
  };
  return { part, setPart, period, setPeriod, session, open, signal: picked, pick, found, setFound, find };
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
  if (where.part === 'search') return <SearchTab projectId={projectId} tools={overview.tools} found={where.found} onFound={where.setFound} period={where.period} focused={focused} signal={where.signal} onSignal={where.pick} onSession={where.open} />;
  return <OverviewTab projectId={projectId} overview={overview} focused={focused} onSignal={where.pick} onFind={where.find} onSession={where.open} reload={reload} />;
}

/** The overview of the period, or what stands in its place while it is not there. */
function usePeriod(projectId: string, period: ActivityPeriod) {
  return useLoaded(
    `activity:${projectId}:${period}`,
    async (link) => {
      const since = sinceOf(period, Date.now());
      return accepted(await link.request('get-activity', projectId, since ? { since } : {}));
    },
    ['activity-changed'],
  );
}

function Status({ error, waiting, off }: { readonly error: string | null; readonly waiting: boolean; readonly off: string | null }): ReactNode {
  return (
    <>
      {error ? <Message text={`Error: ${error}`} tone="danger" /> : null}
      {waiting ? <Message text="Loading…" /> : null}
      {off ? <Message text={off} /> : null}
    </>
  );
}

function Activity({ target, focused }: ViewProps): ReactNode {
  const projectId = projectOf(target);
  const where = useWhere(target);
  const { period } = where;
  const overview = usePeriod(projectId, period);
  const shell = useShell();
  // Bound here, and not on a tab: an Activity that was turned off has no tab, and is turned on from the same key.
  const settings = (): void => void attempt(shell.dialogs, () => changeSetting(shell, projectId)).then(overview.reload);
  useKeys(focused, [
    { key: 'p', label: 'period', run: () => where.setPeriod(NEXT_PERIOD[period]) },
    { key: 'w', label: 'settings', run: settings },
  ]);
  const { data } = overview;
  const off = data ? offText(data.settings) : null;
  return (
    <box flexDirection="column" flexGrow={1}>
      <Tabs tabs={TABS} active={where.part} onChange={(id) => where.setPart(parseActivityView(id))} focused={focused && !where.session} />
      <Message text={`Period: ${PERIOD_TEXT[period]}`} />
      <Status error={overview.error} waiting={!data && overview.loading} off={off} />
      <References projectId={projectId} focused={focused} />
      {data && !off ? <Shown projectId={projectId} overview={data} where={where} focused={focused} reload={overview.reload} /> : null}
    </box>
  );
}

/** A view that is asked to show something else starts over with it. */
export function ActivityView(props: ViewProps): ReactNode {
  return <Activity key={JSON.stringify(props.target)} {...props} />;
}
