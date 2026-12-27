// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The Task Manager's page: the memory and the disk cards, always there, and
// under them one table (the sessions and tasks, or the code graphs) or, with
// Merge views, each under its card. A card's button gives it the whole page.
import * as React from 'react';
import { legacy } from './legacy';
import { ownerKey } from './controller';
import { FillButton } from './FillButton';
import { GraphList } from './GraphList';
import { GraphSummary } from './GraphSummary';
import { OwnerRow } from './OwnerRow';
import { DiskCard, MemoryCard } from './Summary';
import type { GraphListActions } from './GraphList';
import type { Snapshot, TaskManagerController } from './controller';
import type { CardKey, TableView } from './layout-store';
import type { ProcessUsage } from './types';

type PageProps = Readonly<{ snap: Snapshot; data: ProcessUsage; controller: TaskManagerController }>;

function measureNote(memoryMeasure: string | undefined): string {
  if (memoryMeasure === 'footprint') {
    return "Memory is each process's footprint, as Activity Monitor shows it (memory the system compressed included), summed over a session's whole process tree: the CLI, its MCP servers and anything it started. In use is Activity Monitor's Memory Used: app memory, wired and compressed; files kept in cache are left out. The app counts its window, helpers and terminal host (herdr-core).";
  }
  if (memoryMeasure === 'working-set') {
    return "Memory is the working set of each session's whole process tree: the CLI, its MCP servers and anything it started. Memory shared between processes can be counted more than once. In use is everything but the available memory.";
  }
  return "Memory is the resident memory (RSS) of each session's whole process tree: the CLI, its MCP servers and anything it started. Memory shared between processes can be counted more than once. In use is everything but the available memory.";
}

/** One row per session or task, with its CPU and RAM, and what the numbers are. */
function RamTable({ snap, data, controller }: PageProps): React.ReactElement {
  const owners = data.owners;
  const maxBytes = owners.reduce((max, owner) => Math.max(max, owner.rssBytes), 0);
  const notes = [measureNote(data.memoryMeasure)];
  if (data.platform === 'win32') notes.push('CPU is not measured on Windows, and a WSL session only shows its Windows-side process.');
  return (
    <>
      <div className="pm-table">
        <div className="pm-row pm-head">
          <span></span>
          <span>Name</span>
          <span className="pm-num">Procs</span>
          <span className="pm-num">CPU</span>
          <span className="pm-sorted">RAM ↓</span>
          <span>Uptime</span>
          <span></span>
        </div>
        {owners.length ? owners.map((owner) => <OwnerRow key={ownerKey(owner)} owner={owner} maxBytes={maxBytes} snap={snap} data={data} host={controller.host} />) : <div className="pm-empty">No session or task is running.</div>}
      </div>
      <p className="pm-footnote">
        {notes.map((note, i) => (
          <React.Fragment key={note}>
            {i ? <br /> : null}
            {note}
          </React.Fragment>
        ))}
      </p>
    </>
  );
}

const VIEWS: { view: TableView; label: string }[] = [
  { view: 'ram', label: 'RAM' },
  { view: 'disk', label: 'Disk' },
];

/** Which table is under the cards, or both. */
function ViewBar({ snap, controller }: Omit<PageProps, 'data'>): React.ReactElement {
  const { view: shown, merged } = snap.layout;
  return (
    <div className="pm-views">
      <div className="kn-seg" role="group" aria-label="Table">
        {VIEWS.map(({ view, label }) => (
          <button
            key={view}
            type="button"
            disabled={merged}
            aria-pressed={merged || view === shown}
            className={`kn-seg-btn${merged || view === shown ? ' active' : ''}`}
            onClick={() => {
              controller.layout.show({ view });
            }}
          >
            {label}
          </button>
        ))}
      </div>
      <label className="pm-merge" title="Each table under its card">
        <input
          type="checkbox"
          checked={merged}
          onChange={(event) => {
            controller.layout.show({ merged: event.target.checked });
          }}
        />
        Merge views
      </label>
    </div>
  );
}

/** The cards and the tables, each ready to be placed. */
function parts({ snap, data, controller }: PageProps) {
  const { layout, graphs } = controller;
  const format = (bytes: number) => legacy().UsageChart.formatDisk(bytes, data.platform);
  const actions: GraphListActions = {
    format,
    toggle: (key) => {
      graphs.toggle(key);
    },
    remove: (chosen, state) => {
      void graphs.remove(chosen, state, format);
    },
    reindex: (graph) => {
      void graphs.reindex(graph);
    },
  };
  const fill = (card: CardKey) => (
    <FillButton
      card={card}
      layout={snap.layout}
      onFill={(key) => {
        layout.fill(key);
      }}
    />
  );
  return {
    memory: <MemoryCard snap={snap} data={data} action={fill('mem')} />,
    disk: <DiskCard snap={snap} data={data} action={fill('disk')} />,
    ram: <RamTable snap={snap} data={data} controller={controller} />,
    graphs: (
      <>
        <GraphSummary snap={snap.graphs} actions={actions} action={fill('graphs')} />
        <GraphList snap={snap.graphs} actions={actions} />
      </>
    ),
  };
}

export function Page(props: PageProps): React.ReactElement {
  const { full, merged, view } = props.snap.layout;
  const { memory, disk, ram, graphs } = parts(props);
  if (full === 'graphs') return graphs;
  if (full) return <div className="pm-full">{full === 'mem' ? memory : disk}</div>;
  return (
    <>
      <div className="pm-summary">
        {memory}
        {disk}
      </div>
      <ViewBar snap={props.snap} controller={props.controller} />
      {merged ? (
        <div className="pm-merged">
          <div className="pm-col">{ram}</div>
          <div className="pm-col">{graphs}</div>
        </div>
      ) : (
        <div className="pm-col">{view === 'disk' ? graphs : ram}</div>
      )}
    </>
  );
}
