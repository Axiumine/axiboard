// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The rows of the queue picker: one work item each, a checkbox (the queue) or a radio (one item).
import type { ReactElement } from 'react';
import type { FactorySource, FactoryStage, WorkItem } from '../../../common/factory/types';
import { STAGE_LABELS } from './labels';
import type { Loaded } from './queue-lists';

const INSIDERS = ['OWNER', 'MEMBER', 'COLLABORATOR'];

const EMPTY: Readonly<Record<FactorySource, string>> = {
  plan: 'No plan items.',
  todo: 'No open todos.',
  issue: 'No open issues with the factory label.',
};

/** Who opened an issue, when it is someone from outside whose label a person must vouch for. */
const fromOutside = ({ provenance }: WorkItem): boolean => !provenance.trusted && !INSIDERS.includes(provenance.authorAssociation ?? '');

interface ItemRowProps {
  item: WorkItem;
  radio: boolean;
  checked: boolean;
  /** The stage of the job this item already has, when that job is not over: the row cannot be picked. */
  stage: FactoryStage | undefined;
  onPick: () => void;
}

function ItemRow({ item, radio, checked, stage, onPick }: Readonly<ItemRowProps>): ReactElement {
  const { author } = item.provenance;
  const by = author ? ` · @${author}` : '';
  return (
    <label className="fx-row">
      <input type={radio ? 'radio' : 'checkbox'} name="fx-pick" checked={checked} disabled={stage !== undefined} onChange={onPick} />
      <span className="fx-row-title">{item.title}</span>
      {stage === undefined ? null : <span className="fx-row-job" title="This item already has a job">{STAGE_LABELS[stage]}</span>}
      {item.source === 'issue' ? <span className="fx-row-meta">{`#${item.id}${by}`}</span> : null}
      {item.source === 'issue' && fromOutside(item) ? <span className="fx-row-warn">outside author</span> : null}
    </label>
  );
}

interface RowsProps {
  source: FactorySource;
  loaded: Loaded | undefined;
  filter: string;
  radio: boolean;
  picked: ReadonlySet<string>;
  /** The work item keys that already have a job that is not over, with its stage. */
  busy: ReadonlyMap<string, FactoryStage>;
  onPick: (key: string) => void;
  onRetry: () => void;
}

/** The items of one tab: loading, failed (with a retry), empty, or the rows that match the filter. */
export function QueueRows({ source, loaded, filter, radio, picked, busy, onPick, onRetry }: Readonly<RowsProps>): ReactElement {
  if (!loaded || loaded.status === 'loading') return <div className="fx-rows-note">Loading...</div>;
  if (loaded.status === 'error') {
    return (
      <div className="fx-rows-note fx-error" role="alert">
        {loaded.error} <button type="button" className="fx-link-btn" onClick={onRetry}>Try again</button>
      </div>
    );
  }
  if (loaded.items.length === 0) return <div className="fx-rows-note">{EMPTY[source]}</div>;
  const needle = filter.trim().toLowerCase();
  const items = loaded.items.filter(item => item.title.toLowerCase().includes(needle));
  if (items.length === 0) return <div className="fx-rows-note">Nothing matches the filter.</div>;
  return (
    <div className="fx-rows">
      {items.map(item => <ItemRow key={item.key} item={item} radio={radio} checked={picked.has(item.key)} stage={busy.get(item.key)} onPick={() => onPick(item.key)} />)}
    </div>
  );
}
