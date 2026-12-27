// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The shapes of what actions-model.ts reads and makes.

export type StateBucket = 'success' | 'failure' | 'cancelled' | 'skipped' | 'neutral' | 'action' | 'running' | 'queued' | 'waiting';

export type RunStateInfo = {
  key: string;
  bucket: StateBucket;
  label: string;
  a11y: string;
  verb: string;
};

/** What the run list and the run summary need of a run (actions.js normalises the REST answer). */
export type RunLike = {
  number?: number;
  title?: string;
  workflow?: string;
  event?: string;
  status?: string | null;
  conclusion?: string | null;
  branch?: string;
  sha?: string;
  actor?: string;
  triggeringActor?: string;
  pullRequests?: { number: number }[];
  createdAt?: string | null;
  startedAt?: string | null;
  updatedAt?: string | null;
};

export type JobLike = {
  id: number;
  name: string;
  status?: string | null;
  conclusion?: string | null;
  startedAt?: string | null;
  completedAt?: string | null;
};

export type ParsedQuery = {
  workflow?: string;
  event?: string;
  is?: string;
  branch?: string;
  actor?: string;
  created?: string;
  text: string;
};

export type DispatchField = {
  name: string;
  type: 'string' | 'boolean' | 'choice' | 'number' | 'environment';
  description: string;
  required: boolean;
  default: string;
  options: string[];
};

export type YamlJob = { key: string; name?: string; needs?: string[]; matrix?: boolean; uses?: string | null };

export type GraphNode = {
  key: string;
  name: string;
  needs: string[];
  group: boolean;
  kind: 'job' | 'matrix' | 'reusable';
  other?: boolean;
  jobs: JobLike[];
  state: RunStateInfo;
  durationMs: number | null;
  done: number;
  column: number;
};

export type Graph = { columns: GraphNode[][]; edges: { from: string; to: string }[]; nodes: GraphNode[] };

export type LogLine = { kind: string; text: string; group: number | null; time: string | null };
