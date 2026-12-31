// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The Session Overview's controls on the page itself: the search and the filters in one row above the cards, the
// sort beside them, and the rest (what is listed, the groups, the layout) in the View menu. The same controls, with
// the same classes, as the column of OverviewPanel.tsx: the controller (panel.ts) does not tell them apart.
import { useEffect, useRef } from 'react';
import type { ReactElement, ReactNode } from 'react';
import { AgentField, CliBoxes, GroupSection, LayoutSection, MessageOptions, PlaceField, ResetFilters, SearchField, SearchResults, SelectField, SessionsSection, SortSection } from './OverviewPanel';
import type { OverviewPanelProps } from './OverviewPanel';
import { present } from '../../../common/present';
import { elementOf } from '../../ui/event-target';

/** Closed by a click elsewhere and by Escape, which goes no further then. */
function useDismiss() {
  const menu = useRef<HTMLDetailsElement>(null);
  useEffect(() => {
    // Set by the time an effect runs: the menu is drawn with its ref.
    const details = present(menu.current, 'the menu');
    const page = details.ownerDocument;
    const outside = (event: Event) => {
      if (!details.contains(elementOf(event.target))) details.open = false;
    };
    const escape = (event: KeyboardEvent) => {
      if (event.key !== 'Escape' || !details.open) return;
      event.stopPropagation();
      details.open = false;
      details.querySelector('summary')?.focus();
    };
    page.addEventListener('mousedown', outside, true);
    details.addEventListener('keydown', escape);
    return () => {
      page.removeEventListener('mousedown', outside, true);
      details.removeEventListener('keydown', escape);
    };
  }, []);
  return menu;
}

function Menu({ name, label, children }: Readonly<{ name: string; label: string; children: ReactNode }>): ReactElement {
  const menu = useDismiss();
  return (
    <details className={`ovp-menu ${name}`} ref={menu}>
      <summary>{label}</summary>
      <div className="ovp-menu-body">{children}</div>
    </details>
  );
}

/** Its name is inside the control (“Status: all”), so the choice of everything says no more than that. */
const EVERY: Readonly<Record<string, string>> = { all: 'all', any: 'any' };
const inline = (list: OverviewPanelProps['periods']): OverviewPanelProps['periods'] => list.map(([value, label]) => [value, EVERY[value] ?? label]);

export function OverviewBar({ statusFilters, pinFilters, periods, layouts, sorts, groups, clis, place, agents, limits }: Readonly<OverviewPanelProps>): ReactElement {
  return (
    <>
      <SearchField />
      <SelectField label="Status" name="ovp-status" list={inline(statusFilters)} />
      <Menu name="ovp-cli-menu" label="CLI">
        <CliBoxes clis={clis} />
      </Menu>
      <PlaceField place={{ ...place, all: 'all' }} />
      <SelectField label="Period" name="ovp-period" list={inline(periods)} />
      <SelectField label="Pinned" name="ovp-pinned" list={inline(pinFilters)} />
      {agents?.length ? <AgentField agents={agents} /> : null}
      <ResetFilters />
      <SearchResults />
      <span className="ovp-bar-space" />
      <SortSection sorts={sorts} />
      <Menu name="ovp-view-menu" label="View">
        <button type="button" className="ovp-btn ovp-resort" title="Put the cards in the chosen order">
          Re-sort
        </button>
        <SessionsSection />
        <MessageOptions limits={limits} />
        <GroupSection groups={groups} />
        <LayoutSection layouts={layouts} limits={limits} />
      </Menu>
    </>
  );
}
