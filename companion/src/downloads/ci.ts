// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What the CI screens ask the computer to write (GitHub Actions, GitLab pipelines).
import type { ActionsRef } from '@/actions/queries';
import type { GitlabRef } from '@/gitlab/model';
import { request } from '@/store/connection';
import { PREPARE_TIMEOUT_MS } from './prepared';

const slow = { timeoutMs: PREPARE_TIMEOUT_MS };

const artifactZip = (ref: ActionsRef, artifactId: number, name: string) => () => (
  request('prepare-actions-artifact', [ref.projectId, ref.folder, { remote: ref.remote, artifactId, name }], slow));

const actionsLog = (ref: ActionsRef, what: { jobId?: number; runId?: number; attempt?: number | null }, name: string) => () => (
  request('prepare-actions-log', [ref.projectId, ref.folder, { remote: ref.remote, ...what, name }], slow));

const gitlabFile = (ref: GitlabRef, jobId: number, what: 'log' | 'artifacts', name: string) => () => (
  request('prepare-gitlab-download', [ref.projectId, ref.folder, { remote: ref.remote, jobId, what, name }], slow));

export { artifactZip, actionsLog, gitlabFile };
