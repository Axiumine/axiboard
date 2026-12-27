// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The mark of the factory on a row of the plan or of the todos: a toggle that marks the item for the
// next run of the queue, or, once a job works on it, the stage the job is in.
import type { ReactElement } from 'react';
import { Icon } from '../../ui/Icon';
import { markChipTitle, markTitle, openJobOf, stageLabelOf } from '../../../../shared/src/factory-board-model';
import { actOnFactory, useFactoryProject } from './marks';
import type { FactoryProject } from './marks';

interface MarkProps {
  projectId: string;
  /** `<source>:<id>` (plan:<entry id>, todo:<todo id>). */
  itemKey: string;
  factory: FactoryProject | null;
}

export function FactoryMark({ projectId, itemKey, factory }: Readonly<MarkProps>): ReactElement | null {
  if (!factory?.enabled) return null;
  const job = openJobOf(factory.jobs, itemKey);
  if (job)
    return (
      <span className="fx-mark-chip" title={markChipTitle(stageLabelOf(job))}>
        {stageLabelOf(job)}
      </span>
    );
  const marked = factory.marks.has(itemKey);
  return (
    <button
      type="button"
      className={'fx-mark' + (marked ? ' on' : '')}
      data-factory-key={itemKey}
      aria-pressed={marked}
      title={markTitle(marked)}
      onClick={(e) => {
        e.preventDefault();
        e.stopPropagation();
        void actOnFactory(projectId, { op: 'mark', key: itemKey, on: !marked });
      }}
    >
      <Icon name="sparkle" size={11} />
    </button>
  );
}

interface RowMarkProps {
  projectId: string;
  source: 'plan' | 'todo';
  /** The id of the entry in the plan store: a plan still in its files has none, and no mark. */
  id: string | undefined;
}

/** The mark of a plan row or a todo row: it reads the project's factory by itself. */
export function RowFactoryMark({ projectId, source, id }: Readonly<RowMarkProps>): ReactElement | null {
  const factory = useFactoryProject(projectId);
  return id === undefined ? null : <FactoryMark projectId={projectId} itemKey={`${source}:${id}`} factory={factory} />;
}
