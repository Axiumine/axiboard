// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The graph GitHub draws of a run's jobs, as a terminal can: stage after stage by what each needs, a matrix or a
// reusable workflow as one box that opens on its jobs.
import { useState, type ReactNode } from 'react';
import { durationMs, formatDuration, graphLayout, isActive, type GraphNode, type JobLike } from '@axiboard/shared/actions-model';
import type { RunAnswer } from '@axiboard/shared/remote/dto-actions';
import { useShell } from '../../ui/hooks';
import { List, type ListRow } from '../../ui/list';
import { plainText } from '../../ui/plain-text';
import { joined, plural, type Succeeded } from '../forges/text';
import { lookOf, stateOf } from './actions-data';

type ReadRun = Succeeded<RunAnswer>;

interface StageRow {
  readonly key: string;
  readonly title: string;
}

interface NodeRow {
  readonly key: string;
  readonly node: GraphNode;
  readonly needs: string;
  readonly open: boolean;
}

interface ChildRow {
  readonly key: string;
  readonly job: JobLike;
}

type GraphRow = StageRow | NodeRow | ChildRow;

function nodeRows(node: GraphNode, nodes: readonly GraphNode[], open: ReadonlySet<string>): GraphRow[] {
  const needed = nodes.filter((one) => node.needs.includes(one.key)).map((one) => one.name);
  const opened = open.has(node.key);
  const row: NodeRow = { key: node.key, node, open: opened, needs: needed.length ? `needs ${needed.join(', ')}` : '' };
  if (!node.group || !opened) return [row];
  return [row, ...node.jobs.map((job) => ({ key: `child:${job.id}`, job }))];
}

function graphRows(answer: ReadRun, open: ReadonlySet<string>): GraphRow[] {
  const graph = graphLayout(answer.workflow.jobs, answer.jobs, Date.now(), !isActive(answer.run.status));
  const headed = graph.columns.length > 1;
  return graph.columns.flatMap((column, at) => {
    const stage = { key: `stage:${at}`, title: column.some((node) => node.other) ? 'Other jobs' : `Stage ${at + 1}` };
    const rows = column.flatMap((node) => nodeRows(node, graph.nodes, open));
    return headed ? [stage, ...rows] : rows;
  });
}

function nodeRow({ node, needs, open }: NodeRow): ListRow {
  const { mark, tone } = lookOf(node.state.bucket);
  const took = formatDuration(node.durationMs);
  if (!node.group) return { mark, tone, title: plainText(node.name), detail: joined(node.state.label, took, needs) };
  const arrow = open ? '▾' : '▸';
  const named = node.kind === 'reusable' ? node.name : `Matrix: ${node.name}`;
  const done = node.jobs.length ? `${node.done} of ${plural(node.jobs.length, 'job')} completed` : 'Not started';
  return { mark, tone, title: plainText(`${arrow} ${named}`), detail: joined(done, took, needs) };
}

function childRow(job: JobLike): ListRow {
  const { mark, tone, label } = stateOf(job);
  return { mark, tone, title: plainText(job.name), indent: 2, detail: joined(label, formatDuration(durationMs(job.startedAt, job.completedAt, Date.now()))) };
}

function rowOf(row: GraphRow): ListRow {
  if ('node' in row) return nodeRow(row);
  if ('job' in row) return childRow(row.job);
  return { title: row.title, tone: 'accent' };
}

export interface OpenNodes {
  readonly open: ReadonlySet<string>;
  readonly toggle: (key: string) => void;
}

/** The boxes that are open: kept by the run's page, as its tabs come and go. */
export function useOpenNodes(): OpenNodes {
  const [open, setOpen] = useState<ReadonlySet<string>>(new Set());
  const toggle = (key: string): void =>
    setOpen((was) => {
      const next = new Set(was);
      if (!next.delete(key)) next.add(key);
      return next;
    });
  return { open, toggle };
}

interface RunGraphProps {
  readonly answer: ReadRun;
  readonly nodes: OpenNodes;
  readonly focused: boolean;
  readonly onOpen: (jobId: number) => void;
}

export function RunGraph({ answer, nodes, focused, onOpen }: RunGraphProps): ReactNode {
  const { dialogs } = useShell();
  const press = (node: GraphNode): void => {
    if (node.group && node.jobs.length) {
      nodes.toggle(node.key);
      return;
    }
    const job = node.jobs.at(0);
    if (job) onOpen(job.id);
    else dialogs.notice('This job has not started yet.');
  };
  const enter = (row: GraphRow): void => {
    if ('node' in row) press(row.node);
    else if ('job' in row) onOpen(row.job.id);
  };
  return <List items={graphRows(answer, nodes.open)} keyOf={(row) => row.key} row={rowOf} skips={(row) => 'title' in row} focused={focused} onOpen={enter} empty="No jobs yet." />;
}
