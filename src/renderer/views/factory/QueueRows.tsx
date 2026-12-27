// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The rows of the queue picker: one work item each, a checkbox (the queue) or a radio (one item).
import type { MouseEvent, ReactElement } from 'react';
import type { FactorySource, FactoryStage, WorkItem } from '../../../common/factory/types';
import { confirmOnTarget } from '../../ui/overlay-target';
import { STAGE_LABELS } from '../../../../shared/src/factory-labels';
import { EMPTY, JOB_TITLE, LOADING, NO_MATCH, OUTSIDE_AUTHOR, TRUST_BUTTON, TRY_AGAIN, canTrust, fromOutside, issueMeta, labeledByText, matching, trustQuestion, untrustedLabeler } from '../../../../shared/src/factory-queue-lists';
import type { Loaded } from './queue-lists';

interface ItemRowProps {
  item: WorkItem;
  radio: boolean;
  checked: boolean;
  /** The stage of the job this item already has, when that job is not over: the row cannot be picked. */
  stage: FactoryStage | undefined;
  onPick: () => void;
  onTrust: (login: string) => void;
}

/** Who labeled an issue that does not start by itself, and for a bot the button that lets its label do so. */
function Labeler({ login, onTrust }: Readonly<{ login: string; onTrust: (login: string) => void }>): ReactElement {
  const trust = (event: MouseEvent): void => {
    // The row is a label: a click on the button must not tick its box.
    event.preventDefault();
    if (confirmOnTarget(trustQuestion(login))) onTrust(login);
  };
  return (
    <>
      <span className="fx-row-warn">{labeledByText(login)}</span>
      {canTrust(login) ? (
        <button type="button" className="fx-btn" onClick={trust}>
          {TRUST_BUTTON}
        </button>
      ) : null}
    </>
  );
}

function ItemRow({ item, radio, checked, stage, onPick, onTrust }: Readonly<ItemRowProps>): ReactElement {
  const labeler = untrustedLabeler(item);
  return (
    <label className="fx-row">
      <input type={radio ? 'radio' : 'checkbox'} name="fx-pick" checked={checked} disabled={stage !== undefined} onChange={onPick} />
      <span className="fx-row-title">{item.title}</span>
      {stage === undefined ? null : (
        <span className="fx-row-job" title={JOB_TITLE}>
          {STAGE_LABELS[stage]}
        </span>
      )}
      {item.source === 'issue' ? <span className="fx-row-meta">{issueMeta(item)}</span> : null}
      {item.source === 'issue' && fromOutside(item) ? <span className="fx-row-warn">{OUTSIDE_AUTHOR}</span> : null}
      {labeler === null ? null : <Labeler login={labeler} onTrust={onTrust} />}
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
  /** A bot's login the user chose to trust. */
  onTrust: (login: string) => void;
}

/** The items of one tab: loading, failed (with a retry), empty, or the rows that match the filter. */
export function QueueRows({ source, loaded, filter, radio, picked, busy, onPick, onRetry, onTrust }: Readonly<RowsProps>): ReactElement {
  if (!loaded || loaded.status === 'loading') return <div className="fx-rows-note">{LOADING}</div>;
  if (loaded.status === 'error') {
    return (
      <div className="fx-rows-note fx-error" role="alert">
        {loaded.error}{' '}
        <button type="button" className="fx-link-btn" onClick={onRetry}>
          {TRY_AGAIN}
        </button>
      </div>
    );
  }
  if (loaded.items.length === 0) return <div className="fx-rows-note">{EMPTY[source]}</div>;
  const items = matching(loaded.items, filter);
  if (items.length === 0) return <div className="fx-rows-note">{NO_MATCH}</div>;
  return (
    <div className="fx-rows">
      {items.map((item) => (
        <ItemRow key={item.key} item={item} radio={radio} checked={picked.has(item.key)} stage={busy.get(item.key)} onPick={() => onPick(item.key)} onTrust={onTrust} />
      ))}
    </div>
  );
}
