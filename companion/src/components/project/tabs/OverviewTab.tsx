// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import type { ComponentProps } from 'react';

import { Overview } from '@/components/overview/Overview';
import { useHasWidgets } from '@/overview/layout-queries';
import type { ProjectTab } from '@/projects/tabs';
import { ClassicOverview } from './ClassicOverview';

type OverviewTabProps = ComponentProps<typeof ClassicOverview> & {
  /** Whether it is the tab the page shows: its widgets read nothing while it is not. */
  active: boolean;
  /** The tabs that can be opened from here. */
  tabs: readonly ProjectTab[];
};

/** The Overview of a project: made of widgets, as on the desktop, or as it was before with a computer that has none. */
export function OverviewTab({ active, tabs, ...classic }: OverviewTabProps) {
  const hasWidgets = useHasWidgets();
  if (!hasWidgets) return <ClassicOverview {...classic} />;
  return <Overview key={classic.project.id} project={classic.project} active={active} tabs={tabs} onSelectTab={classic.onSelectTab} onRefresh={classic.onRefresh} />;
}
