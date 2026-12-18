// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// "Run the queue" and "Run one item...": a dialog with a tab for each source of work (plan, todos, issues),
// where the user picks what the factory builds and how far it goes for this run.
import { useEffect, useState } from 'react';
import type { ReactElement } from 'react';
import type { FactoryLevel, FactorySource } from '../../../common/factory/types';
import { DialogActions, DialogFrame, ErrorLine, openDialog } from './dialog';
import { factoryApi } from './api';
import { SOURCE_LABELS } from './labels';
import { LevelSelect } from './LevelSelect';
import { QueueRows } from './QueueRows';
import { SOURCES, orderedKeys, useWorkLists } from './queue-lists';
import { useFactoryRequest } from './use-request';

export interface QueuePickerOptions {
  projectId: string;
  mode: 'queue' | 'one';
  /** Work item keys already marked: they start picked. */
  marks: string[];
  /** The project's level: the default for this run. */
  level: FactoryLevel;
}

const TAB_LABELS: Readonly<Record<FactorySource, string>> = { plan: 'Plan', todo: 'Todos', issue: 'Issues' };

function Tabs({ tab, onTab }: Readonly<{ tab: FactorySource; onTab: (source: FactorySource) => void }>): ReactElement {
  return (
    <div className="fx-tabs" role="tablist">
      {SOURCES.map(source => (
        <button
          key={source} type="button" role="tab" aria-selected={source === tab} title={SOURCE_LABELS[source]}
          className={source === tab ? 'fx-tab active' : 'fx-tab'} onClick={() => onTab(source)}
        >
          {TAB_LABELS[source]}
        </button>
      ))}
    </div>
  );
}

function QueueDialog({ projectId, mode, marks, level: projectLevel, onClose }: QueuePickerOptions & { onClose: () => void }): ReactElement {
  const radio = mode === 'one';
  const [tab, setTab] = useState<FactorySource>('plan');
  const [filter, setFilter] = useState('');
  const [level, setLevel] = useState(projectLevel);
  const [picked, setPicked] = useState<ReadonlySet<string>>(() => new Set(radio ? marks.slice(0, 1) : marks));
  const { lists, load } = useWorkLists(projectId);
  const { error, busy, run } = useFactoryRequest();
  useEffect(() => load(tab), [load, tab]);

  const keys = orderedKeys(lists, picked);
  const ready = keys.length > 0 && !busy;
  const pick = (key: string): void => {
    const next = new Set(radio ? [] : picked);
    if (picked.has(key) && !radio) next.delete(key);
    else next.add(key);
    setPicked(next);
  };
  const start = async (): Promise<void> => {
    if (!ready) return;
    if (await run(() => factoryApi().factoryAction(projectId, { op: 'enqueue', keys, level }))) onClose();
  };

  return (
    <DialogFrame title={radio ? 'Run one item' : 'Run the queue'} onClose={onClose} onSubmit={() => { void start(); }}>
      <Tabs tab={tab} onTab={setTab} />
      <input className="settings-input fx-filter" type="text" aria-label="Filter" placeholder="Filter by title" value={filter} onChange={event => setFilter(event.target.value)} />
      <QueueRows source={tab} loaded={lists[tab]} filter={filter} radio={radio} picked={picked} onPick={pick} onRetry={() => load(tab, true)} />
      <label className="fx-level-field">
        <span>Level for this run</span>
        <LevelSelect value={level} label="Level for this run" onChange={setLevel} />
      </label>
      <ErrorLine error={error} />
      <DialogActions label={radio ? 'Run' : `Run ${keys.length}`} disabled={!ready} onCancel={onClose} onSubmit={() => { void start(); }} />
    </DialogFrame>
  );
}

/** Open the picker; it closes itself when the engine took the queue. */
export function showQueuePicker(options: QueuePickerOptions): void {
  openDialog(close => <QueueDialog {...options} onClose={close} />);
}
