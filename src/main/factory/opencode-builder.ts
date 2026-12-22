// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// opencode-builder.ts: what a run of the OpenCode builder is set up with. The config and data folders are new in every run (a
// plugin the shell wrote there would run in the next one, verified), and only the database stays between the rounds of a job, so
// `--session` remembers them (verified, also after a restart and a killed run). OpenCode says nothing when the database is gone:
// it starts an empty conversation with the same id, so the log says it. The key of OpenRouter stays in the app (opencode-proxy.ts).

import type { AgentStageSpec } from './agent-stage';
import { builderStateDir } from './job-files';
import { builderConfig, builderEnv, keptFromShell } from './opencode-args';
import type { OpenCodeRun } from './opencode-args';
import { linkGitConfig, openState } from './opencode-folder';
import type { FolderScan } from './opencode-folder';
import type { KeyLease } from './opencode-proxy';

interface BuilderDeps {
  /** A way to OpenRouter for one run that does not give the key away. */
  lease: (key: string, model: string) => Promise<KeyLease>;
  appendLog?: (file: string, text: string) => void;
  newId: () => string;
}

/** A run that is ready to start. */
interface Prepared {
  run: OpenCodeRun;
  env: NodeJS.ProcessEnv;
  launch: AgentStageSpec['launch'];
  close: () => void;
}

const LOST = 'The earlier conversation of this builder is gone: a new one starts, from the files of the job.';

async function prepareBuilder(spec: AgentStageSpec, deps: BuilderDeps, found: { key: string; folder: FolderScan; dir: string }): Promise<Prepared> {
  const jobDir = spec.addDirs.at(0);
  if (jobDir === undefined) throw new Error('The builder needs the job folder, and the stage gave none.');
  const { dbFile, existed } = openState(builderStateDir(jobDir));
  if (spec.resume !== undefined && !existed && spec.logFile !== undefined) {
    deps.appendLog?.(spec.logFile, `${JSON.stringify({ type: 'text', part: { text: LOST } })}\n`);
  }
  const sessionId = spec.resume ?? spec.sessionId ?? `ses_${deps.newId()}`;
  const run: OpenCodeRun = { model: spec.model, sessionId, dbFile, dir: found.dir, builder: true };
  linkGitConfig(spec.env, found.dir);
  const lease = await deps.lease(found.key, spec.model);
  const env = builderEnv(spec.env, run, builderConfig(spec.addDirs, found.folder, lease.url), lease.token);
  return { run, ...keptFromShell(env, spec.launch), close: lease.revoke };
}

export { prepareBuilder };
export type { BuilderDeps, Prepared };
