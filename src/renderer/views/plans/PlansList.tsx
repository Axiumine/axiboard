// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The list the Plans tab draws into #plans-content: the empty states, or the
// plans in groups (a header with arrow, name and count over its rows) or flat.
// Class names and markup are the legacy ones (plans-memory-view.js).
import { planKey } from './plans-list';
import { useState } from 'react';
import type { MouseEvent } from 'react';
import type { Plan, PlanGroup } from './plans-list';
import type { PlanProject } from './page';

/** The folder-with-arrow icon of the Adopt button. */
const ADOPT_ICON =
  '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M20 20a2 2 0 0 0 2-2V8a2 2 0 0 0-2-2h-7.9a2 2 0 0 1-1.69-.9L9.6 3.9A2 2 0 0 0 7.93 3H4a2 2 0 0 0-2 2v13a2 2 0 0 0 2 2Z"/><path d="M9 13h6"/><path d="m12 10 3 3-3 3"/></svg>';

/** What the tab shows: a message (with Clear filters or not), or the grouped plans. */
export type PlansModel = { kind: 'empty'; text: string; clearFilters: boolean } | { kind: 'list'; mode: string; groups: PlanGroup[] };

export interface PlansListProps {
  model: PlansModel;
  /** The plan marked as shown, or null. */
  active: string | null;
  /** The meta line of a plan's row (when it was edited, where it belongs). */
  metaOf(plan: Plan): string;
  /** The active projects a plan can be adopted into; empty: no Adopt button. */
  adoptTargets: PlanProject[];
  /** Group headers closed by hand, by `<grouping>:<key>`. */
  collapsed: Map<string, boolean>;
  onOpen(plan: Plan): void;
  onAdopt(plan: Plan, anchor: HTMLElement): void;
  onClearFilters(): void;
}

function PlanItem({ plan, props }: Readonly<{ plan: Plan; props: PlansListProps }>) {
  const adopt = (event: MouseEvent<HTMLButtonElement>) => {
    event.stopPropagation();
    props.onAdopt(plan, event.currentTarget);
  };
  return (
    <div className={`session-item plan-item${props.active === planKey(plan) ? ' active' : ''}`} data-filename={plan.filename} onClick={() => props.onOpen(plan)}>
      <div className="session-row">
        <div className="session-info">
          <div className="session-summary">{plan.title}</div>
          <div className="session-id">{plan.filename}</div>
          <div className="session-meta" title={plan.projectPath || undefined}>
            {props.metaOf(plan)}
          </div>
        </div>
        {props.adoptTargets.length > 0 && (
          <div className="session-actions">
            <button className="session-move-btn" title="Adopt into a project as its plan" onClick={adopt} dangerouslySetInnerHTML={{ __html: ADOPT_ICON }} />
          </div>
        )}
      </div>
    </div>
  );
}

/** A group's header (arrow, name, count) over its rows; a click opens or closes it, and the choice is remembered in `collapsed`. */
function Group({ stateKey, group, props }: Readonly<{ stateKey: string; group: PlanGroup; props: PlansListProps }>) {
  const [closed, setClosed] = useState(props.collapsed.get(stateKey) === true);
  const toggle = () => {
    const next = !closed;
    setClosed(next);
    props.collapsed.set(stateKey, next);
  };
  return (
    <div className={`project-group plan-group${closed ? ' collapsed' : ''}`}>
      <div className="project-header" title={group.hint || undefined} onClick={toggle}>
        <span className="arrow">{'▼'}</span>
        <span className="project-name">{group.title}</span>
        <span className="memory-file-count">{group.plans.length}</span>
      </div>
      <div className="project-sessions">
        {group.plans.map((plan) => (
          <PlanItem key={planKey(plan)} plan={plan} props={props} />
        ))}
      </div>
    </div>
  );
}

export function PlansList(props: Readonly<PlansListProps>) {
  const { model } = props;
  if (model.kind === 'empty') {
    return (
      <div className="plans-empty">
        {model.text}
        {model.clearFilters && (
          <button type="button" className="plans-clear-filters" onClick={() => props.onClearFilters()}>
            Clear filters
          </button>
        )}
      </div>
    );
  }
  if (model.mode === 'none') {
    return <>{model.groups.flatMap((group) => group.plans.map((plan) => <PlanItem key={planKey(plan)} plan={plan} props={props} />))}</>;
  }
  return (
    <>
      {model.groups.map((group) => (
        <Group key={`${model.mode}:${group.key}`} stateKey={`${model.mode}:${group.key}`} group={group} props={props} />
      ))}
    </>
  );
}
