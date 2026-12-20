// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// "Run the queue" and "Run one item...": a dialog with a tab for each source of work (plan, todos, issues),
// where the user picks what the factory builds and how far it goes for this run.
import { useEffect, useState } from 'react';
import type { ReactElement } from 'react';
import type { FactoryJobView, FactoryLevel, FactorySource } from '../../../common/factory/types';
import { DialogActions, DialogFrame, ErrorLine, openDialog } from './dialog';
import { factoryApi } from './api';
import { SOURCE_LABELS } from '../../../../shared/src/factory-labels';
import { LevelSelect } from './LevelSelect';
import { busyKeys, mergeHint } from '../../../../shared/src/factory-board-model';
import { QueueOrder } from './QueueOrder';
import { QueueRows } from './QueueRows';
import {
  DEFAULT_FOLDER, FILTER_PLACEHOLDER, FOLDER_LABEL, LEVEL_FIELD, SOURCES, TAB_LABELS, inOrder, issueFolderHint, moveKey, orderedKeys, queueTitle, runLabel, sourceOf, titleOf, toggled,
} from '../../../../shared/src/factory-queue-lists';
import { useWorkLists } from './queue-lists';
import { useFactoryRequest } from './use-request';

export interface QueuePickerOptions {
  projectId: string;
  mode: 'queue' | 'one';
  /** Work item keys already marked: they start picked. */
  marks: string[];
  /** The project's level (what its autonomy allows): the default for this run, and the furthest it may go. */
  level: FactoryLevel;
  /** The project's git folders: a job may be sent to one of them. */
  folders: readonly string[];
  /** The project's jobs: a work item that has one not over yet cannot be run again. */
  jobs: readonly FactoryJobView[];
  /** Jobs of the project merged so far: merging alone waits for 10. */
  mergedCount: number;
}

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

/** Where the jobs of this run work: each one's own folder (the default folder when its source names none), or one folder for all. */
function FolderSelect({ folders, value, onChange }: Readonly<{ folders: readonly string[]; value: string; onChange: (folder: string) => void }>): ReactElement | null {
  if (folders.length === 0) return null;
  return (
    <label className="fx-level-field fx-folder-field">
      <span>{FOLDER_LABEL}</span>
      <select className="settings-select" aria-label={FOLDER_LABEL} value={value} onChange={event => onChange(event.target.value)}>
        <option value="">{DEFAULT_FOLDER}</option>
        {folders.map(folder => <option key={folder} value={folder}>{folder}</option>)}
      </select>
    </label>
  );
}

/** A folder chosen for a run that has an issue in it: the issue ignores it, so it is refused. */
function IssueFolderHint({ folder, keys }: Readonly<{ folder: string; keys: readonly string[] }>): ReactElement | null {
  const hint = issueFolderHint(folder, keys);
  return hint === null ? null : <div className="fx-hint">{hint}</div>;
}

function QueueDialog({ projectId, mode, marks, level: projectLevel, folders, jobs, mergedCount, onClose }: QueuePickerOptions & { onClose: () => void }): ReactElement {
  const radio = mode === 'one';
  const [tab, setTab] = useState<FactorySource>('plan');
  const [filter, setFilter] = useState('');
  const [level, setLevel] = useState(projectLevel);
  const [picked, setPicked] = useState<ReadonlySet<string>>(() => new Set(marks));
  const [folder, setFolder] = useState('');
  const [order, setOrder] = useState<readonly string[]>([]);
  const { lists, load } = useWorkLists(projectId);
  const { error, busy, run } = useFactoryRequest();
  useEffect(() => load(tab), [load, tab]);
  // The marks start picked: the lists they are in are read at once, so only the ones that still have an item count.
  useEffect(() => {
    marks.forEach((key) => { const source = sourceOf(key); if (source) load(source); });
  }, [marks, load]);

  const withJob = busyKeys(jobs);
  const shown = inOrder(orderedKeys(lists, picked), order).filter(key => !withJob.has(key));
  const keys = radio ? shown.slice(0, 1) : shown;
  const lock = projectLevel === 'merge' ? mergeHint(mergedCount) : null;
  const ready = keys.length > 0 && !busy;
  const pick = (key: string): void => setPicked(toggled(picked, key, radio));
  const trust = async (login: string): Promise<void> => {
    if (await run(() => factoryApi().factoryAction(projectId, { op: 'trust-bot', login }))) load('issue', true);
  };
  const start = async (): Promise<void> => {
    if (!ready) return;
    if (await run(() => factoryApi().factoryAction(projectId, folder === '' ? { op: 'enqueue', keys, level } : { op: 'enqueue', keys, level, folder }))) onClose();
  };

  return (
    <DialogFrame title={queueTitle(radio)} onClose={onClose} onSubmit={() => { void start(); }}>
      <Tabs tab={tab} onTab={setTab} />
      <input className="settings-input fx-filter" type="text" aria-label="Filter" placeholder={FILTER_PLACEHOLDER} value={filter} onChange={event => setFilter(event.target.value)} />
      <QueueRows source={tab} loaded={lists[tab]} filter={filter} radio={radio} picked={new Set(keys)} busy={withJob} onPick={pick} onRetry={() => load(tab, true)} onTrust={(login) => { void trust(login); }} />
      {!radio && keys.length > 1 ? <QueueOrder keys={keys} titleOf={key => titleOf(lists, key)} onMove={(key, delta) => setOrder(moveKey(keys, key, delta))} /> : null}
      <FolderSelect folders={folders} value={folder} onChange={setFolder} />
      <IssueFolderHint folder={folder} keys={keys} />
      <label className="fx-level-field">
        <span>{LEVEL_FIELD}</span>
        <LevelSelect value={level} label={LEVEL_FIELD} highest={projectLevel} mergeLocked={lock !== null} onChange={setLevel} />
      </label>
      {lock === null ? null : <div className="fx-hint">{lock}</div>}
      <ErrorLine error={error} />
      <DialogActions label={runLabel(radio, keys.length)} disabled={!ready} onCancel={onClose} onSubmit={() => { void start(); }} />
    </DialogFrame>
  );
}

/** Open the picker; it closes itself when the engine took the queue. */
export function showQueuePicker(options: QueuePickerOptions): void {
  openDialog(close => <QueueDialog {...options} onClose={close} />);
}
