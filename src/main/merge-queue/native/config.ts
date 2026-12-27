// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The .mq.toml of a repository, as the queue reads it. The one committed on the target branch of origin is trusted
// first, so that a commit under verification cannot weaken its own check; else the one of the main checkout.

import fs from 'fs';
import path from 'path';
import { parse } from 'smol-toml';
import { fieldsOf, isList, messageOf } from '../../../common/unknown-values';
import { QueueError } from '../engine';
import { queueConfigOf } from '../own-config';
import { autoTarget, defaultBranch } from '../target';
import { blob, originRef } from './repo';
import type { Repo } from './repo';

export interface Gate {
  name: string;
  run: string;
  timeoutMs: number;
}

export interface NativeConfig {
  strategy: 'merge' | 'cherry-pick';
  approve: boolean;
  batchSize: number;
  /** Batches get smaller after ones that failed. */
  adaptive: boolean;
  ownerTtlMs: number;
  gates: Gate[];
}

const CONFIG = '.mq.toml';
const GATE_SECONDS = 1800;
const OWNER_SECONDS = 1800;
const BATCH = 4;

const read = (file: string): string | null => (fs.existsSync(file) ? fs.readFileSync(file, 'utf8') : null);

/** The branch the queue of a repository lands on, and the text of the configuration that applies; null when none. */
export async function findConfig(repo: Repo): Promise<{ target: string; text: string | null }> {
  const { git, root } = repo;
  const local = read(path.join(root, CONFIG));
  const usual = (await autoTarget(git, root)) ?? (await defaultBranch(git, root)) ?? '';
  const boot = local ?? (await blob(repo, originRef(usual), CONFIG));
  const named = boot === null ? 'auto' : queueConfigOf(boot).target;
  const target = named === 'auto' ? usual : named;
  return { target, text: (await blob(repo, originRef(target), CONFIG)) ?? local };
}

const positive = (value: unknown, otherwise: number): number => (typeof value === 'number' && value > 0 ? value : otherwise);

function gateOf(value: unknown): Gate {
  const { name, run, timeout_secs: seconds } = fieldsOf(value);
  if (typeof name !== 'string' || typeof run !== 'string' || !run.trim()) throw new Error('every [[gates]] needs a name and a run command');
  return { name, run, timeoutMs: positive(seconds, GATE_SECONDS) * 1000 };
}

function configOf(text: string): NativeConfig {
  const { queue, gates } = fieldsOf(parse(text));
  const settings = fieldsOf(queue);
  const { strategy, pushPolicy } = queueConfigOf(text);
  if (!isList(gates) || !gates.length) throw new Error('it has no check: there is no [[gates]] entry');
  return {
    strategy: strategy === 'merge' ? 'merge' : 'cherry-pick',
    approve: pushPolicy === 'approve',
    batchSize: Math.floor(positive(settings.batch_size, BATCH)),
    adaptive: settings.adaptive_batch !== false,
    ownerTtlMs: positive(settings.owner_ttl_secs, OWNER_SECONDS) * 1000,
    gates: gates.map(gateOf),
  };
}

export function parseConfig(text: string | null): NativeConfig {
  // Without a configuration there is no check: nothing that can land starts.
  if (text === null) throw new QueueError('not-configured', 'The merge queue is not set up: this repository has no .mq.toml.');
  try {
    return configOf(text);
  } catch (err) {
    throw new QueueError('invalid-config', `The .mq.toml of this repository cannot be used: ${messageOf(err).split('\n', 1).join('')}`);
  }
}
