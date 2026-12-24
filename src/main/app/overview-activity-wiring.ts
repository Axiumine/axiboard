// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The readers of the Overview's widgets of the Activity and Node Knowledge tabs (overview/readers/activity.ts, knowledge.ts),
// put together from what main.ts has. overview-wiring.ts gives them to the hub with the others.
import { summary } from '../activity/summary';
import type { ActivityService } from '../activity/service';
import type { Sink } from '../broadcast';
import { createGraphStatus } from '../overview/graph-status';
import { activityReader } from '../overview/readers/activity';
import { architectureReader, graphsReader } from '../overview/readers/knowledge';
import type { SourceReaders } from '../overview/reading';
import { projectBilling, type ProjectBillingDeps } from './overview-billing';

export interface ActivityReadersDeps extends ProjectBillingDeps {
  activity: ActivityService;
  addSink: (sink: Sink) => unknown;
}

type Ask = (channel: string, ...args: unknown[]) => unknown;

/** `ask` calls a handler of the app. Made before the hub listens: it hears of a graph that changed after this does. */
export function activityReaders(deps: ActivityReadersDeps, ask: Ask): Pick<SourceReaders, 'activity' | 'graphs' | 'architecture'> {
  const { activity, addSink } = deps;
  const graphs = createGraphStatus(ask);
  addSink(graphs.hear);
  return {
    activity: activityReader({ summary: (projectId, now) => summary(activity, projectId, now), billingOf: projectBilling(deps).billingOf }),
    graphs: graphsReader(graphs.of),
    architecture: architectureReader(graphs.of),
  };
}
