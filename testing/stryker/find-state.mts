// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Which run holds the newest incremental results of Stryker (reports/stryker-incremental*.json), so a mutation run
// tests only what changed since (.github/actions/mutation). Every run keeps them as an artifact of its own: the
// Actions cache would not do, as a tag reads only the caches of its own and of main, so a release would never see the
// one before, and the npm caches fill it up.
//
// Run by the action, it writes `run-id=<id>` to GITHUB_OUTPUT when there is one.
import { appendFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { isRecord } from './node-test-process.mts';

/** The workflows whose results are taken. */
const WORKFLOWS = new Set(['.github/workflows/release.yml', '.github/workflows/integration.yml']);

export interface Asked {
  readonly api: string;
  readonly repository: string;
  readonly token: string;
  /** The name of the artifact. */
  readonly name: string;
}

export type Get = (url: string, token: string) => Promise<unknown>;

const record = (value: unknown): Record<string, unknown> => (isRecord(value) ? value : {});

/** The runs with such an artifact still there, the newest first, but those of a fork. */
function candidates(listed: unknown): number[] {
  return Object.values(record(record(listed)['artifacts']))
    .map(record)
    .filter((artifact) => artifact['expired'] !== true)
    .map((artifact) => ({ at: String(artifact['created_at']), run: record(artifact['workflow_run']) }))
    .filter(({ run }) => run['head_repository_id'] === run['repository_id'])
    .sort((a, b) => b.at.localeCompare(a.at))
    .map(({ run }) => Number(run['id']));
}

export async function findState(asked: Asked, get: Get): Promise<number | null> {
  const repo = `${asked.api}/repos/${asked.repository}`;
  const listed = await get(`${repo}/actions/artifacts?name=${encodeURIComponent(asked.name)}&per_page=100`, asked.token);
  for (const id of candidates(listed)) {
    const run = record(await get(`${repo}/actions/runs/${id}`, asked.token));
    // Only a run that a maintainer started by hand: a pull request can upload an artifact of any name.
    const [workflow = ''] = String(run['path']).split('@');
    if (run['event'] === 'workflow_dispatch' && WORKFLOWS.has(workflow)) return id;
  }
  return null;
}

export const getJson: Get = async (url, token) => {
  const response = await fetch(url, { headers: { authorization: `Bearer ${token}`, accept: 'application/vnd.github+json' } });
  if (!response.ok) throw new Error(`${url}: HTTP ${response.status}`);
  const body: unknown = JSON.parse(await response.text());
  return body;
};

export async function main(env: NodeJS.ProcessEnv, get: Get = getJson): Promise<void> {
  const asked = {
    api: env['GITHUB_API_URL'] ?? 'https://api.github.com',
    repository: env['GITHUB_REPOSITORY'] ?? '',
    token: env['GITHUB_TOKEN'] ?? '',
    name: env['STATE_NAME'] ?? '',
  };
  const id = await findState(asked, get);
  console.log(id === null ? 'No earlier results: a full mutation run.' : `The results of run ${id}.`);
  const output = env['GITHUB_OUTPUT'];
  if (id !== null && output) appendFileSync(output, `run-id=${id}\n`);
}

if (process.argv[1] === fileURLToPath(import.meta.url)) await main(process.env);
