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
import { busyKeys } from '../../../../shared/src/factory-board-model';
import { QueueOrder } from './QueueOrder';
import { QueueRows } from './QueueRows';
import { DEFAULT_FOLDER, FILTER_PLACEHOLDER, FOLDER_LABEL, LEVEL_FIELD, SOURCES, TAB_LABELS, inOrder, issueFolderHint, moveKey, orderedKeys, queueTitle, runLabel, sourceOf, titleOf, toggled } from '../../../../shared/src/factory-queue-lists';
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
}

function Tabs({ tab, onTab }: Readonly<{ tab: FactorySource; onTab: (source: FactorySource) => void }>): ReactElement {
  return (
    <div className="fx-tabs" role="tablist">
      {SOURCES.map((source) => (
        <button key={source} type="button" role="tab" aria-selected={source === tab} title={SOURCE_LABELS[source]} className={source === tab ? 'fx-tab active' : 'fx-tab'} onClick={() => onTab(source)}>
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
      <select className="settings-select" aria-label={FOLDER_LABEL} value={value} onChange={(event) => onChange(event.target.value)}>
        <option value="">{DEFAULT_FOLDER}</option>
        {folders.map((folder) => (
          <option key={folder} value={folder}>
            {folder}
          </option>
        ))}
      </select>
    </label>
  );
}

/** A folder chosen for a run that has an issue in it: the issue ignores it, so it is refused. */
function IssueFolderHint({ folder, keys }: Readonly<{ folder: string; keys: readonly string[] }>): ReactElement | null {
  const hint = issueFolderHint(folder, keys);
  return hint === null ? null : <div className="fx-hint">{hint}</div>;
}

/** The lists of the three sources: the one of the tab shown is read, and at once those the marks are in. */
function useMarkedLists(projectId: string, tab: FactorySource, marks: string[]): ReturnType<typeof useWorkLists> {
  const { lists, load } = useWorkLists(projectId);
  useEffect(() => load(tab), [load, tab]);
  // The marks start picked: the lists they are in are read at once, so only the ones that still have an item count.
  useEffect(() => {
    marks.forEach((key) => {
      const source = sourceOf(key);
      if (source) load(source);
    });
  }, [marks, load]);
  return { lists, load };
}

interface SourceListsProps {
  tab: FactorySource;
  onTab: (source: FactorySource) => void;
  filter: string;
  onFilter: (filter: string) => void;
  lists: ReturnType<typeof useWorkLists>['lists'];
  load: ReturnType<typeof useWorkLists>['load'];
  radio: boolean;
  /** The keys picked, in the order they are built. */
  keys: readonly string[];
  /** The keys that have a job not over yet, with its stage. */
  busy: ReturnType<typeof busyKeys>;
  onPick: (key: string) => void;
  onTrust: (login: string) => void;
  onOrder: (order: readonly string[]) => void;
}

/** The tabs of the sources, the items of the one shown and, for a queue, the order of those picked. */
function SourceLists({ tab, onTab, filter, onFilter, lists, load, radio, keys, busy, onPick, onTrust, onOrder }: Readonly<SourceListsProps>): ReactElement {
  return (
    <>
      <Tabs tab={tab} onTab={onTab} />
      <input className="settings-input fx-filter" type="text" aria-label="Filter" placeholder={FILTER_PLACEHOLDER} value={filter} onChange={(event) => onFilter(event.target.value)} />
      <QueueRows source={tab} loaded={lists[tab]} filter={filter} radio={radio} picked={new Set(keys)} busy={busy} onPick={onPick} onRetry={() => load(tab, true)} onTrust={onTrust} />
      {!radio && keys.length > 1 ? <QueueOrder keys={keys} titleOf={(key) => titleOf(lists, key)} onMove={(key, delta) => onOrder(moveKey(keys, key, delta))} /> : null}
    </>
  );
}

interface RunOptionsProps {
  folders: readonly string[];
  folder: string;
  onFolder: (folder: string) => void;
  keys: readonly string[];
  level: FactoryLevel;
  highest: FactoryLevel;
  onLevel: (level: FactoryLevel) => void;
}

/** Where this run works and how far it goes. */
function RunOptions({ folders, folder, onFolder, keys, level, highest, onLevel }: Readonly<RunOptionsProps>): ReactElement {
  return (
    <>
      <FolderSelect folders={folders} value={folder} onChange={onFolder} />
      <IssueFolderHint folder={folder} keys={keys} />
      <label className="fx-level-field">
        <span>{LEVEL_FIELD}</span>
        <LevelSelect value={level} label={LEVEL_FIELD} highest={highest} onChange={onLevel} />
      </label>
    </>
  );
}

interface RunRequest {
  projectId: string;
  keys: string[];
  level: FactoryLevel;
  folder: string;
  load: ReturnType<typeof useWorkLists>['load'];
  onClose: () => void;
}

interface RunRequests {
  error: string | null;
  /** Something is picked and no request is on its way. */
  ready: boolean;
  trust: (login: string) => void;
  start: () => void;
}

/** The requests the dialog makes: trusting a bot, and queueing what is picked. */
function useRunRequests({ projectId, keys, level, folder, load, onClose }: Readonly<RunRequest>): RunRequests {
  const { error, busy, run } = useFactoryRequest();
  const ready = keys.length > 0 && !busy;
  const trust = async (login: string): Promise<void> => {
    if (await run(() => factoryApi().factoryAction(projectId, { op: 'trust-bot', login }))) load('issue', true);
  };
  const start = async (): Promise<void> => {
    if (!ready) return;
    if (await run(() => factoryApi().factoryAction(projectId, folder === '' ? { op: 'enqueue', keys, level } : { op: 'enqueue', keys, level, folder }))) onClose();
  };
  return {
    error,
    ready,
    trust: (login) => {
      void trust(login);
    },
    start: () => {
      void start();
    },
  };
}

function QueueDialog({ projectId, mode, marks, level: projectLevel, folders, jobs, onClose }: QueuePickerOptions & { onClose: () => void }): ReactElement {
  const radio = mode === 'one';
  const [tab, setTab] = useState<FactorySource>('plan');
  const [filter, setFilter] = useState('');
  const [level, setLevel] = useState(projectLevel);
  const [picked, setPicked] = useState<ReadonlySet<string>>(() => new Set(marks));
  const [folder, setFolder] = useState('');
  const [order, setOrder] = useState<readonly string[]>([]);
  const { lists, load } = useMarkedLists(projectId, tab, marks);

  const withJob = busyKeys(jobs);
  const shown = inOrder(orderedKeys(lists, picked), order).filter((key) => !withJob.has(key));
  const keys = radio ? shown.slice(0, 1) : shown;
  const pick = (key: string): void => setPicked(toggled(picked, key, radio));
  const { error, ready, trust, start } = useRunRequests({ projectId, keys, level, folder, load, onClose });

  return (
    <DialogFrame title={queueTitle(radio)} onClose={onClose} onSubmit={start}>
      <SourceLists tab={tab} onTab={setTab} filter={filter} onFilter={setFilter} lists={lists} load={load} radio={radio} keys={keys} busy={withJob} onPick={pick} onTrust={trust} onOrder={setOrder} />
      <RunOptions folders={folders} folder={folder} onFolder={setFolder} keys={keys} level={level} highest={projectLevel} onLevel={setLevel} />
      <ErrorLine error={error} />
      <DialogActions label={runLabel(radio, keys.length)} disabled={!ready} onCancel={onClose} onSubmit={start} />
    </DialogFrame>
  );
}

/** Open the picker; it closes itself when the engine took the queue. */
export function showQueuePicker(options: QueuePickerOptions): void {
  openDialog((close) => <QueueDialog {...options} onClose={close} />);
}
